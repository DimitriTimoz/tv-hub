"""Low-latency LAN audio streaming from PipeWire/PulseAudio to WebSocket clients."""

from __future__ import annotations

import asyncio
import contextlib
from typing import Any

from fastapi import WebSocket

HEADPHONE_SINK_NAME = "tv_hub_headphone"
SAMPLE_RATE = 48000
CHANNELS = 2
CHUNK_MS = 10
CHUNK_BYTES = int(SAMPLE_RATE * CHANNELS * 2 * (CHUNK_MS / 1000.0))  # 1920 bytes = 10 ms s16le


class AudioStreamManager:
    """Streams PipeWire/PulseAudio monitor PCM over WebSocket on demand."""

    def __init__(self) -> None:
        self.clients: set[WebSocket] = set()
        self.mode: str = "mirror"  # "headphone" (TV muted) | "mirror" (TV + headphone)
        self._lock = asyncio.Lock()
        self._proc: asyncio.subprocess.Process | None = None
        self._pump_task: asyncio.Task[Any] | None = None
        self._null_module_id: str | None = None
        self._previous_sink: str | None = None
        self._bytes_sent: int = 0
        self._last_error: str = ""

    async def _run_pactl(self, *args: str) -> tuple[int, str, str]:
        try:
            proc = await asyncio.create_subprocess_exec(
                "pactl",
                *args,
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.PIPE,
            )
            out, err = await asyncio.wait_for(proc.communicate(), timeout=4.0)
            return (
                proc.returncode or 0,
                (out or b"").decode("utf-8", errors="replace").strip(),
                (err or b"").decode("utf-8", errors="replace").strip(),
            )
        except Exception as exc:
            return 1, "", str(exc)

    async def _move_all_sink_inputs(self, target_sink: str) -> None:
        rc, out, _ = await self._run_pactl("list", "short", "sink-inputs")
        if rc != 0 or not out:
            return
        for line in out.splitlines():
            parts = line.split()
            if parts and parts[0].isdigit():
                await self._run_pactl("move-sink-input", parts[0], target_sink)

    async def _ensure_headphone_sink(self) -> str:
        rc, cur_default, _ = await self._run_pactl("get-default-sink")
        if rc == 0 and cur_default and cur_default != HEADPHONE_SINK_NAME:
            self._previous_sink = cur_default

        rc_list, list_out, _ = await self._run_pactl("list", "short", "sinks")
        sink_exists = rc_list == 0 and any(
            line.split()[1] == HEADPHONE_SINK_NAME
            for line in list_out.splitlines()
            if len(line.split()) >= 2
        )
        if not sink_exists:
            rc_mod, mod_out, mod_err = await self._run_pactl(
                "load-module",
                "module-null-sink",
                f"sink_name={HEADPHONE_SINK_NAME}",
                "sink_properties=device.description=Headphone_LAN",
            )
            if rc_mod == 0 and mod_out.isdigit():
                self._null_module_id = mod_out
            elif rc_mod != 0:
                self._last_error = mod_err or "Failed to create virtual headphone sink"
                return "@DEFAULT_MONITOR@"

        await self._run_pactl("set-default-sink", HEADPHONE_SINK_NAME)
        await self._move_all_sink_inputs(HEADPHONE_SINK_NAME)
        return f"{HEADPHONE_SINK_NAME}.monitor"

    async def _restore_hardware_sink(self) -> None:
        target = self._previous_sink
        if not target or target == HEADPHONE_SINK_NAME:
            rc, out, _ = await self._run_pactl("list", "short", "sinks")
            if rc == 0:
                for line in out.splitlines():
                    parts = line.split()
                    if len(parts) >= 2 and parts[1] not in (HEADPHONE_SINK_NAME, "auto_null"):
                        target = parts[1]
                        break
        if target and target != HEADPHONE_SINK_NAME:
            await self._run_pactl("set-default-sink", target)
            await self._move_all_sink_inputs(target)
        if self._null_module_id:
            await self._run_pactl("unload-module", self._null_module_id)
            self._null_module_id = None
        self._previous_sink = None

    async def _stop_capture_locked(self, restore_sink: bool = True) -> None:
        if self._pump_task:
            self._pump_task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await self._pump_task
            self._pump_task = None
        if self._proc:
            if self._proc.returncode is None:
                with contextlib.suppress(ProcessLookupError):
                    self._proc.terminate()
                try:
                    await asyncio.wait_for(self._proc.wait(), timeout=2.0)
                except asyncio.TimeoutError:
                    with contextlib.suppress(ProcessLookupError):
                        self._proc.kill()
                    with contextlib.suppress(Exception):
                        await self._proc.wait()
            self._proc = None
        if restore_sink and self._null_module_id:
            await self._restore_hardware_sink()

    async def _start_capture_locked(self) -> None:
        await self._stop_capture_locked(restore_sink=False)
        self._last_error = ""
        if self.mode == "headphone":
            device = await self._ensure_headphone_sink()
        else:
            if self._null_module_id:
                await self._restore_hardware_sink()
            device = "@DEFAULT_MONITOR@"

        try:
            self._proc = await asyncio.create_subprocess_exec(
                "parec",
                "--format=s16le",
                f"--rate={SAMPLE_RATE}",
                f"--channels={CHANNELS}",
                f"--latency-msec={CHUNK_MS}",
                f"--process-time-msec={CHUNK_MS}",
                f"--device={device}",
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.PIPE,
            )
        except Exception as exc:
            self._last_error = str(exc)
            self._proc = None
            return

        self._pump_task = asyncio.create_task(self._pump_loop(self._proc))

    async def _pump_loop(self, proc: asyncio.subprocess.Process) -> None:
        assert proc.stdout is not None
        try:
            while self.clients and proc.returncode is None:
                chunk = await proc.stdout.readexactly(CHUNK_BYTES)
                if not chunk:
                    break
                self._bytes_sent += len(chunk)
                dead: list[WebSocket] = []
                for ws in list(self.clients):
                    try:
                        await ws.send_bytes(chunk)
                    except Exception:
                        dead.append(ws)
                for ws in dead:
                    self.clients.discard(ws)
        except asyncio.IncompleteReadError:
            pass
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            self._last_error = str(exc)

    async def register(self, ws: WebSocket) -> None:
        async with self._lock:
            self.clients.add(ws)
            if self._proc is None or self._proc.returncode is not None:
                await self._start_capture_locked()

    async def unregister(self, ws: WebSocket) -> None:
        async with self._lock:
            self.clients.discard(ws)
            if not self.clients:
                await self._stop_capture_locked(restore_sink=True)
                self.mode = "mirror"

    async def set_mode(self, mode: str) -> dict[str, Any]:
        normalized = "headphone" if str(mode).strip().lower() == "headphone" else "mirror"
        async with self._lock:
            changed = normalized != self.mode
            self.mode = normalized
            if self.clients and changed:
                await self._start_capture_locked()
        return self.get_status()

    def get_status(self) -> dict[str, Any]:
        return {
            "active": bool(self.clients) and self._proc is not None and self._proc.returncode is None,
            "clients": len(self.clients),
            "mode": self.mode,
            "sample_rate": SAMPLE_RATE,
            "channels": CHANNELS,
            "format": "s16le",
            "chunk_ms": CHUNK_MS,
            "bytes_sent": self._bytes_sent,
            "last_error": self._last_error,
        }

    async def close(self) -> None:
        async with self._lock:
            self.clients.clear()
            await self._stop_capture_locked(restore_sink=True)
