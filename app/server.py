"""TV Hub FastAPI backend: media proxy, IPTV, Seerr, Kyber Gaming, HA WebSocket bridge, and system control."""

from __future__ import annotations

import asyncio
import contextlib
import hmac
import json
import os
import time
from typing import Any
from urllib.parse import quote

import httpx
from anyio import CancelScope
from fastapi import Depends, FastAPI, HTTPException, Query, Request, Response, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse, RedirectResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from .ai_recommender import AIRecommender
from .audio_stream import AudioStreamManager
from .config import (
    WEB_DIR, contains_blocked_entity, get_config_schema, get_public_config, load_app_config, normalize_screensaver_mode, screensaver_modes,
)
from .ha_bridge import BridgeHub
from .immich_client import ImmichClient
from .iptv_client import PLAYLIST_TYPE, IPTVClient, ProxyBody, open_proxy_stream
from .jellyfin_client import JellyfinClient
from .kyber_client import KyberClient
from .music_client import MusicClient
from .seerr_client import SeerrClient
from .syncplay import SyncPlayManager
from .system_control import (
    adjust_volume,
    configure_system,
    get_airplay_status,
    get_audio_status,
    select_best_hdmi_sink_on_boot,
    set_default_sink,
    set_hdmi_power,
    set_mute,
    set_volume,
)
from .youtube_client import (
    DEFAULT_SIGNING_SECRET,
    get_sponsorblock_segments,
    get_youtube_categories,
    get_youtube_feed,
    get_youtube_history,
    make_youtube_proxy_url,
    resolve_video_url,
    resolve_youtube_category,
    search_youtube,
    stream_ffmpeg_mux,
    validate_youtube_media_request,
    verify_youtube_sig,
)


class HAServiceReq(BaseModel):
    domain: str
    service: str
    service_data: dict[str, Any] = {}
    return_response: bool = False


class AskAIReq(BaseModel):
    text: str


class ProgressReq(BaseModel):
    item_id: str
    media_source_id: str
    play_session_id: str
    position_seconds: float
    is_paused: bool = False
    event: str = "progress"


class RecommendReq(BaseModel):
    mood: str = ""


class MusicCmdReq(BaseModel):
    player_id: str
    action: str
    value: Any = None


class YouTubeResolveReq(BaseModel):
    url: str


class SeerrRequestReq(BaseModel):
    media_type: str
    tmdb_id: int


class VolumeReq(BaseModel):
    volume: int | None = None
    delta: int | None = None


class MuteReq(BaseModel):
    muted: bool | None = None


class SinkReq(BaseModel):
    sink: str


class PowerReq(BaseModel):
    on: bool


class TVCommandReq(BaseModel):
    command: str
    data: dict[str, Any] = {}


class ToastReq(BaseModel):
    title: str
    message: str = ""
    icon: str = "mdi:bell-ring-outline"
    color: str = "teal"
    duration: int = 6


class PipReq(BaseModel):
    show: bool = True
    duration: int = 18
    title: str = ""


class SleepTimerReq(BaseModel):
    minutes: int = 0
    end_of_episode: bool = False


class SettingsReq(BaseModel):
    ambilight_hue: bool | None = None
    ambilight_profile: str | None = None
    screensaver_mode: str | None = None
    cinema_auto_mode: bool | None = None


@contextlib.asynccontextmanager
async def lifespan(app: FastAPI):
    config = load_app_config()
    public_config = get_public_config(config)
    modules = public_config["modules"]
    language = public_config["app"]["language"]
    system = config.get("system") or {}
    app_cfg = config.get("app") or {}
    configure_system(
        public_config["app"]["audio_hdmi_label"],
        system.get("display_output") or app_cfg.get("display_output") or os.getenv("TV_HUB_DISPLAY_OUTPUT") or "HDMI-A-1",
        modules["airplay"],
        public_config["airplay"]["service_name"],
    )
    jf_cfg = config.get("jellyfin") or {}
    jellyfin = JellyfinClient(jf_cfg)
    immich = ImmichClient(config.get("immich") or {})
    music = MusicClient(
        config["music_assistant"] if modules["music_assistant"] else {}, (config.get("music") or {}).get("radios"),
    )
    signing_secret = config.get("bridge_token") or DEFAULT_SIGNING_SECRET
    iptv_cfg = config.get("iptv") or {}
    iptv = IPTVClient(
        signing_secret,
        preset=iptv_cfg.get("preset") or "international",
        custom_channels=iptv_cfg.get("custom_channels", iptv_cfg.get("channels")),
        m3u_url=iptv_cfg.get("m3u_url") or "",
        blocked_suffixes=iptv_cfg.get("blocked_suffixes"),
    )
    youtube_http = httpx.AsyncClient(
        timeout=httpx.Timeout(12.0, connect=5.0),
        follow_redirects=True,
        trust_env=False,
        event_hooks={"request": [validate_youtube_media_request]},
    )
    seerr_cfg = config.get("seerr") or {}
    seerr = SeerrClient(seerr_cfg.get("url") or "", seerr_cfg.get("api_key") or "")
    gaming = config.get("gaming") or {}
    kyber = KyberClient(
        gaming.get("ssh_host") or "",
        gaming.get("stream_url") or "",
        gaming.get("api_url") or "",
        ssh_user=gaming.get("ssh_user", "debian"),
        ssh_key_path=gaming.get("ssh_key_path"),
        start_cmd=gaming.get("start_cmd") or "start",
        stop_cmd=gaming.get("stop_cmd") or "stop",
        status_cmd=gaming.get("status_cmd") or "status",
    )
    ollama = config.get("ollama") or {}
    recommender = AIRecommender(
        ollama["url"] if modules["ai_recommender"] else "", jellyfin,
        model=ollama.get("model") or "qwen3.5:2b", language=language, owner_name=ollama.get("owner_name") or "",
    )
    camera_http = httpx.AsyncClient(timeout=httpx.Timeout(12.0, connect=4.0))
    hub = BridgeHub(config.get("bridge_token") or "", public_config)
    audio_stream = AudioStreamManager()
    syncplay = SyncPlayManager(jellyfin, hub)

    app.state.config = config
    app.state.public_config = public_config
    app.state.modules = modules
    app.state.blocked_entities = hub.blocked_entities
    app.state.jellyfin = jellyfin
    app.state.immich = immich
    app.state.music = music
    app.state.iptv = iptv
    app.state.youtube_http = youtube_http
    app.state.youtube_signing_secret = signing_secret
    app.state.youtube_categories = get_youtube_categories(language, (config.get("youtube") or {}).get("categories"))
    app.state.seerr = seerr
    app.state.kyber = kyber
    app.state.recommender = recommender
    app.state.audio_stream = audio_stream
    app.state.syncplay = syncplay
    app.state.camera_http = camera_http
    app.state.hub = hub
    app.state.jf_user = jf_cfg.get("username", "")
    app.state.jf_pw = jf_cfg.get("password", "")

    with contextlib.suppress(Exception):
        await select_best_hdmi_sink_on_boot()
    with contextlib.suppress(Exception):
        await hub.refresh_system_telemetry()

    async def housekeeping() -> None:
        last_airplay_connected = False
        tick = 0
        while True:
            await asyncio.sleep(2.0)
            tick += 1
            try:
                end_ts = float(hub.tv_state.get("sleep_timer_end_ts") or 0.0)
                if end_ts > 0 and time.time() >= end_ts:
                    await dispatch_command(app, "power_off", {"reason": "Sleep timer"})
                    await hub.update_tv_state({
                        "sleep_timer_minutes": 0,
                        "sleep_timer_end_ts": 0.0,
                        "sleep_at_end_of_episode": False,
                    })

                airplay = get_airplay_status()
                if airplay.get("connected") != last_airplay_connected:
                    last_airplay_connected = bool(airplay.get("connected"))
                    await hub.update_tv_state({
                        "airplay": airplay,
                        "source_type": "airplay" if last_airplay_connected else hub.tv_state.get("active_app", "home"),
                        "title": f"AirPlay · {airplay.get('client_name') or 'Apple'}" if last_airplay_connected else hub.tv_state.get("title"),
                    })
                    if last_airplay_connected:
                        await set_hdmi_power(True)
                        await hub.broadcast_to_tv({
                            "type": "toast",
                            "title": "AirPlay connected",
                            "message": airplay.get("client_name") or "Screen mirroring is active",
                            "icon": "mdi:apple-airplay",
                            "color": "blue",
                            "duration": 5,
                        })

                if tick % 3 == 0:
                    prev = (
                        hub.tv_state.get("volume"),
                        hub.tv_state.get("muted"),
                        hub.tv_state.get("active_audio_label"),
                        hub.tv_state.get("power"),
                    )
                    await hub.refresh_system_telemetry()
                    cur = (
                        hub.tv_state.get("volume"),
                        hub.tv_state.get("muted"),
                        hub.tv_state.get("active_audio_label"),
                        hub.tv_state.get("power"),
                    )
                    if cur != prev:
                        await hub.broadcast_state()
            except asyncio.CancelledError:
                raise
            except Exception:
                pass

    bg_task = asyncio.create_task(housekeeping())
    try:
        yield
    finally:
        bg_task.cancel()
        with contextlib.suppress(asyncio.CancelledError):
            await bg_task
        await asyncio.gather(
            jellyfin.close(),
            immich.close(),
            music.close(),
            iptv.close(),
            youtube_http.aclose(),
            seerr.close(),
            kyber.close(),
            recommender.close(),
            camera_http.aclose(),
            audio_stream.close(),
            syncplay.close(),
            return_exceptions=True,
        )


app = FastAPI(title="TV Hub", version="2.0.0", lifespan=lifespan)


def _requires_module(module: str):
    def check(request: Request) -> None:
        if not request.app.state.modules[module]:
            raise HTTPException(status_code=503, detail=f"{module.replace('_', ' ').capitalize()} module is disabled")

    return Depends(check)


def _camera_privacy_enabled(app_inst: FastAPI) -> bool:
    entity = app_inst.state.public_config["camera"]["privacy_entity"]
    state = app_inst.state.hub.ha_entities.get(entity) or {}
    return state.get("state") == "on"


async def dispatch_command(app_inst: FastAPI, command: str, data: dict[str, Any] | None = None) -> dict[str, Any]:
    """Unified command router shared by HTTP, Mobile Remote, and Home Assistant bridge."""
    hub: BridgeHub = app_inst.state.hub
    kyber: KyberClient = app_inst.state.kyber
    payload = data or {}
    public = app_inst.state.public_config
    if command.startswith("kyber_") and not public["modules"]["gaming"]:
        return {"ok": False, "error": "Gaming module is disabled"}
    if command == "immich_kiosk_open" and not public["modules"]["immich_kiosk"]:
        return {"ok": False, "error": "Immich kiosk module is disabled"}

    if command in ("power_on", "wake"):
        res = await set_hdmi_power(True)
        await hub.update_tv_state({"power": "on", "screensaver_active": False})
        await hub.broadcast_to_tv({"type": "wake"})
        return res

    if command in ("power_off", "standby"):
        kyber.send_window_command("CLOSE_EXTRA")
        await hub.broadcast_to_tv({"type": "command", "command": "stop", "data": {}})
        res = await set_hdmi_power(False)
        await hub.update_tv_state({
            "power": "standby",
            "playback_state": "idle",
            "screensaver_active": False,
            "pip_active": False,
        })
        return res

    if command == "power_toggle":
        is_on = hub.tv_state.get("power") != "standby"
        return await dispatch_command(app_inst, "power_off" if is_on else "power_on")

    if command == "volume_set":
        vol = int(payload.get("volume", 50))
        st = await set_volume(vol)
        await hub.update_tv_state({"volume": st["volume"], "muted": st["muted"]})
        await hub.broadcast_to_tv({"type": "osd_volume", "volume": st["volume"], "muted": st["muted"]})
        return st

    if command in ("volume_up", "volume_down"):
        delta = int(payload.get("delta") or (5 if command == "volume_up" else -5))
        st = await adjust_volume(delta)
        await hub.update_tv_state({"volume": st["volume"], "muted": st["muted"]})
        await hub.broadcast_to_tv({"type": "osd_volume", "volume": st["volume"], "muted": st["muted"]})
        return st

    if command == "mute":
        muted = payload.get("muted")
        st = await set_mute(muted if isinstance(muted, bool) else None)
        await hub.update_tv_state({"volume": st["volume"], "muted": st["muted"]})
        await hub.broadcast_to_tv({"type": "osd_volume", "volume": st["volume"], "muted": st["muted"]})
        return st

    if command == "set_audio_output":
        sink_target = str(payload.get("sink") or "auto")
        st = await set_default_sink(sink_target)
        await hub.update_tv_state({
            "audio_output": st["active_label"],
            "active_audio_label": st["active_label"],
            "audio_sinks": st["sinks"],
            "volume": st["volume"],
            "muted": st["muted"],
        })
        await hub.broadcast_to_tv({
            "type": "toast",
            "title": "Audio output",
            "message": st["active_label"],
            "icon": "mdi:speaker-wireless",
            "color": "blue",
            "duration": 4,
        })
        return st

    if command == "set_ambilight":
        enabled = bool(payload.get("enabled", False))
        await hub.update_tv_state({"ambilight_hue": enabled})
        if not enabled:
            await hub.restore_ambilight()
        return {"ambilight_hue": enabled}

    if command == "set_screensaver_mode":
        mode = normalize_screensaver_mode(str(payload.get("mode") or ""), public["modules"]["photos"])
        await hub.update_tv_state({"screensaver_mode": mode})
        return {"screensaver_mode": mode}

    if command == "set_sleep_timer":
        mins = max(0, min(240, int(payload.get("minutes", 0))))
        end_ep = bool(payload.get("end_of_episode", False))
        end_ts = (time.time() + mins * 60.0) if mins > 0 else 0.0
        await hub.update_tv_state({
            "sleep_timer_minutes": mins,
            "sleep_timer_end_ts": end_ts,
            "sleep_at_end_of_episode": end_ep,
        })
        msg = "End of episode" if end_ep else (f"Turning off in {mins} min" if mins > 0 else "Sleep timer off")
        await hub.broadcast_to_tv({
            "type": "toast",
            "title": "Sleep timer",
            "message": msg,
            "icon": "mdi:timer-outline",
            "color": "purple",
            "duration": 4,
        })
        return {"sleep_timer_minutes": mins, "sleep_at_end_of_episode": end_ep}

    if command == "show_toast":
        await hub.broadcast_to_tv({
            "type": "toast",
            "title": str(payload.get("title") or "Home"),
            "message": str(payload.get("message") or ""),
            "icon": str(payload.get("icon") or "mdi:home-assistant"),
            "color": str(payload.get("color") or "teal"),
            "duration": int(payload.get("duration") or 6),
        })
        return {"ok": True}

    if command == "show_camera_pip":
        if not public["modules"]["camera"] and payload.get("show", True):
            return {"ok": False, "error": "Camera module is disabled"}
        if _camera_privacy_enabled(app_inst) and payload.get("show", True):
            await hub.broadcast_to_tv({
                "type": "toast",
                "title": "Privacy mode is active",
                "message": "Camera is hidden",
                "icon": "mdi:eye-off-outline",
                "color": "amber",
                "duration": 4,
            })
            return {"ok": False, "reason": "privacy_mode"}
        show = bool(payload.get("show", True))
        await hub.update_tv_state({"pip_active": show})
        await hub.broadcast_to_tv({
            "type": "camera_pip",
            "show": show,
            "duration": int(payload.get("duration") or 18),
            "title": str(payload.get("title") or public["camera"]["title"]),
        })
        return {"ok": True}

    if command == "kyber_launch":
        if hub.tv_state.get("power") == "standby":
            await set_hdmi_power(True)
            await hub.update_tv_state({"power": "on"})
        await kyber.start()
        if kyber.has_container_control and kyber.stream_url:
            kyber.send_window_command(f"OPEN_KYBER {kyber.stream_url}")
        await hub.update_tv_state({
            "active_app": "gaming",
            "source_type": "gaming",
            "title": public["gaming"]["title"],
            "subtitle": public["gaming"]["subtitle"],
            "playback_state": "playing",
        })
        return {"ok": True, "stream_url": kyber.stream_url}

    if command == "kyber_exit":
        kyber.send_window_command("CLOSE_EXTRA")
        if payload.get("stop_container", True):
            with contextlib.suppress(Exception):
                await kyber.stop()
        await hub.update_tv_state({
            "active_app": "gaming",
            "source_type": "home",
            "title": public["app"]["name"],
            "subtitle": "Ready",
            "playback_state": "idle",
        })
        return {"ok": True}

    if command == "immich_kiosk_open":
        if hub.tv_state.get("power") == "standby":
            await set_hdmi_power(True)
            await hub.update_tv_state({"power": "on"})
        config = app_inst.state.config
        kiosk_url = (config.get("immich") or {}).get("kiosk_url") or (config.get("photos") or {}).get("kiosk_url")
        return {"ok": kyber.send_window_command(f"OPEN_KIOSK {kiosk_url or 'http://localhost:3000'}")}

    if command == "close_extra_window":
        kyber.send_window_command("CLOSE_EXTRA")
        return {"ok": True}

    if command == "play_url":
        url = str(payload.get("url") or "").strip()
        if not url:
            return {"ok": False, "error": "URL is required"}
        if hub.tv_state.get("power") == "standby":
            await set_hdmi_power(True)
            await hub.update_tv_state({"power": "on"})
        if any(ext in url.lower() for ext in (".mp3", ".aac", ".m4a", ".flac", "icecast", "somafm", "infomaniak")):
            await hub.broadcast_to_tv({
                "type": "play_audio_stream",
                "title": payload.get("title") or "Audio stream",
                "subtitle": payload.get("subtitle") or "",
                "stream_url": url,
                "artwork_url": payload.get("artwork_url") or "",
            })
            return {"ok": True, "mode": "audio"}
        resolved = await resolve_video_url(url, app_inst.state.youtube_signing_secret)
        await hub.broadcast_to_tv({"type": "play_web_video", "video": resolved})
        return {"ok": True, "video": resolved}

    if command in ("play_jellyfin", "play_iptv", "open_detail"):
        id_key = "channel_id" if command == "play_iptv" else "item_id"
        item_id = str(payload.get(id_key) or "").strip()
        if not item_id:
            return {"ok": False, "error": f"{id_key} is required"}
        if hub.tv_state.get("power") == "standby":
            await set_hdmi_power(True)
            await hub.update_tv_state({"power": "on"})
        await hub.broadcast_to_tv({"type": command, id_key: item_id})
        return {"ok": True}

    if command == "launch_app":
        kyber.send_window_command("CLOSE_EXTRA")
        if hub.tv_state.get("power") == "standby":
            await set_hdmi_power(True)
            await hub.update_tv_state({"power": "on"})
        app_name = str(payload.get("app") or "home")
        await hub.broadcast_to_tv({"type": "launch_app", "app": app_name, "data": payload})
        return {"ok": True, "app": app_name}

    if command == "ask_ai":
        text = str(payload.get("text") or "").strip()
        if not text:
            return {"ok": False}
        try:
            return await run_ai_voice_query(app_inst, text)
        except HTTPException as exc:
            return {"ok": False, "error": exc.detail}

    if command in ("home", "back"):
        kyber.send_window_command("CLOSE_EXTRA")

    if hub.tv_state.get("power") == "standby" and command in (
        "home", "back", "select", "up", "down", "left", "right", "play", "play_pause", "control_center", "screensaver",
        "channel_up", "channel_down", "open_keyboard",
    ):
        await set_hdmi_power(True)
        await hub.update_tv_state({"power": "on"})

    await hub.broadcast_to_tv({"type": "command", "command": command, "data": payload})
    return {"ok": True}


async def run_ai_voice_query(app_inst: FastAPI, text: str) -> dict[str, Any]:
    """Forward a natural-language request to the configured Home Assistant conversation agent."""
    config = app_inst.state.config
    assistant = (config.get("home_assistant") or {}).get("assistant") or {}
    agent = assistant.get("conversation_agent")
    language = app_inst.state.public_config["app"]["language"]
    if not app_inst.state.modules["ai_assistant"]:
        raise HTTPException(status_code=503, detail="Home Assistant conversation agent is not configured or is disabled")
    hub: BridgeHub = app_inst.state.hub
    await hub.broadcast_to_tv({"type": "ai_overlay", "state": "thinking", "query": text, "reply": ""})
    await hub.broadcast_to_remotes({"type": "ai_overlay", "state": "thinking", "query": text, "reply": ""})
    try:
        res = await hub.call_ha_service(
            "conversation",
            "process",
            {"agent_id": agent, "language": language, "text": text},
            return_response=True,
        )
        speech = ""
        if isinstance(res, dict):
            speech = (
                ((res.get("response") or {}).get("speech") or {}).get("plain") or {}
            ).get("speech") or ""
        reply = speech or ("Commande exécutée." if language == "fr" else "Command completed.")
    except Exception as exc:
        reply = f"Assistant unavailable: {exc}"

    await hub.broadcast_to_tv({"type": "ai_overlay", "state": "reply", "query": text, "reply": reply})
    await hub.broadcast_to_remotes({"type": "ai_overlay", "state": "reply", "query": text, "reply": reply})
    return {"query": text, "reply": reply}


# ---------------------------------------------------------------------------
# Health & State
# ---------------------------------------------------------------------------
@app.get("/")
async def root_redirect(request: Request):
    ua = (request.headers.get("user-agent") or "").lower()
    if "tv-hub-kiosk" in ua or "timoz-tv-kiosk" in ua:
        return RedirectResponse("/tv")
    return RedirectResponse("/remote")


@app.get("/api/config")
async def api_config():
    return app.state.public_config


@app.get("/api/config/schema")
async def api_config_schema():
    return get_config_schema()


@app.get("/api/health")
async def api_health():
    hub: BridgeHub = app.state.hub
    return {
        "status": "ok",
        "ha_connected": hub.ha_ws is not None,
        "power": hub.tv_state.get("power"),
        "playback_state": hub.tv_state.get("playback_state"),
        "active_app": hub.tv_state.get("active_app"),
        "audio_output": hub.tv_state.get("active_audio_label"),
        "airplay": hub.tv_state.get("airplay"),
    }


@app.get("/api/state")
async def api_state():
    hub: BridgeHub = app.state.hub
    with contextlib.suppress(Exception):
        await hub.refresh_system_telemetry()
    return {
        "tv": hub.tv_state,
        "ha_entities": hub.get_public_ha_entities(),
        "screensaver_modes": list(screensaver_modes(app.state.modules["photos"])),
    }


# ---------------------------------------------------------------------------
# Home Assistant Bridge API
# ---------------------------------------------------------------------------
@app.get("/api/ha/state", dependencies=[_requires_module("home_assistant")])
async def api_ha_state():
    hub: BridgeHub = app.state.hub
    return {"connected": hub.ha_ws is not None, "entities": hub.get_public_ha_entities()}


@app.post("/api/ha/service", dependencies=[_requires_module("home_assistant")])
async def api_ha_service(req: HAServiceReq):
    blocked = contains_blocked_entity([f"{req.domain}.{req.service}", req.service_data], app.state.blocked_entities)
    if blocked:
        raise HTTPException(status_code=403, detail=f"Protected entity: {blocked}")
    hub: BridgeHub = app.state.hub
    try:
        res = await hub.call_ha_service(req.domain, req.service, req.service_data, req.return_response)
        return {"ok": True, "result": res}
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc
    except ConnectionError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@app.post("/api/ha/ask")
async def api_ha_ask(req: AskAIReq):
    if not req.text.strip():
        raise HTTPException(status_code=400, detail="Text is required")
    return await run_ai_voice_query(app, req.text.strip())


# ---------------------------------------------------------------------------
# Jellyfin Endpoints
# ---------------------------------------------------------------------------
@app.get("/api/jellyfin/home", dependencies=[_requires_module("jellyfin")])
async def api_jellyfin_home():
    jf: JellyfinClient = app.state.jellyfin
    return await jf.get_home()


@app.get("/api/jellyfin/library", dependencies=[_requires_module("jellyfin")])
async def api_jellyfin_library(
    media_type: str = "All",
    filter_mode: str = "all",
    genre: str = "",
    query: str = "",
    limit: int = Query(default=60, ge=1, le=200),
    start: int = Query(default=0, ge=0),
):
    jf: JellyfinClient = app.state.jellyfin
    return await jf.get_library(media_type, filter_mode, genre, query, limit, start)


@app.get("/api/jellyfin/genres", dependencies=[_requires_module("jellyfin")])
async def api_jellyfin_genres():
    jf: JellyfinClient = app.state.jellyfin
    return {"genres": await jf.get_genres()}


@app.get("/api/jellyfin/item/{item_id}", dependencies=[_requires_module("jellyfin")])
async def api_jellyfin_item(item_id: str):
    jf: JellyfinClient = app.state.jellyfin
    return await jf.get_item_detail(item_id)


@app.get("/api/jellyfin/play/{item_id}", dependencies=[_requires_module("jellyfin")])
async def api_jellyfin_play(
    item_id: str,
    audio_index: int | None = None,
    subtitle_index: int | None = None,
):
    jf: JellyfinClient = app.state.jellyfin
    return await jf.get_playback_session(item_id, audio_index, subtitle_index)


@app.get("/api/jellyfin/hls/{item_id}/{subpath:path}", dependencies=[_requires_module("jellyfin")])
async def api_jellyfin_hls(item_id: str, subpath: str, request: Request):
    jf: JellyfinClient = app.state.jellyfin
    qs = request.url.query
    body, ct = await jf.proxy_hls(item_id, subpath, qs)
    return Response(content=body, media_type=ct)


@app.get("/api/jellyfin/direct/{item_id}", dependencies=[_requires_module("jellyfin")])
async def api_jellyfin_direct(item_id: str, request: Request, MediaSourceId: str = ""):
    jf: JellyfinClient = app.state.jellyfin
    range_hdr = request.headers.get("range")
    upstream = await jf.stream_direct(item_id, MediaSourceId or item_id, range_hdr)
    pass_headers = {}
    for hdr in ("content-type", "content-length", "content-range", "accept-ranges"):
        if hdr in upstream.headers:
            pass_headers[hdr] = upstream.headers[hdr]

    async def gen():
        try:
            async for chunk in upstream.aiter_bytes(chunk_size=65536):
                yield chunk
        finally:
            await upstream.aclose()

    return StreamingResponse(gen(), status_code=upstream.status_code, headers=pass_headers)


@app.get("/api/jellyfin/subtitles/{item_id}/{source_id}/{index}.vtt", dependencies=[_requires_module("jellyfin")])
async def api_jellyfin_subtitles(item_id: str, source_id: str, index: int):
    jf: JellyfinClient = app.state.jellyfin
    data = await jf.get_subtitles_vtt(item_id, source_id, index)
    return Response(content=data, media_type="text/vtt; charset=utf-8")


@app.get("/api/jellyfin/image/{item_id}/{img_type}", dependencies=[_requires_module("jellyfin")])
async def api_jellyfin_image(item_id: str, img_type: str, w: int = 800, tag: str = ""):
    jf: JellyfinClient = app.state.jellyfin
    try:
        data, ct = await jf.get_image(item_id, img_type, w, tag)
        return Response(content=data, media_type=ct, headers={"Cache-Control": "public, max-age=86400"})
    except httpx.HTTPStatusError as exc:
        raise HTTPException(status_code=exc.response.status_code, detail="Image not found") from exc


@app.get("/api/jellyfin/trickplay/{item_id}/{width}/{index}.jpg", dependencies=[_requires_module("jellyfin")])
async def api_jellyfin_trickplay(item_id: str, width: int, index: int):
    jf: JellyfinClient = app.state.jellyfin
    try:
        data, ct = await jf.get_trickplay_tile(item_id, width, index)
        return Response(content=data, media_type=ct, headers={"Cache-Control": "public, max-age=86400"})
    except httpx.HTTPStatusError as exc:
        raise HTTPException(status_code=exc.response.status_code, detail="Trickplay is unavailable") from exc


@app.post("/api/jellyfin/progress", dependencies=[_requires_module("jellyfin")])
async def api_jellyfin_progress(req: ProgressReq):
    jf: JellyfinClient = app.state.jellyfin
    with contextlib.suppress(Exception):
        await jf.report_progress(
            req.item_id,
            req.media_source_id,
            req.play_session_id,
            req.position_seconds,
            req.is_paused,
            req.event,
        )
    return {"ok": True}


@app.post("/api/jellyfin/recommend", dependencies=[_requires_module("jellyfin")])
async def api_jellyfin_recommend(req: RecommendReq):
    rec: AIRecommender = app.state.recommender
    return await rec.recommend(req.mood)


class SyncPlayNewReq(BaseModel):
    group_name: str = "Salon Watch Party"


class SyncPlayJoinReq(BaseModel):
    group_id: str


class SyncPlayActionReq(BaseModel):
    action: str
    position_sec: float = 0.0
    item_id: str = ""


@app.get("/api/jellyfin/syncplay/groups", dependencies=[_requires_module("jellyfin")])
async def api_syncplay_groups():
    sp: SyncPlayManager = app.state.syncplay
    groups = await sp.list_groups()
    return {"groups": groups, "state": sp.get_public_state()}


@app.post("/api/jellyfin/syncplay/new", dependencies=[_requires_module("jellyfin")])
async def api_syncplay_new(req: SyncPlayNewReq):
    sp: SyncPlayManager = app.state.syncplay
    hub: BridgeHub = app.state.hub
    is_jf = hub.tv_state.get("source_type") == "jellyfin" and hub.tv_state.get("playback_state") in ("playing", "paused")
    cur_item = str(hub.tv_state.get("media_content_id") or "") if is_jf else ""
    cur_pos = float(hub.tv_state.get("position") or 0.0) if is_jf else 0.0
    try:
        state = await sp.create_group(req.group_name, current_item_id=cur_item, position_sec=cur_pos)
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"SyncPlay error: {exc}") from exc
    return {"ok": True, "state": state}


@app.post("/api/jellyfin/syncplay/join", dependencies=[_requires_module("jellyfin")])
async def api_syncplay_join(req: SyncPlayJoinReq):
    sp: SyncPlayManager = app.state.syncplay
    try:
        state = await sp.join_group(req.group_id)
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"SyncPlay error: {exc}") from exc
    return {"ok": True, "state": state}


@app.post("/api/jellyfin/syncplay/leave", dependencies=[_requires_module("jellyfin")])
async def api_syncplay_leave():
    sp: SyncPlayManager = app.state.syncplay
    try:
        state = await sp.leave_group()
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"SyncPlay error: {exc}") from exc
    return {"ok": True, "state": state}


@app.post("/api/jellyfin/syncplay/action", dependencies=[_requires_module("jellyfin")])
async def api_syncplay_action(req: SyncPlayActionReq):
    sp: SyncPlayManager = app.state.syncplay
    try:
        state = await sp.send_action(req.action, position_sec=req.position_sec, item_id=req.item_id)
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"SyncPlay error: {exc}") from exc
    return {"ok": True, "state": state}


# ---------------------------------------------------------------------------
# IPTV (live channels)
# ---------------------------------------------------------------------------
@app.get("/api/iptv/channels", dependencies=[_requires_module("iptv")])
async def api_iptv_channels():
    await app.state.iptv.load_m3u_channels()
    iptv: IPTVClient = app.state.iptv
    return {"channels": iptv.list_channels()}


@app.get("/api/iptv/health", dependencies=[_requires_module("iptv")])
async def api_iptv_health(force: bool = False):
    await app.state.iptv.load_m3u_channels()
    iptv: IPTVClient = app.state.iptv
    return await iptv.check_health(force)


@app.get("/api/iptv/channel/{channel_id}.m3u8", dependencies=[_requires_module("iptv")])
async def api_iptv_channel(channel_id: str):
    await app.state.iptv.load_m3u_channels()
    iptv: IPTVClient = app.state.iptv
    if not iptv.get_channel(channel_id):
        raise HTTPException(status_code=404, detail="Unknown channel")
    try:
        body, ct = await iptv.get_channel_playlist(channel_id)
        return Response(content=body, media_type=ct, headers={"Cache-Control": "no-store"})
    except (httpx.HTTPError, TimeoutError, ValueError) as exc:
        raise HTTPException(status_code=502, detail="IPTV stream is unavailable") from exc


class ClosingStreamingResponse(StreamingResponse):
    """Close the upstream body even when a client disconnects between chunks."""

    async def __call__(self, scope, receive, send) -> None:
        try:
            await super().__call__(scope, receive, send)
        finally:
            with CancelScope(shield=True):
                await self.body_iterator.aclose()


async def _media_proxy_response(content_type: str, headers: dict[str, str], body: ProxyBody) -> Response:
    if content_type == PLAYLIST_TYPE and body.status_code == 200:
        try:
            playlist = await anext(body, b"")
            return Response(content=playlist, media_type=content_type, headers=headers)
        finally:
            await body.aclose()
    return ClosingStreamingResponse(body, status_code=body.status_code, media_type=content_type, headers=headers)


@app.get("/api/iptv/proxy", dependencies=[_requires_module("iptv")])
async def api_iptv_proxy(request: Request, url: str, sig: str = ""):
    iptv: IPTVClient = app.state.iptv
    if not iptv.verify_signed(url, sig):
        raise HTTPException(status_code=403, detail="Invalid signature")
    try:
        stream = await iptv.stream_proxy_response(url, request.headers.get("range"))
        return await _media_proxy_response(*stream)
    except (httpx.HTTPError, ValueError) as exc:
        raise HTTPException(status_code=502, detail="IPTV stream is unavailable") from exc


# ---------------------------------------------------------------------------
# Seerr (Discover & Request Movies / TV)
# ---------------------------------------------------------------------------
@app.get("/api/seerr/status", dependencies=[_requires_module("seerr")])
async def api_seerr_status():
    seerr: SeerrClient = app.state.seerr
    return await seerr.get_status()


@app.get("/api/seerr/discover", dependencies=[_requires_module("seerr")])
async def api_seerr_discover(q: str = ""):
    seerr: SeerrClient = app.state.seerr
    if q.strip():
        return await seerr.search(q, app.state.jf_user, app.state.jf_pw)
    return await seerr.get_trending(app.state.jf_user, app.state.jf_pw)


@app.post("/api/seerr/request", dependencies=[_requires_module("seerr")])
async def api_seerr_request(req: SeerrRequestReq):
    seerr: SeerrClient = app.state.seerr
    try:
        res = await seerr.request_media(req.media_type, req.tmdb_id, app.state.jf_user, app.state.jf_pw)
        return {"ok": True, "request": res}
    except Exception as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


# ---------------------------------------------------------------------------
# Remote game streaming
# ---------------------------------------------------------------------------
@app.get("/api/gaming/status", dependencies=[_requires_module("gaming")])
@app.get("/api/kyber/status", dependencies=[_requires_module("gaming")])
async def api_kyber_status():
    kyber: KyberClient = app.state.kyber
    return await kyber.get_status()


@app.post("/api/gaming/start", dependencies=[_requires_module("gaming")])
@app.post("/api/kyber/start", dependencies=[_requires_module("gaming")])
async def api_kyber_start():
    kyber: KyberClient = app.state.kyber
    try:
        return await kyber.start()
    except Exception as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@app.post("/api/gaming/stop", dependencies=[_requires_module("gaming")])
@app.post("/api/kyber/stop", dependencies=[_requires_module("gaming")])
async def api_kyber_stop():
    kyber: KyberClient = app.state.kyber
    try:
        return await kyber.stop()
    except Exception as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@app.post("/api/gaming/launch", dependencies=[_requires_module("gaming")])
@app.post("/api/kyber/launch", dependencies=[_requires_module("gaming")])
async def api_kyber_launch():
    try:
        return await dispatch_command(app, "kyber_launch", {})
    except Exception as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@app.post("/api/gaming/exit", dependencies=[_requires_module("gaming")])
@app.post("/api/kyber/exit", dependencies=[_requires_module("gaming")])
async def api_kyber_exit(stop_container: bool = True):
    return await dispatch_command(app, "kyber_exit", {"stop_container": stop_container})


# ---------------------------------------------------------------------------
# Immich Photos Endpoints
# ---------------------------------------------------------------------------
@app.get("/api/immich/albums", dependencies=[_requires_module("photos")])
async def api_immich_albums():
    im: ImmichClient = app.state.immich
    return {"albums": await im.get_albums()}


@app.get("/api/immich/albums/{album_id}", dependencies=[_requires_module("photos")])
async def api_immich_album_assets(album_id: str, limit: int = 80):
    im: ImmichClient = app.state.immich
    return await im.get_album_assets(album_id, limit)


@app.get("/api/immich/memories", dependencies=[_requires_module("photos")])
async def api_immich_memories(size: int = Query(default=24, ge=1, le=60)):
    im: ImmichClient = app.state.immich
    return {"assets": await im.get_random_memories(size)}


@app.get("/api/immich/image/{asset_id}", dependencies=[_requires_module("photos")])
async def api_immich_image(asset_id: str, size: str = "preview"):
    im: ImmichClient = app.state.immich
    try:
        data, ct = await im.get_image(asset_id, size)
        return Response(content=data, media_type=ct, headers={"Cache-Control": "public, max-age=3600"})
    except httpx.HTTPStatusError as exc:
        raise HTTPException(status_code=exc.response.status_code, detail="Photo not found") from exc


# ---------------------------------------------------------------------------
# Music Assistant, Radios & Lyrics
# ---------------------------------------------------------------------------
@app.get("/api/music/overview", dependencies=[_requires_module("music")])
async def api_music_overview():
    mc: MusicClient = app.state.music
    return await mc.get_overview()


@app.post("/api/music/command", dependencies=[_requires_module("music")])
async def api_music_command(req: MusicCmdReq):
    if not app.state.modules["music_assistant"]:
        raise HTTPException(status_code=503, detail="Music Assistant module is disabled")
    mc: MusicClient = app.state.music
    res = await mc.player_command(req.player_id, req.action, req.value)
    return {"ok": True, "result": res}


@app.get("/api/music/lyrics", dependencies=[_requires_module("music")])
async def api_music_lyrics(artist: str = "", title: str = "", album: str = "", duration: int = 0):
    mc: MusicClient = app.state.music
    return await mc.get_lyrics(artist, title, album, duration)


# ---------------------------------------------------------------------------
# YouTube / Web Video + SponsorBlock
# ---------------------------------------------------------------------------
@app.get("/api/youtube/search", dependencies=[_requires_module("youtube")])
async def api_youtube_search(q: str = "", limit: int = 12):
    return {"items": await search_youtube(q, limit)}


@app.get("/api/youtube/feed", dependencies=[_requires_module("youtube")])
async def api_youtube_feed(category: str = "", limit: int = Query(default=16, ge=1, le=18)):
    categories = app.state.youtube_categories
    try:
        category = resolve_youtube_category(category, categories)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return {
        "category": category,
        "categories": app.state.public_config["youtube"]["categories"],
        "items": await get_youtube_feed(category, limit, categories),
    }


@app.get("/api/youtube/history", dependencies=[_requires_module("youtube")])
async def api_youtube_history():
    return {"items": get_youtube_history()}


@app.get("/api/youtube/proxy", dependencies=[_requires_module("youtube")])
async def api_youtube_proxy(request: Request, url: str, sig: str = ""):
    secret = app.state.youtube_signing_secret
    if not verify_youtube_sig(secret, sig, url):
        raise HTTPException(status_code=403, detail="Invalid signature or origin")
    try:
        stream = await open_proxy_stream(
            app.state.youtube_http, url,
            lambda target: make_youtube_proxy_url(secret, target),
            request.headers.get("range"),
        )
        return await _media_proxy_response(*stream)
    except (httpx.HTTPError, ValueError) as exc:
        raise HTTPException(status_code=502, detail="YouTube stream is unavailable") from exc


@app.get("/api/youtube/mux", dependencies=[_requires_module("youtube")])
async def api_youtube_mux(v: str, a: str, sig: str = ""):
    if not verify_youtube_sig(app.state.youtube_signing_secret, sig, v, a):
        raise HTTPException(status_code=403, detail="Invalid signature or origin")
    return ClosingStreamingResponse(
        stream_ffmpeg_mux(v, a), media_type="video/mp4", headers={"Cache-Control": "no-store"},
    )


@app.get("/api/remote/catalog")
async def api_remote_catalog():
    modules = app.state.modules
    jellyfin: JellyfinClient = app.state.jellyfin
    iptv: IPTVClient = app.state.iptv

    async def enabled(enabled_module: bool, load, *args, **kwargs):
        return await load(*args, **kwargs) if enabled_module else None

    resume, trending, _ = await asyncio.gather(
        enabled(modules["jellyfin"], jellyfin.get_library, filter_mode="resume", limit=16),
        enabled(modules["youtube"], get_youtube_feed, categories=app.state.youtube_categories),
        enabled(modules["iptv"], iptv.load_m3u_channels),
        return_exceptions=True,
    )
    return {
        "resume": resume.get("items", []) if isinstance(resume, dict) else [],
        "channels": iptv.list_channels() if modules["iptv"] else [],
        "radios": app.state.music.radios if modules["music"] else [],
        "youtube_trending": trending if isinstance(trending, list) else [],
    }


@app.get("/api/youtube/sponsorblock/{video_id}", dependencies=[_requires_module("youtube")])
async def api_youtube_sponsorblock(video_id: str):
    return {"segments": await get_sponsorblock_segments(video_id)}


@app.post("/api/youtube/resolve", dependencies=[_requires_module("youtube")])
async def api_youtube_resolve(req: YouTubeResolveReq):
    try:
        return await resolve_video_url(req.url, app.state.youtube_signing_secret)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/youtube/play", dependencies=[_requires_module("youtube")])
async def api_youtube_play(req: YouTubeResolveReq):
    try:
        return await dispatch_command(app, "play_url", {"url": req.url})
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


# ---------------------------------------------------------------------------
# Camera snapshot and MJPEG proxy
# ---------------------------------------------------------------------------
def _camera_snapshot_url() -> str:
    camera = app.state.config.get("camera") or {}
    camera_type = camera.get("type") or ("snapshot" if camera.get("snapshot_url") else "frigate")
    if camera_type == "snapshot" and camera.get("snapshot_url"):
        return camera["snapshot_url"]
    if camera_type == "frigate" and camera.get("url"):
        camera_name = quote(camera.get("camera_name") or "camera", safe="")
        return f"{camera['url'].rstrip('/')}/api/{camera_name}/latest.jpg?h=720"
    raise HTTPException(status_code=503, detail="Camera snapshot URL is not configured")


@app.get("/api/camera/snapshot", dependencies=[_requires_module("camera")])
@app.get("/api/frigate/snapshot", dependencies=[_requires_module("camera")])
async def api_frigate_snapshot():
    if _camera_privacy_enabled(app):
        raise HTTPException(status_code=403, detail="Camera privacy mode is active")
    url = _camera_snapshot_url()
    try:
        response = await app.state.camera_http.get(url)
        response.raise_for_status()
    except httpx.HTTPError as exc:
        raise HTTPException(status_code=502, detail="Camera snapshot is unavailable") from exc
    if _camera_privacy_enabled(app):
        raise HTTPException(status_code=403, detail="Camera privacy mode is active")
    return Response(
        content=response.content, media_type=response.headers.get("content-type", "image/jpeg"),
        headers={"Cache-Control": "no-store"},
    )


@app.get("/api/camera/stream", dependencies=[_requires_module("camera")])
@app.get("/api/frigate/stream", dependencies=[_requires_module("camera")])
async def api_frigate_stream():
    if _camera_privacy_enabled(app):
        raise HTTPException(status_code=403, detail="Camera privacy mode is active")
    url = _camera_snapshot_url()

    async def mjpeg_frames():
        while not _camera_privacy_enabled(app):
            try:
                response = await app.state.camera_http.get(url)
                if response.status_code == 200 and response.content and not _camera_privacy_enabled(app):
                    frame = response.content
                    content_type = response.headers.get("content-type", "image/jpeg")
                    yield (
                        b"--frame\r\n"
                        + f"Content-Type: {content_type}\r\nContent-Length: {len(frame)}\r\n\r\n".encode("ascii")
                        + frame
                        + b"\r\n"
                    )
            except httpx.HTTPError:
                pass
            await asyncio.sleep(0.28)

    return StreamingResponse(
        mjpeg_frames(),
        media_type="multipart/x-mixed-replace; boundary=frame",
        headers={"Cache-Control": "no-store"},
    )


# ---------------------------------------------------------------------------
# Hardware & TV Control Endpoints
# ---------------------------------------------------------------------------
@app.get("/api/audio/sinks")
async def api_audio_sinks():
    return await get_audio_status()


@app.post("/api/audio/volume")
async def api_audio_volume(req: VolumeReq):
    if req.volume is not None:
        return await dispatch_command(app, "volume_set", {"volume": req.volume})
    return await dispatch_command(app, "volume_up", {"delta": req.delta or 0})


@app.post("/api/audio/mute")
async def api_audio_mute(req: MuteReq):
    return await dispatch_command(app, "mute", {"muted": req.muted})


@app.post("/api/audio/sink")
async def api_audio_sink(req: SinkReq):
    return await dispatch_command(app, "set_audio_output", {"sink": req.sink})


@app.post("/api/tv/power")
async def api_tv_power(req: PowerReq):
    return await dispatch_command(app, "power_on" if req.on else "power_off")


@app.post("/api/tv/command")
async def api_tv_command(req: TVCommandReq):
    return await dispatch_command(app, req.command, req.data)


@app.post("/api/tv/toast")
async def api_tv_toast(req: ToastReq):
    return await dispatch_command(app, "show_toast", req.model_dump())


@app.post("/api/tv/pip")
async def api_tv_pip(req: PipReq):
    return await dispatch_command(app, "show_camera_pip", req.model_dump())


@app.post("/api/tv/sleep_timer")
async def api_tv_sleep_timer(req: SleepTimerReq):
    return await dispatch_command(app, "set_sleep_timer", req.model_dump())


@app.post("/api/tv/settings")
async def api_tv_settings(req: SettingsReq):
    hub: BridgeHub = app.state.hub
    patch: dict[str, Any] = {}
    if req.ambilight_hue is not None:
        patch["ambilight_hue"] = req.ambilight_hue
    if req.ambilight_profile in ("cinema", "vivid", "gaming"):
        patch["ambilight_profile"] = req.ambilight_profile
    if req.screensaver_mode is not None:
        patch["screensaver_mode"] = normalize_screensaver_mode(req.screensaver_mode, app.state.modules["photos"])
    if patch:
        await hub.update_tv_state(patch)
        if req.ambilight_hue is False:
            await hub.restore_ambilight()
    return hub.tv_state


# ---------------------------------------------------------------------------
# WebSockets: /ws/ha-bridge, /ws/tv, /ws/remote
# ---------------------------------------------------------------------------
@app.websocket("/ws/ha-bridge")
async def ws_ha_bridge(ws: WebSocket):
    await ws.accept()
    if not app.state.modules["home_assistant"]:
        await ws.close(code=1008)
        return
    hub: BridgeHub = app.state.hub
    try:
        raw_auth = await asyncio.wait_for(ws.receive_text(), timeout=8.0)
        auth_msg = json.loads(raw_auth)
        token = str(auth_msg.get("token") or "")
        if auth_msg.get("type") != "auth" or not hub.bridge_token or not hmac.compare_digest(token, hub.bridge_token):
            await ws.close(code=4001)
            return
    except Exception:
        await ws.close(code=4001)
        return

    hub.ha_ws = ws
    with contextlib.suppress(Exception):
        await hub.refresh_system_telemetry()
    await ws.send_text(json.dumps({"type": "auth_ok", "state": hub.tv_state}, ensure_ascii=False))
    await hub.broadcast_state()

    try:
        while True:
            raw = await ws.receive_text()
            msg = json.loads(raw)
            mtype = msg.get("type")
            if mtype == "ha_snapshot":
                await hub.update_ha_entities(msg.get("entities") or {}, replace=True)
            elif mtype == "ha_state_changed":
                eid = msg.get("entity_id")
                state_obj = msg.get("state")
                if eid and isinstance(state_obj, dict):
                    await hub.update_ha_entities({eid: state_obj}, replace=False)
            elif mtype == "rpc_result":
                hub.handle_ha_rpc_result(
                    str(msg.get("id") or ""),
                    bool(msg.get("ok")),
                    msg.get("result"),
                    str(msg.get("error") or ""),
                )
            elif mtype == "ha_command":
                cmd = str(msg.get("command") or "")
                data = msg.get("data") or {}
                if cmd:
                    await dispatch_command(app, cmd, data)
            elif mtype == "ping":
                await ws.send_text('{"type":"pong"}')
    except WebSocketDisconnect:
        pass
    except Exception:
        pass
    finally:
        if hub.ha_ws is ws:
            hub.ha_ws = None
            await hub.update_tv_state({"ha_connected": False})


@app.websocket("/ws/tv")
async def ws_tv(ws: WebSocket):
    await ws.accept()
    hub: BridgeHub = app.state.hub
    hub.tv_clients.add(ws)
    with contextlib.suppress(Exception):
        await hub.refresh_system_telemetry()
    await ws.send_text(json.dumps({
        "type": "init",
        "state": hub.tv_state,
        "ha_entities": hub.get_public_ha_entities(),
    }, ensure_ascii=False))
    try:
        while True:
            raw = await ws.receive_text()
            msg = json.loads(raw)
            mtype = msg.get("type")
            if mtype == "tv_state_update":
                patch = msg.get("patch") or {}
                if isinstance(patch, dict):
                    allowed = {
                        "playback_state", "active_app", "source_type", "title", "subtitle",
                        "series_name", "season_number", "episode_number", "media_content_id",
                        "artwork_url", "duration", "position", "audio_index", "subtitle_index",
                        "audio_tracks", "subtitle_tracks", "screensaver_active", "pip_active",
                    }
                    clean_patch = {k: v for k, v in patch.items() if k in allowed}
                    if (
                        hub.tv_state.get("sleep_at_end_of_episode")
                        and hub.tv_state.get("playback_state") == "playing"
                        and clean_patch.get("playback_state") == "idle"
                        and msg.get("ended_naturally")
                    ):
                        await dispatch_command(app, "power_off", {"reason": "End of episode"})
                        clean_patch["sleep_at_end_of_episode"] = False
                    if clean_patch:
                        await hub.update_tv_state(clean_patch)
                        if clean_patch.get("playback_state") in ("idle", "paused") and not hub.tv_state.get("screensaver_active"):
                            await hub.restore_ambilight()
            elif mtype == "ambilight_frame":
                await hub.apply_ambilight_frame(msg.get("zones") or [], active=bool(msg.get("active", True)))
            elif mtype == "ping":
                await ws.send_text('{"type":"pong"}')
    except WebSocketDisconnect:
        pass
    except Exception:
        pass
    finally:
        hub.tv_clients.discard(ws)


@app.get("/api/audio/stream")
async def api_audio_stream_status():
    return app.state.audio_stream.get_status()


class AudioStreamModeReq(BaseModel):
    mode: str = "headphone"


@app.post("/api/audio/stream/mode")
async def api_audio_stream_mode(req: AudioStreamModeReq):
    status = await app.state.audio_stream.set_mode(req.mode)
    return {"status": "ok", **status}


@app.websocket("/ws/audio")
async def ws_audio(ws: WebSocket):
    await ws.accept()
    streamer: AudioStreamManager = app.state.audio_stream
    await streamer.register(ws)
    try:
        while True:
            raw = await ws.receive_text()
            with contextlib.suppress(Exception):
                msg = json.loads(raw)
                if msg.get("type") == "mode" and msg.get("mode"):
                    await streamer.set_mode(str(msg["mode"]))
                elif msg.get("type") == "ping":
                    await ws.send_text('{"type":"pong"}')
    except WebSocketDisconnect:
        pass
    except Exception:
        pass
    finally:
        await streamer.unregister(ws)


@app.websocket("/ws/remote")
async def ws_remote(ws: WebSocket):
    await ws.accept()
    hub: BridgeHub = app.state.hub
    hub.remote_clients.add(ws)
    with contextlib.suppress(Exception):
        await hub.refresh_system_telemetry()
    await ws.send_text(json.dumps({
        "type": "init",
        "state": hub.tv_state,
        "ha_entities": hub.get_public_ha_entities(),
    }, ensure_ascii=False))
    try:
        while True:
            raw = await ws.receive_text()
            msg = json.loads(raw)
            mtype = msg.get("type")
            if mtype == "command":
                cmd = str(msg.get("command") or "")
                data = msg.get("data") or {}
                if cmd:
                    await dispatch_command(app, cmd, data)
            elif mtype == "text_input":
                await hub.broadcast_to_tv({"type": "text_input", "text": str(msg.get("text") or "")})
            elif mtype == "ping":
                await ws.send_text('{"type":"pong"}')
    except WebSocketDisconnect:
        pass
    except Exception:
        pass
    finally:
        hub.remote_clients.discard(ws)


# ---------------------------------------------------------------------------
# Static Web UIs: /tv and /remote
# ---------------------------------------------------------------------------
@app.get("/tv")
@app.get("/tv/")
async def serve_tv_index():
    return FileResponse(WEB_DIR / "tv" / "index.html")


@app.get("/remote")
@app.get("/remote/")
async def serve_remote_index():
    return FileResponse(WEB_DIR / "remote" / "index.html")


@app.get("/audio")
@app.get("/audio/")
async def serve_audio_index():
    return FileResponse(WEB_DIR / "audio" / "index.html")


if (WEB_DIR / "tv").exists():
    app.mount("/tv", StaticFiles(directory=str(WEB_DIR / "tv"), html=True), name="tv_static")
if (WEB_DIR / "remote").exists():
    app.mount("/remote", StaticFiles(directory=str(WEB_DIR / "remote"), html=True), name="remote_static")
if (WEB_DIR / "audio").exists():
    app.mount("/audio", StaticFiles(directory=str(WEB_DIR / "audio"), html=True), name="audio_static")
