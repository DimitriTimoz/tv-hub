"""Kyber Gaming (RTX 4060 Ryzen) on-demand container controller & Wayland window bridge."""

from __future__ import annotations

import asyncio
import os
from pathlib import Path
from typing import Any

import httpx

WINDOW_CMD_PATH = Path(os.environ.get("TIMOZ_TV_WINDOW_CMD", "/run/user/1053/timoz-tv-window.cmd"))
KYBER_SSH_KEY = Path(os.environ.get("TIMOZ_TV_KYBER_KEY", "/srv/docker/timoz-tv/kyber_key"))


class KyberClient:
    """Manages starting/stopping kyber-gaming on Ryzen and opening fullscreen Wayland window."""

    def __init__(
        self,
        host: str = "192.168.1.14",
        stream_url: str = "https://192.168.1.14:8080",
        api_url: str = "https://192.168.1.14:8081",
    ) -> None:
        self.host = host
        self.stream_url = stream_url.rstrip("/")
        self.api_url = api_url.rstrip("/")
        self._http = httpx.AsyncClient(verify=False, timeout=httpx.Timeout(4.0, connect=2.0))

    async def close(self) -> None:
        await self._http.aclose()

    async def _ssh_ctl(self, action: str) -> tuple[bool, str]:
        if action not in ("status", "start", "stop"):
            raise ValueError("Action invalide")
        if not KYBER_SSH_KEY.exists():
            return False, "Clé SSH kyber_key absente"
        proc = await asyncio.create_subprocess_exec(
            "ssh",
            "-i", str(KYBER_SSH_KEY),
            "-o", "BatchMode=yes",
            "-o", "StrictHostKeyChecking=no",
            "-o", "UserKnownHostsFile=/dev/null",
            "-o", "ConnectTimeout=5",
            f"debian@{self.host}",
            action,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
        )
        try:
            out, err = await asyncio.wait_for(proc.communicate(), timeout=25.0)
        except asyncio.TimeoutError:
            proc.kill()
            return False, "Timeout SSH Ryzen"
        txt = (out or b"").decode("utf-8", errors="replace").strip()
        if proc.returncode != 0:
            return False, (err or b"").decode("utf-8", errors="replace").strip() or txt
        return True, txt

    async def get_status(self) -> dict[str, Any]:
        api_ready = False
        launchers: list[Any] = []
        try:
            resp = await self._http.get(f"{self.api_url}/api/launchers")
            if resp.status_code in (200, 401):
                api_ready = True
                if resp.status_code == 200:
                    data = resp.json()
                    if isinstance(data, list):
                        launchers = data
                    elif isinstance(data, dict):
                        launchers = data.get("launchers", [])
        except Exception:
            pass

        ok, container_state = await self._ssh_ctl("status")
        running = api_ready or (ok and "running" in container_state.lower())
        return {
            "running": running,
            "api_ready": api_ready,
            "container_state": container_state if ok else ("running" if api_ready else "unknown"),
            "stream_url": self.stream_url,
            "launchers": launchers,
        }

    async def start(self) -> dict[str, Any]:
        ok, msg = await self._ssh_ctl("start")
        if not ok:
            raise RuntimeError(msg)
        # Wait up to 20s for Kyber API to respond
        for _ in range(10):
            st = await self.get_status()
            if st["api_ready"]:
                return st
            await asyncio.sleep(2.0)
        return await self.get_status()

    async def stop(self) -> dict[str, Any]:
        self.send_window_command("CLOSE_EXTRA")
        ok, msg = await self._ssh_ctl("stop")
        if not ok:
            raise RuntimeError(msg)
        return {"running": False, "api_ready": False, "container_state": msg}

    def send_window_command(self, cmd: str) -> bool:
        try:
            WINDOW_CMD_PATH.parent.mkdir(parents=True, exist_ok=True)
            WINDOW_CMD_PATH.write_text(cmd + "\n", encoding="utf-8")
            return True
        except Exception:
            return False
