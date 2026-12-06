"""Unit tests for TV Hub FastAPI backend, safety guardrails, IPTV, and SponsorBlock."""

from __future__ import annotations

import asyncio
import json
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import AsyncMock, MagicMock, call, patch
from urllib.parse import parse_qs, urlsplit

import httpx
from fastapi.testclient import TestClient

# Point backend config paths to an isolated temp directory for tests
_TMP = tempfile.TemporaryDirectory(prefix="tv-hub-test-")
os.environ["TV_HUB_BASE_DIR"] = _TMP.name
os.environ["TIMOZ_TV_SECRETS_PATH"] = str(Path(_TMP.name) / "secrets.json")
os.environ["TIMOZ_TV_STATE_PATH"] = str(Path(_TMP.name) / "state.json")
os.environ["TIMOZ_TV_CACHE_DIR"] = str(Path(_TMP.name) / "cache")
os.environ["TIMOZ_TV_AIRPLAY_STATUS"] = str(Path(_TMP.name) / "airplay.json")
os.environ["TIMOZ_TV_WINDOW_CMD"] = str(Path(_TMP.name) / "window.cmd")
os.environ["TIMOZ_TV_WEB_DIR"] = str(Path(__file__).resolve().parent.parent / "web")

from app.config import (  # noqa: E402
    CONFIG_PATH, SECRETS_PATH, STATE_PATH, contains_blocked_entity, get_public_config, load_app_config, load_secrets, save_state, validate_config,
)
from app.iptv_client import FRENCH_CHANNELS, INTERNATIONAL_CHANNELS, IPTVClient, rewrite_playlist, validate_iptv_request  # noqa: E402
from app.server import app  # noqa: E402
from app.youtube_client import sign_youtube_url, validate_youtube_media_request  # noqa: E402


class BackendTestCase(unittest.TestCase):
    yaml_config = ""
    secrets = {
        "jellyfin": {
            "url": "https://jellyfin.example.com",
            "username": "private-user-value",
            "password": "private-password-value",
            "api_key": "private-jellyfin-key",
        },
        "bridge_token": "private-bridge-value",
        "music_assistant": {"token": "private-music-value"},
    }

    def setUp(self) -> None:
        STATE_PATH.unlink(missing_ok=True)
        SECRETS_PATH.write_text(json.dumps(self.secrets), encoding="utf-8")
        CONFIG_PATH.write_text(self.yaml_config, encoding="utf-8")
        self.addCleanup(SECRETS_PATH.unlink, missing_ok=True)
        self.addCleanup(CONFIG_PATH.unlink, missing_ok=True)
        self.addCleanup(STATE_PATH.unlink, missing_ok=True)
        self._p1 = patch("app.server.select_best_hdmi_sink_on_boot", new=AsyncMock(return_value={}))
        self._p2 = patch("app.server.get_audio_status", new=AsyncMock(return_value={
            "default_sink": "hdmi",
            "volume": 60,
            "muted": False,
            "active_label": "TV (HDMI)",
            "sinks": [],
        }))
        self._p1.start()
        self._p2.start()
        self.client_ctx = TestClient(app)
        self.client = self.client_ctx.__enter__()

    def tearDown(self) -> None:
        self.client_ctx.__exit__(None, None, None)
        self._p1.stop()
        self._p2.stop()


class TVHubTests(BackendTestCase):
    def test_health_and_state(self) -> None:
        r = self.client.get("/api/health")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json()["status"], "ok")

        st = self.client.get("/api/state")
        self.assertEqual(st.status_code, 200)
        self.assertIn("tv", st.json())
        self.assertIn("screensaver_modes", st.json())

    def test_web_interfaces_served(self) -> None:
        tv = self.client.get("/tv")
        self.assertEqual(tv.status_code, 200)
        self.assertIn("<title>", tv.text)

        rem = self.client.get("/remote")
        self.assertEqual(rem.status_code, 200)
        self.assertIn("<title>", rem.text)

    def test_config_exposes_only_public_settings_and_gates_unavailable_modules(self) -> None:
        response = self.client.get("/api/config")
        self.assertEqual(response.status_code, 200)
        config = response.json()
        self.assertEqual(set(config), {"app", "modules", "cinema", "youtube", "gaming", "camera", "airplay", "screensaver", "ambilight", "music", "home_assistant"})
        self.assertEqual(config["app"], {
            "name": "TV Hub", "language": "en", "keyboard_layout": "qwerty", "audio_hdmi_label": "TV (HDMI)",
        })
        self.assertEqual(config["modules"], {
            "jellyfin": True, "iptv": True, "youtube": True, "seerr": False, "music": True,
            "music_assistant": False, "photos": False, "immich_kiosk": False, "gaming": False,
            "camera": False, "airplay": False, "home_assistant": True, "ai_recommender": False, "ai_assistant": False,
        })
        self.assertEqual(config["home_assistant"]["blocked_entities"], [])
        for private in ("password", "token", "api_key", "private-"):
            self.assertNotIn(private, response.text)
        for route in (
            "/api/camera/snapshot", "/api/camera/stream", "/api/frigate/snapshot", "/api/frigate/stream",
            "/api/gaming/status", "/api/kyber/status", "/api/immich/albums", "/api/seerr/status",
        ):
            with self.subTest(route=route):
                self.assertEqual(self.client.get(route).status_code, 503)
        self.assertEqual(self.client.post("/api/ha/ask", json={"text": "Test"}).status_code, 503)
        self.assertEqual(self.client.get("/api/state").json()["screensaver_modes"], [
            "Cinema Posters", "Ambient Clock", "Fireplace",
        ])

    def test_iptv_channels_and_signed_proxy_validation(self) -> None:
        response = self.client.get("/api/iptv/channels")
        self.assertEqual(response.status_code, 200)
        channels = response.json()["channels"]
        self.assertEqual([channel["id"] for channel in channels], [channel["id"] for channel in INTERNATIONAL_CHANNELS])
        self.assertEqual(channels[0]["name"], "France 24 English")

        french = IPTVClient("test", preset="fr")
        try:
            french_channels = french.list_channels()
        finally:
            self.client.portal.call(french.close)
        self.assertEqual(len(french_channels), 20)
        self.assertEqual([channel["id"] for channel in french_channels], [channel["id"] for channel in FRENCH_CHANNELS])
        self.assertEqual(next(channel["short"] for channel in french_channels if channel["id"] == "france2"), "F2")

        bad_proxy = self.client.get("/api/iptv/proxy?url=https://example.com/a.m3u8&sig=invalid")
        self.assertEqual(bad_proxy.status_code, 403)

    def test_iptv_health_caches_parallel_probes(self) -> None:
        probe = AsyncMock(side_effect=lambda channel: {
            "id": channel["id"], "online": True, "latency_ms": 15,
        })
        with patch.object(app.state.iptv, "_probe", probe):
            response = self.client.get("/api/iptv/health")
            self.assertEqual(response.status_code, 200)
            channels = response.json()["channels"]
            self.assertEqual(len(channels), len(INTERNATIONAL_CHANNELS))
            self.assertEqual(channels[0], {"id": "france24", "online": True, "latency_ms": 15})
            self.assertEqual(self.client.get("/api/iptv/health").json(), response.json())
            self.assertEqual(probe.await_count, len(INTERNATIONAL_CHANNELS))
            self.client.get("/api/iptv/health", params={"force": "true"})
            self.assertEqual(probe.await_count, 2 * len(INTERNATIONAL_CHANNELS))

    def test_iptv_channel_uses_mirror_and_rewrites_playlist_after_redirect(self) -> None:
        channel = next(channel for channel in INTERNATIONAL_CHANNELS if channel["id"] == "dw")
        primary, mirror = channel["urls"]
        playlist = (
            '#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI="keys/live.key"\n'
            '#EXT-X-MEDIA:TYPE=AUDIO,URI="audio/index.m3u8"\n'
            '#EXT-X-MAP:URI="init.mp4"\nsegment.m4s\n'
        )
        seen = []

        def upstream(request: httpx.Request) -> httpx.Response:
            url = str(request.url)
            seen.append(url)
            if url == primary:
                return httpx.Response(503)
            if url == mirror:
                return httpx.Response(302, headers={"Location": "https://cdn.example.com/live/index.m3u8"})
            return httpx.Response(200, text=playlist)

        async_client = httpx.AsyncClient(
            transport=httpx.MockTransport(upstream),
            follow_redirects=True,
            event_hooks={"request": [validate_iptv_request]},
        )
        with patch.object(app.state.iptv, "_http", async_client):
            response = self.client.get("/api/iptv/channel/dw.m3u8")
        self.client.portal.call(async_client.aclose)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.headers["cache-control"], "no-store")
        self.assertEqual(seen, [primary, primary, mirror, "https://cdn.example.com/live/index.m3u8"])
        lines = response.text.splitlines()
        targets = [parse_qs(urlsplit(line.split('"')[1] if '"' in line else line).query)["url"][0] for line in lines[1:]]
        self.assertEqual(targets, [
            f"https://cdn.example.com/live/{path}"
            for path in ("keys/live.key", "audio/index.m3u8", "init.mp4", "segment.m4s")
        ])

    def test_external_m3u_uses_final_url_and_filters_channels(self) -> None:
        source = "https://playlist.example.com/guide.m3u"
        with self.assertRaisesRegex(ValueError, "Invalid IPTV playlist origin"):
            IPTVClient("test", m3u_url="http://127.0.0.1/guide.m3u")

        async def load_playlist():
            client = IPTVClient("test", m3u_url=source, blocked_suffixes=["example.net"])
            await client.close()

            def upstream(request: httpx.Request) -> httpx.Response:
                if str(request.url) == source:
                    return httpx.Response(302, headers={"Location": "https://cdn.example.com/channels/guide.m3u"})
                return httpx.Response(200, text=(
                    '#EXTM3U\n#EXTINF:-1 tvg-id="news" group-title="News",Example News\n'
                    "live.m3u8\n#EXTINF:-1,Blocked\nhttps://media.example.net/blocked.m3u8\n"
                ))

            async with httpx.AsyncClient(
                transport=httpx.MockTransport(upstream), follow_redirects=True,
                event_hooks={"request": [validate_iptv_request]},
            ) as http:
                client._http = http
                await client.load_m3u_channels()
                self.assertEqual([channel["id"] for channel in client.list_channels()], ["news"])
                self.assertEqual(client.get_channel("news")["urls"], ["https://cdn.example.com/channels/live.m3u8"])
                self.assertFalse(client.verify_signed(
                    "https://media.example.net/blocked.m3u8", client._sign("https://media.example.net/blocked.m3u8"),
                ))

        self.client.portal.call(load_playlist)

    def test_iptv_request_validation_runs_before_redirect_target_is_fetched(self) -> None:
        visited = []

        def upstream(request: httpx.Request) -> httpx.Response:
            visited.append(str(request.url))
            return httpx.Response(302, headers={"Location": "http://127.0.0.1/playlist.m3u8"})

        async def check_redirect():
            async with httpx.AsyncClient(
                transport=httpx.MockTransport(upstream), follow_redirects=True,
                event_hooks={"request": [validate_iptv_request]},
            ) as http:
                with self.assertRaisesRegex(ValueError, "Invalid IPTV origin"):
                    await http.get("https://cdn.example.com/live.m3u8")

        self.client.portal.call(check_redirect)
        self.assertEqual(visited, ["https://cdn.example.com/live.m3u8"])

    def test_iptv_binary_proxy_only_reads_one_chunk_before_streaming(self) -> None:
        class Segment(httpx.AsyncByteStream):
            sent = 0
            closed = False

            async def __aiter__(self):
                for _ in range(48):
                    self.sent += 1
                    yield b"x" * 65536

            async def aclose(self):
                self.closed = True

        segment = Segment()
        upstream = httpx.AsyncClient(
            transport=httpx.MockTransport(lambda request: httpx.Response(200, stream=segment)),
        )

        async def open_and_close():
            try:
                content_type, _, body = await app.state.iptv.stream_proxy_response("https://cdn.example.com/seg.ts")
                self.assertEqual(content_type, "application/octet-stream")
                self.assertEqual(segment.sent, 1)
                self.assertEqual(len(await anext(body)), 65536)
                self.assertEqual(segment.sent, 1)
                await body.aclose()
                self.assertTrue(segment.closed)
            finally:
                await upstream.aclose()

        with patch.object(app.state.iptv, "_http", upstream):
            self.client.portal.call(open_and_close)

    def test_youtube_feed(self) -> None:
        videos = [{"id": "dQw4w9WgXcQ", "title": "Example"}]
        with patch("app.server.get_youtube_feed", new=AsyncMock(return_value=videos)) as feed:
            response = self.client.get("/api/youtube/feed", params={"category": "tech", "limit": 4})
            feed.assert_awaited_once_with("tech", 4, app.state.youtube_categories)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["category"], "tech")
        self.assertEqual(response.json()["items"], videos)
        self.assertEqual(len(response.json()["categories"]), 7)
        self.assertEqual(self.client.get("/api/youtube/feed?category=unknown").status_code, 400)

    def test_youtube_resolution_with_dash_and_history(self) -> None:
        save_state({"youtube_history": []})
        video_url = "https://video.googlevideo.com/videoplayback?itag=137"
        audio_url = "https://audio.googlevideo.com/videoplayback?itag=140"
        metadata = {
            "title": "Example", "duration": 120, "channel": "Channel",
            "requested_formats": [
                {"url": video_url, "vcodec": "avc1", "acodec": "none", "protocol": "https"},
                {"url": audio_url, "vcodec": "none", "acodec": "mp4a", "protocol": "https"},
            ],
        }
        with patch("app.youtube_client._run_yt_dlp", new=AsyncMock(return_value=metadata)), patch(
            "app.youtube_client.get_sponsorblock_segments", new=AsyncMock(return_value=[])
        ):
            response = self.client.post("/api/youtube/resolve", json={"url": "https://www.youtube.com/shorts/dQw4w9WgXcQ"})
        self.assertEqual(response.status_code, 200)
        video = response.json()
        self.assertEqual(video["id"], "dQw4w9WgXcQ")
        self.assertFalse(video["needs_embed"])
        self.assertFalse(video["is_hls"])
        self.assertEqual(video["mux_video_url"], video_url)
        self.assertEqual(video["mux_audio_url"], audio_url)
        self.assertTrue(video["proxy_url"].startswith("/api/youtube/mux?"))
        self.assertEqual(video["stream_url"], video["proxy_url"])
        history = self.client.get("/api/youtube/history").json()["items"]
        self.assertEqual([item["id"] for item in history], [video["id"]])
        self.assertNotIn("stream_url", history[0])

    def test_youtube_resolution_prefers_hls_master_manifest(self) -> None:
        save_state({"youtube_history": []})
        manifest_url = "https://manifest.googlevideo.com/api/manifest/hls_variant/example/1"
        metadata = {
            "title": "Demo 4K",
            "duration": 240,
            "channel": "Demo",
            "formats": [
                {
                    "format_id": "312",
                    "protocol": "m3u8_native",
                    "manifest_url": manifest_url,
                    "url": manifest_url,
                    "height": 1080,
                }
            ],
            "requested_formats": [
                {"url": "https://video.googlevideo.com/videoplayback?itag=137", "vcodec": "avc1", "acodec": "none", "protocol": "https"},
                {"url": "https://audio.googlevideo.com/videoplayback?itag=140", "vcodec": "none", "acodec": "mp4a", "protocol": "https"},
            ],
        }
        with patch("app.youtube_client._run_yt_dlp", new=AsyncMock(return_value=metadata)), patch(
            "app.youtube_client.get_sponsorblock_segments", new=AsyncMock(return_value=[])
        ):
            response = self.client.post("/api/youtube/resolve", json={"url": "https://www.youtube.com/watch?v=LXb3EKWsInQ"})
        self.assertEqual(response.status_code, 200)
        video = response.json()
        self.assertTrue(video["is_hls"])
        self.assertFalse(video["needs_embed"])
        self.assertTrue(video["proxy_url"].startswith("/api/youtube/proxy?"))
        self.assertEqual(video["mux_video_url"], "")
        self.assertEqual(video["mux_audio_url"], "")

    def test_youtube_resolution_falls_back_to_embed(self) -> None:
        with patch("app.youtube_client._run_yt_dlp", new=AsyncMock(side_effect=RuntimeError)), patch(
            "app.youtube_client.get_sponsorblock_segments", new=AsyncMock(return_value=[])
        ):
            response = self.client.post("/api/youtube/resolve", json={"url": "https://youtu.be/dQw4w9WgXcQ"})
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.json()["needs_embed"])
        self.assertEqual(response.json()["proxy_url"], "")
        self.assertIn("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?", response.json()["embed_url"])

    def test_youtube_proxy_rejects_invalid_signature_and_origin(self) -> None:
        public = "https://media.googlevideo.com/videoplayback"
        private = "http://127.0.0.1:8099/private"
        for url, sig in [(public, "invalid"), (private, sign_youtube_url(app.state.youtube_signing_secret, private))]:
            response = self.client.get("/api/youtube/proxy", params={"url": url, "sig": sig})
            self.assertEqual(response.status_code, 403)

    def test_youtube_proxy_streams_ranges_and_signs_hls_segments(self) -> None:
        base = "https://media.googlevideo.com/video/"

        def upstream(request: httpx.Request) -> httpx.Response:
            if request.url.path.endswith("/manifest"):
                return httpx.Response(200, content=b"#EXTM3U\n#EXTINF:4,\npart.mp4\n")
            self.assertEqual(str(request.url), f"{base}part.mp4")
            self.assertEqual(request.headers["range"], "bytes=0-3")
            return httpx.Response(206, content=b"test", headers={
                "Content-Type": "video/mp4", "Content-Range": "bytes 0-3/8", "Accept-Ranges": "bytes",
            })

        async_client = httpx.AsyncClient(
            transport=httpx.MockTransport(upstream),
            event_hooks={"request": [validate_youtube_media_request]},
            follow_redirects=True,
        )
        with patch.object(app.state, "youtube_http", async_client):
            url = f"{base}manifest"
            playlist = self.client.get("/api/youtube/proxy", params={
                "url": url, "sig": sign_youtube_url(app.state.youtube_signing_secret, url),
            })
            self.assertEqual(playlist.status_code, 200)
            self.assertEqual(playlist.headers["cache-control"], "no-store")
            self.assertEqual(playlist.headers["content-type"], "application/vnd.apple.mpegurl")
            segment = self.client.get(playlist.text.splitlines()[-1], headers={"Range": "bytes=0-3"})
        self.client.portal.call(async_client.aclose)
        self.assertEqual(segment.status_code, 206)
        self.assertEqual(segment.headers["content-range"], "bytes 0-3/8")
        self.assertEqual(segment.content, b"test")

    def test_youtube_mux_rejects_invalid_signature_and_binds_both_urls(self) -> None:
        video = "https://video.googlevideo.com/videoplayback"
        audio = "https://audio.googlevideo.com/videoplayback"
        sig = sign_youtube_url(app.state.youtube_signing_secret, video, audio)
        for signature, audio_url in [("invalid", audio), (sig, audio + "?itag=140")]:
            response = self.client.get("/api/youtube/mux", params={"v": video, "a": audio_url, "sig": signature})
            self.assertEqual(response.status_code, 403)

    def test_youtube_mux_streams_only_the_signed_tracks(self) -> None:
        video = "https://video.googlevideo.com/videoplayback"
        audio = "https://audio.googlevideo.com/videoplayback"
        sig = sign_youtube_url(app.state.youtube_signing_secret, video, audio)

        async def chunks():
            yield b"fragmented MP4"

        with patch("app.server.stream_ffmpeg_mux", return_value=chunks()) as mux:
            response = self.client.get("/api/youtube/mux", params={"v": video, "a": audio, "sig": sig})
            mux.assert_called_once_with(video, audio)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.headers["content-type"], "video/mp4")
        self.assertEqual(response.content, b"fragmented MP4")

    def test_remote_catalog(self) -> None:
        resume = [{"id": "jellyfin-id", "name": "Film"}]
        trending = [{"id": "dQw4w9WgXcQ", "title": "Example"}]
        with patch.object(app.state.jellyfin, "get_library", new=AsyncMock(return_value={"items": resume})) as library, patch(
            "app.server.get_youtube_feed", new=AsyncMock(return_value=trending)
        ):
            response = self.client.get("/api/remote/catalog")
            library.assert_awaited_once_with(filter_mode="resume", limit=16)
        self.assertEqual(response.status_code, 200)
        catalog = response.json()
        self.assertEqual(catalog["resume"], resume)
        self.assertEqual(catalog["youtube_trending"], trending)
        self.assertEqual(len(catalog["channels"]), len(INTERNATIONAL_CHANNELS))
        self.assertTrue(catalog["radios"])

    def test_play_iptv_and_channel_up_wake_tv_and_dispatch(self) -> None:
        requests = [
            ("play_iptv", {"channel_id": "france24"}, {"type": "play_iptv", "channel_id": "france24"}),
            ("channel_up", {}, {"type": "command", "command": "channel_up", "data": {}}),
            ("channel_down", {}, {"type": "command", "command": "channel_down", "data": {}}),
            ("open_detail", {"item_id": "jf-id"}, {"type": "open_detail", "item_id": "jf-id"}),
            ("open_keyboard", {"target": "youtube"}, {
                "type": "command", "command": "open_keyboard", "data": {"target": "youtube"},
            }),
        ]
        hub = app.state.hub
        with patch("app.server.set_hdmi_power", new=AsyncMock(return_value={"ok": True})) as wake, patch.object(
            hub, "broadcast_to_tv", new=AsyncMock()
        ) as broadcast:
            for command, data, message in requests:
                hub.tv_state["power"] = "standby"
                response = self.client.post("/api/tv/command", json={"command": command, "data": data})
                self.assertEqual(response.status_code, 200)
                self.assertTrue(response.json()["ok"])
                self.assertEqual(hub.tv_state["power"], "on")
            self.assertEqual(wake.await_args_list, [call(True)] * len(requests))
            self.assertEqual(broadcast.await_args_list, [call(message) for _, _, message in requests])

    def test_tv_settings_persistence(self) -> None:
        r = self.client.post("/api/tv/settings", json={"ambilight_hue": True, "screensaver_mode": "Horloge Ambiante"})
        self.assertEqual(r.status_code, 200)
        data = r.json()
        self.assertTrue(data["ambilight_hue"])
        self.assertEqual(data["screensaver_mode"], "Ambient Clock")
        self.assertEqual(json.loads(STATE_PATH.read_text())["screensaver_mode"], "Ambient Clock")

    def test_iptv_proxy_blocks_ssrf_targets_and_missing_sig(self) -> None:
        unsafe = [
            "http://169.254.169.254/latest/meta-data",
            "http://127.0.0.1:8123/",
            "http://192.168.1.2:8099/",
            "http://localhost/",
            "http://100.64.0.1/",
        ]
        iptv = app.state.iptv
        for target in unsafe:
            self.assertFalse(iptv.verify_signed(target, iptv._sign(target)))
            with self.assertRaises(ValueError):
                self.client.portal.call(validate_iptv_request, httpx.Request("GET", target))
            with self.assertRaises(ValueError):
                rewrite_playlist(f"#EXTM3U\n{target}\n".encode(), "https://cdn.example.com/live/index.m3u8", iptv.make_proxy_url)

        missing_sig = self.client.get("/api/iptv/proxy?url=https://cdn.example.com/a.ts")
        self.assertEqual(missing_sig.status_code, 403)


class ConfiguredTVHubTests(BackendTestCase):
    yaml_config = """
language: fr
app:
  name: Lab TV
  audio_hdmi_label: Projector
  display_output: DP-1
jellyfin:
  url: https://media.example.com
  device_name: Lab TV
  device_id: lab-01
cinema:
  seerr_url: https://seerr.example.com?api_key=private-url-key
seerr:
  url: https://seerr.example.com
  api_key: private-seerr-value
music_assistant:
  url: http://music.example.com:8095
music:
  radios:
    - name: Example Radio
      url: https://radio.example.com/live.mp3
immich:
  url: https://photos.example.com
  api_key: private-photo-value
  kiosk_enabled: true
camera:
  enabled: true
  type: snapshot
  snapshot_url: http://camera.example.com/image.jpg
  title: Garden
  privacy_entity: input_boolean.camera_privacy
  sensors:
    person_count: sensor.people
gaming:
  enabled: true
  stream_url: https://stream.example.com
  cards:
    - title: Play
      token: private-card-value
airplay:
  enabled: true
  service_name: Lab AirPlay
ollama:
  url: http://ollama.example.com:11434
  model: example-model
  owner_name: Example Owner
home_assistant:
  bridge_token: private-yaml-bridge
  blocked_entities: [switch.test_plug]
  modes:
    entity_id: input_select.mode
    options: [Home]
  assistant:
    conversation_agent: conversation.test
    quick_prompts: [Turn on the light]
youtube:
  categories:
    - name: Sciences
      query: documentaire scientifique français
iptv:
  preset: fr
"""

    def test_yaml_config_merge_and_blocked_ha_entities(self) -> None:
        cfg = load_secrets()
        self.assertEqual(cfg["jellyfin"]["api_key"], self.secrets["jellyfin"]["api_key"])
        self.assertEqual(cfg["jellyfin"]["url"], "https://media.example.com")
        self.assertEqual(SECRETS_PATH.read_text(encoding="utf-8"), json.dumps(self.secrets))
        self.assertEqual(app.state.hub.bridge_token, "private-yaml-bridge")
        response = self.client.get("/api/config")
        public = response.json()
        self.assertEqual(public["app"], {
            "name": "Lab TV", "language": "fr", "keyboard_layout": "azerty", "audio_hdmi_label": "Projector",
        })
        self.assertTrue(all(public["modules"].values()))
        self.assertEqual(public["cinema"]["seerr_url"], "https://seerr.example.com")
        self.assertEqual(public["gaming"]["cards"], [{"title": "Play"}])
        self.assertFalse(public["gaming"]["has_container_control"])
        self.assertEqual(public["camera"]["sensors"]["person_count"], "sensor.people")
        self.assertEqual(public["home_assistant"]["modes"]["options"], ["Home"])
        self.assertEqual(public["youtube"]["categories"], [{"id": "sciences", "label": "Sciences"}])
        self.assertNotIn("private-", response.text)
        self.assertNotIn("conversation.test", response.text)

        self.assertEqual(contains_blocked_entity({"entity_id": ["light.test", " SWITCH.TEST_PLUG "]}), "switch.test_plug")
        self.assertIsNone(contains_blocked_entity({"entity_id": "light.test"}, ["switch.test_plug"]))
        denied = self.client.post("/api/ha/service", json={
            "domain": "switch", "service": "turn_off", "service_data": {"entity_id": "switch.test_plug"},
        })
        self.assertEqual(denied.status_code, 403)
        self.assertIn("Protected entity", denied.json()["detail"])
        self.client.portal.call(app.state.hub.update_ha_entities, {
            "switch.test_plug": {"state": "on"},
            "light.test": {"state": "off"},
        })
        self.assertEqual(app.state.hub.get_public_ha_entities(), {"light.test": {"state": "off"}})
        self.assertEqual(self.client.get("/api/ha/state").json()["entities"], {"light.test": {"state": "off"}})

        rpc = AsyncMock(return_value={"response": {"speech": {"plain": {"speech": "Bonsoir"}}}})
        with patch.object(app.state.hub, "call_ha_service", rpc):
            self.assertEqual(self.client.post("/api/ha/ask", json={"text": "Salut"}).json()["reply"], "Bonsoir")
        rpc.assert_awaited_once_with(
            "conversation", "process", {"agent_id": "conversation.test", "language": "fr", "text": "Salut"},
            return_response=True,
        )
        self.assertEqual(len(self.client.get("/api/iptv/channels").json()["channels"]), 20)
        with patch.object(app.state.music, "_ma_cmd", AsyncMock(return_value=[])):
            music = self.client.get("/api/music/overview").json()
        self.assertEqual(music["radios"][0]["stream_url"], "https://radio.example.com/live.mp3")
        mode = self.client.post("/api/tv/settings", json={"screensaver_mode": "Souvenirs Immich"})
        self.assertEqual(mode.json()["screensaver_mode"], "Immich Memories")

    def test_jellyfin_api_key_uses_existing_user_without_password_login(self) -> None:
        visited = []

        def upstream(request: httpx.Request) -> httpx.Response:
            visited.append(request.url.path)
            self.assertIn('Token="private-jellyfin-key"', request.headers["authorization"])
            self.assertIn('DeviceId="lab-01"', request.headers["authorization"])
            if request.url.path == "/Users":
                return httpx.Response(200, json=[{"Id": "user-1", "Name": "private-user-value"}])
            return httpx.Response(200, json={"Items": [{"Name": "Drama"}]})

        async def library_genres():
            async with httpx.AsyncClient(transport=httpx.MockTransport(upstream)) as client:
                with patch.object(app.state.jellyfin, "_http", client):
                    return await app.state.jellyfin.get_genres()

        self.assertEqual(self.client.portal.call(library_genres), ["Drama"])
        self.assertEqual(visited, ["/Users", "/Genres"])

    def test_snapshot_alias_privacy_and_stream_only_gaming(self) -> None:
        get = AsyncMock(return_value=httpx.Response(
            200, content=b"snapshot", headers={"content-type": "image/jpeg"},
            request=httpx.Request("GET", "http://camera.example.com/image.jpg"),
        ))
        with patch.object(app.state.camera_http, "get", get):
            for route in ("/api/camera/snapshot", "/api/frigate/snapshot"):
                response = self.client.get(route)
                self.assertEqual(response.status_code, 200)
                self.assertEqual(response.content, b"snapshot")
            get.assert_has_awaits([call("http://camera.example.com/image.jpg")] * 2)
            self.client.portal.call(app.state.hub.update_ha_entities, {"input_boolean.camera_privacy": {"state": "on"}})
            for route in ("/api/camera/snapshot", "/api/frigate/stream"):
                self.assertEqual(self.client.get(route).status_code, 403)
            self.assertEqual(get.await_count, 2)
        with patch.object(app.state.kyber, "send_window_command", return_value=True) as window:
            response = self.client.post("/api/gaming/start")
        window.assert_called_once_with("OPEN_KYBER https://stream.example.com")
        self.assertTrue(response.json()["running"])
        self.assertTrue(response.json()["api_ready"])
        self.assertFalse(response.json()["has_container_control"])

    def test_navigation_can_close_the_fullscreen_kiosk(self) -> None:
        for command in ("home", "back", "select"):
            with (
                self.subTest(command=command),
                patch.object(app.state.kyber, "send_window_command") as window,
                patch.object(app.state.hub, "broadcast_to_tv", new_callable=AsyncMock) as broadcast,
            ):
                self.assertTrue(self.client.post("/api/tv/command", json={"command": command}).json()["ok"])
                if command == "select":
                    window.assert_not_called()
                else:
                    window.assert_called_once_with("CLOSE_EXTRA")
                broadcast.assert_awaited_once_with({"type": "command", "command": command, "data": {}})

    def test_toml_config_validation_and_schema_endpoint(self) -> None:
        schema = self.client.get("/api/config/schema")
        self.assertEqual(schema.status_code, 200)
        self.assertIn("properties", schema.json())

        with tempfile.TemporaryDirectory() as tmp:
            toml_path = Path(tmp) / "custom.toml"
            toml_path.write_text(
                '[app]\nname = "Studio TV"\nlanguage = "fr"\n[iptv]\npreset = "fr"\n[screensaver]\nfireplace_video_url = "https://cdn.example.com/fire.mp4"\n',
                encoding="utf-8",
            )
            loaded = load_app_config(toml_path)
        self.assertEqual(loaded["app"]["name"], "Studio TV")
        self.assertEqual(loaded["app"]["language"], "fr")
        self.assertTrue(validate_config(loaded)["valid"])
        pub = get_public_config(loaded)
        self.assertEqual(pub["screensaver"]["fireplace_video_url"], "https://cdn.example.com/fire.mp4")

        bad = validate_config({"app": {"language": "de"}, "jellyfin": {"url": "ftp://invalid"}})
        self.assertFalse(bad["valid"])
        self.assertGreaterEqual(len(bad["errors"]), 2)

    def test_ambilight_zones_and_blocked_entity_protection(self) -> None:
        hub = app.state.hub
        fake_ws = AsyncMock()
        hub.ha_ws = fake_ws
        hub.ha_entities["light.test"] = {"state": "on", "attributes": {"brightness": 120, "color_mode": "color_temp", "color_temp_kelvin": 2700}}
        self.client.portal.call(hub.update_tv_state, {"ambilight_hue": True})
        self.client.portal.call(
            hub.apply_ambilight_frame,
            [
                {"entity_id": "switch.test_plug", "rgb": [255, 0, 0], "brightness_pct": 80, "transition": 0.2},
                {"entity_id": "light.test", "rgb": [255, 64, 16], "brightness_pct": 75, "transition": 0.25},
            ],
            True,
        )
        sent = [json.loads(c.args[0]) for c in fake_ws.send_text.await_args_list if "call_service" in c.args[0]]
        self.assertEqual(len(sent), 1)
        self.assertEqual(sent[0]["service_data"]["entity_id"], "light.test")
        self.assertEqual(sent[0]["service_data"]["rgb_color"], [255, 64, 16])

        self.client.portal.call(hub.restore_ambilight)
        restored = [json.loads(c.args[0]) for c in fake_ws.send_text.await_args_list if "call_service" in c.args[0]][-1]
        self.assertEqual(restored["service_data"]["entity_id"], "light.test")
        self.assertEqual(restored["service_data"]["color_temp_kelvin"], 2700)

    def test_concurrent_volume_changes_accumulate(self):
        volume = 60

        async def adjust(delta):
            nonlocal volume
            target = volume + delta
            await asyncio.sleep(0.01)
            volume = target
            return {"volume": volume, "muted": False}

        async def send_both():
            async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
                return await asyncio.gather(*(client.post("/api/audio/volume", json={"delta": 5}) for _ in range(2)))

        with patch("app.server.adjust_volume", side_effect=adjust):
            results = self.client.portal.call(send_both)
        self.assertEqual(sorted(r.json()["volume"] for r in results), [65, 70])
        self.assertEqual(app.state.hub.tv_state["volume"], 70)

    def test_audio_stream_endpoints_and_ui(self):
        page = self.client.get("/audio")
        self.assertEqual(page.status_code, 200)
        self.assertIn("Audio TV", page.text)

        st = self.client.get("/api/audio/stream")
        self.assertEqual(st.status_code, 200)
        self.assertEqual(st.json()["mode"], "mirror")
        self.assertEqual(st.json()["sample_rate"], 48000)

        upd = self.client.post("/api/audio/stream/mode", json={"mode": "headphone"})
        self.assertEqual(upd.status_code, 200)
        self.assertEqual(upd.json()["mode"], "headphone")
        streamer = app.state.audio_stream
        listener = object()
        streamer.clients.add(listener)
        with patch.object(streamer, "_stop_capture_locked", AsyncMock()) as stop:
            self.client.portal.call(streamer.unregister, listener)
        stop.assert_awaited_once_with(restore_sink=True)
        self.assertEqual(streamer.mode, "mirror")

    def test_strm_playback_discovers_audio_and_transcodes_eac3(self):
        video = {"Type": "Video", "Index": 0, "Codec": "h264"}
        audio = {"Type": "Audio", "Index": 1, "Codec": "eac3", "IsDefault": True}
        item = {"Id": "movie", "Type": "Movie", "Name": "Movie", "MediaSources": [
            {"Id": "stub", "Container": "strm", "MediaStreams": [video]},
        ]}
        subtitle = {"Type": "Subtitle", "Index": 3, "Codec": "subrip", "IsDefault": True, "IsForced": True}
        playback = {"MediaSources": [{"Id": "resolved", "Container": "mkv", "MediaStreams": [video, audio, subtitle]}]}
        jf = app.state.jellyfin
        with (patch.object(jf, "ensure_auth", AsyncMock(return_value=("user", "token"))),
              patch.object(jf, "get_json", AsyncMock(side_effect=[item, playback])) as get):
            response = self.client.get("/api/jellyfin/play/movie")
        get.assert_awaited_with("/Items/movie/PlaybackInfo", {"UserId": "user"})
        self.assertEqual(response.status_code, 200)
        session = response.json()
        self.assertEqual(session["mode"], "hls")
        self.assertEqual(session["audio_tracks"][0]["codec"], "eac3")
        self.assertTrue(session["subtitle_tracks"][0]["forced"])
        self.assertTrue(session["subtitle_tracks"][0]["default"])
        self.assertEqual(session["subtitle_tracks"][0]["url"], "/api/jellyfin/subtitles/movie/resolved/3.vtt")
        query = parse_qs(urlsplit(session["stream_url"]).query)
        self.assertEqual(query["MediaSourceId"], ["resolved"])
        self.assertEqual(query["AudioStreamIndex"], ["1"])
        self.assertEqual(query["AudioCodec"], ["aac"])
        self.assertEqual(query["AllowAudioStreamCopy"], ["false"])

    def test_syncplay_endpoints_and_group_list(self):
        with patch.object(self.client.app.state.syncplay, "list_groups", AsyncMock(return_value=[
            {"group_id": "grp-1", "group_name": "Test Party", "participants": ["Alice"], "state": "Playing", "playing_item_id": "item-1", "last_updated": ""}
        ])):
            res = self.client.get("/api/jellyfin/syncplay/groups")
            self.assertEqual(res.status_code, 200)
            data = res.json()
            self.assertEqual(len(data["groups"]), 1)
            self.assertEqual(data["groups"][0]["group_name"], "Test Party")
            self.assertFalse(data["state"]["active"])

    def test_syncplay_new_reads_tv_state_and_returns_502_on_error(self):
        sp = self.client.app.state.syncplay
        hub = self.client.app.state.hub
        hub.tv_state["source_type"] = "jellyfin"
        hub.tv_state["playback_state"] = "playing"
        hub.tv_state["media_content_id"] = "jf-item-42"
        hub.tv_state["position"] = 123.5

        mock_create = AsyncMock(return_value={
            "active": True,
            "group_id": "grp-42",
            "group_name": "Salon Party",
            "participants": ["dimitri"],
            "is_playing": True,
            "item_id": "jf-item-42",
            "last_error": "",
        })
        with patch.object(sp, "create_group", mock_create):
            res = self.client.post("/api/jellyfin/syncplay/new", json={"group_name": "Salon Party"})
            self.assertEqual(res.status_code, 200)
            self.assertTrue(res.json()["state"]["active"])
            mock_create.assert_awaited_once_with(
                "Salon Party",
                current_item_id="jf-item-42",
                position_sec=123.5,
            )

        with patch.object(sp, "create_group", AsyncMock(side_effect=RuntimeError("boom"))):
            err_res = self.client.post("/api/jellyfin/syncplay/new", json={"group_name": "Salon Party"})
            self.assertEqual(err_res.status_code, 502)
            self.assertIn("SyncPlay error: boom", err_res.json()["detail"])

    def test_syncplay_ws_sends_auth_header_and_uses_get_playback_session(self):
        sp = self.client.app.state.syncplay
        jf = self.client.app.state.jellyfin
        hub = self.client.app.state.hub
        fake_ws = MagicMock()
        fake_ws.close = AsyncMock()
        fake_ws.__aiter__ = lambda self_: _async_empty_iter()

        async def _async_empty_iter():
            if False:
                yield ""

        async def run_check():
            with patch.object(jf, "ensure_auth", AsyncMock(return_value=("user-1", "tok-1"))), patch.object(
                sp, "_declare_capabilities", AsyncMock()
            ), patch("app.syncplay.websockets.connect", AsyncMock(return_value=fake_ws)) as ws_connect:
                await sp._ensure_ws()
                ws_connect.assert_awaited_once()
                _, kwargs = ws_connect.call_args
                self.assertEqual(
                    kwargs["additional_headers"],
                    {"Authorization": jf._auth_header()},
                )
                await sp._stop_ws()

            hub.tv_state["source_type"] = "jellyfin"
            hub.tv_state["media_content_id"] = "other-item"
            fake_session = {"item": {"id": "item-99", "name": "Film"}, "stream_url": "/api/jellyfin/direct/item-99"}
            with patch.object(jf, "get_playback_session", AsyncMock(return_value=fake_session)) as get_sess, patch.object(
                hub, "broadcast_to_tv", AsyncMock()
            ) as broadcast, patch.object(hub, "update_tv_state", AsyncMock()):
                await sp._handle_ws_message({
                    "MessageType": "SyncPlayGroupUpdate",
                    "Data": {
                        "Type": "PlayQueue",
                        "GroupId": "grp-99",
                        "Data": {
                            "GroupName": "Party",
                            "Participants": ["dimitri"],
                            "State": "Playing",
                            "PlayingItemIndex": 0,
                            "StartPositionTicks": 50_000_000,
                            "Playlist": [{"ItemId": "item-99", "PlaylistItemId": "pl-1"}],
                        },
                    },
                })
                get_sess.assert_awaited_once_with("item-99")
                broadcast.assert_awaited_once()
                sent_msg = broadcast.call_args[0][0]
                self.assertEqual(sent_msg["type"], "syncplay_load")
                self.assertEqual(sent_msg["session"], fake_session)
                self.assertEqual(sent_msg["position_sec"], 5.0)

        asyncio.run(run_check())


if __name__ == "__main__":
    unittest.main()
