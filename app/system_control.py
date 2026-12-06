"""System control: Wayland HDMI DPMS (wlopm), PipeWire/Pulse audio, and AirPlay state."""

from __future__ import annotations

import asyncio
import json
import os
import re
from pathlib import Path
from typing import Any

from .config import env_path

_RUNTIME_DIR = Path(os.environ.get("XDG_RUNTIME_DIR") or f"/run/user/{os.getuid()}")
AIRPLAY_STATUS_PATH = env_path("AIRPLAY_STATUS", _RUNTIME_DIR / "tv-hub-airplay.json")
_hdmi_label = "TV (HDMI)"
_display_output = "HDMI-A-1"
_airplay_enabled = False
_airplay_service_name = "TV Hub"


def configure_system(hdmi_label: str, display_output: str, airplay_enabled: bool, airplay_service_name: str) -> None:
    global _hdmi_label, _display_output, _airplay_enabled, _airplay_service_name
    _hdmi_label = hdmi_label
    _display_output = display_output
    _airplay_enabled = airplay_enabled
    _airplay_service_name = airplay_service_name


def _wayland_env() -> dict[str, str]:
    env = os.environ.copy()
    uid = os.getuid()
    runtime_dir = env.get("XDG_RUNTIME_DIR") or f"/run/user/{uid}"
    env["XDG_RUNTIME_DIR"] = runtime_dir
    if not env.get("PULSE_SERVER"):
        pulse_sock = Path(runtime_dir) / "pulse" / "native"
        if pulse_sock.exists():
            env["PULSE_SERVER"] = f"unix:{pulse_sock}"
    if not env.get("WAYLAND_DISPLAY"):
        rt = Path(runtime_dir)
        sockets = sorted(p.name for p in rt.glob("wayland-*") if not p.name.endswith(".lock"))
        env["WAYLAND_DISPLAY"] = sockets[0] if sockets else "wayland-0"
    if not env.get("DBUS_SESSION_BUS_ADDRESS"):
        bus = Path(runtime_dir) / "bus"
        if bus.exists():
            env["DBUS_SESSION_BUS_ADDRESS"] = f"unix:path={bus}"
    return env


async def _run_cmd(args: list[str], timeout: float = 4.0) -> tuple[int, str, str]:
    try:
        proc = await asyncio.create_subprocess_exec(
            *args,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
            env=_wayland_env(),
        )
    except OSError:
        return 127, "", f"Could not run {args[0]}"
    try:
        out, err = await asyncio.wait_for(proc.communicate(), timeout=timeout)
    except asyncio.TimeoutError:
        proc.kill()
        await proc.wait()
        return 124, "", "timeout"
    return proc.returncode or 0, out.decode("utf-8", errors="replace"), err.decode("utf-8", errors="replace")


def read_hdmi_dpms() -> str:
    """Read the selected output's kernel DRM DPMS status."""
    for connector in sorted(Path("/sys/class/drm").glob("card*-*")):
        if connector.name.partition("-")[2] == _display_output:
            path = connector / "dpms"
            if path.exists():
                return path.read_text(encoding="utf-8", errors="ignore").strip()
    return "Unknown"


async def set_hdmi_power(on: bool) -> dict[str, Any]:
    """Turn the selected display power on or off via wlopm."""
    flag = "--on" if on else "--off"
    rc, out, err = await _run_cmd(["wlopm", flag, _display_output])
    if rc != 0:
        # Fallback: target all outputs if connector name differs
        rc, out, err = await _run_cmd(["wlopm", flag, "*"])
    await asyncio.sleep(0.25)
    dpms = read_hdmi_dpms()
    return {"ok": rc == 0, "power_on": on, "dpms": dpms, "error": err.strip()}


def _friendly_sink_label(name: str, desc: str) -> str:
    low = f"{name} {desc}".lower()
    if "hdmi" in low:
        return _hdmi_label
    if "bluez" in low:
        return desc.strip() if desc.strip() and desc != name else "Bluetooth Speaker"
    if "analog" in low:
        return "Analog Audio"
    return desc or name


async def get_audio_status() -> dict[str, Any]:
    """Inspect PipeWire/PulseAudio sinks, default sink, volume percentage, and mute state."""
    rc, default_out, _ = await _run_cmd(["pactl", "get-default-sink"])
    default_sink = default_out.strip() if rc == 0 else ""

    sinks: list[dict[str, Any]] = []
    rc_list, list_out, _ = await _run_cmd(["pactl", "--format=json", "list", "sinks"])
    if rc_list == 0 and list_out.strip():
        try:
            raw_sinks = json.loads(list_out)
            for s in raw_sinks:
                sname = s.get("name", "")
                if not sname or "auto_null" in sname or sname == "tv_hub_headphone":
                    continue
                props = s.get("properties") or {}
                desc = props.get("node.nick") or props.get("device.description") or s.get("description") or sname
                vol_pct = 50
                vol_map = s.get("volume") or {}
                for ch in vol_map.values():
                    pct_str = str(ch.get("value_percent", ""))
                    m = re.search(r"(\d+)%", pct_str)
                    if m:
                        vol_pct = int(m.group(1))
                        break
                sinks.append({
                    "name": sname,
                    "label": _friendly_sink_label(sname, desc),
                    "description": desc,
                    "is_default": sname == default_sink,
                    "is_bluetooth": "bluez" in sname.lower(),
                    "is_hdmi": "hdmi" in sname.lower(),
                    "volume": min(100, max(0, vol_pct)),
                    "muted": bool(s.get("mute", False)),
                })
        except Exception:
            pass

    active = next((s for s in sinks if s["is_default"]), sinks[0] if sinks else None)
    return {
        "default_sink": default_sink,
        "volume": active["volume"] if active else 60,
        "muted": active["muted"] if active else False,
        "active_label": active["label"] if active else _hdmi_label,
        "sinks": sinks,
    }


async def set_volume(percent: int) -> dict[str, Any]:
    pct = max(0, min(100, int(percent)))
    await _run_cmd(["pactl", "set-sink-volume", "@DEFAULT_SINK@", f"{pct}%"])
    if pct > 0:
        await _run_cmd(["pactl", "set-sink-mute", "@DEFAULT_SINK@", "0"])
    return await get_audio_status()


async def adjust_volume(delta: int) -> dict[str, Any]:
    st = await get_audio_status()
    return await set_volume(st["volume"] + int(delta))


async def set_mute(muted: bool | None = None) -> dict[str, Any]:
    arg = "toggle" if muted is None else ("1" if muted else "0")
    await _run_cmd(["pactl", "set-sink-mute", "@DEFAULT_SINK@", arg])
    return await get_audio_status()


async def set_default_sink(sink_target: str) -> dict[str, Any]:
    st = await get_audio_status()
    chosen = None
    if sink_target in ("auto", _hdmi_label):
        chosen = next((s["name"] for s in st["sinks"] if s["is_hdmi"]), None)
    if not chosen:
        for s in st["sinks"]:
            if s["name"] == sink_target or s["label"] == sink_target:
                chosen = s["name"]
                break
    if chosen:
        await _run_cmd(["pactl", "set-default-sink", chosen])
        # Move any currently playing sink-inputs to the new sink
        rc, sin_out, _ = await _run_cmd(["pactl", "list", "short", "sink-inputs"])
        if rc == 0:
            for line in sin_out.splitlines():
                parts = line.split()
                if parts and parts[0].isdigit():
                    await _run_cmd(["pactl", "move-sink-input", parts[0], chosen])
    return await get_audio_status()


async def select_best_hdmi_sink_on_boot() -> dict[str, Any]:
    """Ensure HDMI sink is selected and unmuted at a comfortable 60% if currently zero/dummy."""
    st = await get_audio_status()
    hdmi = next((s for s in st["sinks"] if s["is_hdmi"]), None)
    if hdmi and not hdmi["is_default"]:
        await set_default_sink(hdmi["name"])
    await _run_cmd(["pactl", "set-sink-mute", "@DEFAULT_SINK@", "0"])
    st = await get_audio_status()
    if st["volume"] == 0:
        st = await set_volume(60)
    return st


def get_airplay_status() -> dict[str, Any]:
    """Read AirPlay (uxplay) runtime status."""
    status: dict[str, Any] = {
        "service_name": _airplay_service_name,
        "ready": False,
        "connected": False,
        "client_name": "",
        "mode": "idle",
    }
    try:
        if _airplay_enabled and AIRPLAY_STATUS_PATH.exists():
            data = json.loads(AIRPLAY_STATUS_PATH.read_text(encoding="utf-8"))
            if isinstance(data, dict):
                status.update(data)
    except Exception:
        pass
    return status
