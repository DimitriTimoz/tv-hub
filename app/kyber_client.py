"""Remote game streaming on-demand container controller & Wayland window bridge."""

from __future__ import annotations

import asyncio
import glob
import os
import pwd
from pathlib import Path
from typing import Any

import httpx

from .config import BASE_DIR, env_path

_RUNTIME_DIR = Path(os.environ.get("XDG_RUNTIME_DIR") or f"/run/user/{os.getuid()}")
WINDOW_CMD_PATH = env_path("WINDOW_CMD", _RUNTIME_DIR / "tv-hub-window.cmd")
KYBER_SSH_KEY = env_path("KYBER_KEY", BASE_DIR / "kyber_key")

class KyberClient:
    """Controls an optional remote game server and opens a fullscreen Wayland window."""

    def __init__(
        self,
        ssh_host: str = "",
        stream_url: str = "",
        api_url: str = "",
        *,
        ssh_user: str = "debian",
        ssh_key_path: str | Path | None = None,
        start_cmd: str = "start",
        stop_cmd: str = "stop",
        status_cmd: str = "status",
    ) -> None:
        self.ssh_host = ssh_host
        self.ssh_user = ssh_user
        self.ssh_key_path = Path(ssh_key_path).expanduser() if ssh_key_path else KYBER_SSH_KEY
        self.has_container_control = bool(ssh_host)
        self.stream_url = stream_url
        self.api_url = api_url.rstrip("/")
        self._commands = {"start": start_cmd, "stop": stop_cmd, "status": status_cmd}
        self._http = httpx.AsyncClient(verify=False, timeout=httpx.Timeout(4.0, connect=2.0))

    async def close(self) -> None:
        await self._http.aclose()

    def _ssh_env(self) -> dict[str, str] | None:
        uid = os.getuid()
        try:
            pwd.getpwuid(uid)
            return None
        except KeyError:
            pass
        wrapper = next(
            (p for p in glob.glob("/usr/lib/**/libnss_wrapper.so*", recursive=True) if os.path.isfile(p)),
            "",
        )
        if not wrapper:
            return None
        gid = os.getgid()
        passwd_path = Path(f"/tmp/tv-hub-passwd-{uid}")
        group_path = Path(f"/tmp/tv-hub-group-{gid}")
        passwd_path.write_text(f"tvhub:x:{uid}:{gid}:TV Hub:/tmp:/bin/sh\n", encoding="utf-8")
        group_path.write_text(f"tvhub:x:{gid}:\n", encoding="utf-8")
        env = os.environ.copy()
        existing_preload = env.get("LD_PRELOAD", "").strip()
        env["LD_PRELOAD"] = f"{wrapper}:{existing_preload}" if existing_preload else wrapper
        env["NSS_WRAPPER_PASSWD"] = str(passwd_path)
        env["NSS_WRAPPER_GROUP"] = str(group_path)
        return env

    async def _ssh_ctl(self, action: str) -> tuple[bool, str]:
        if not self.ssh_key_path.is_file():
            return False, "SSH key file is missing"
        destination = f"{self.ssh_user}@{self.ssh_host}" if self.ssh_user else self.ssh_host
        proc = await asyncio.create_subprocess_exec(
            "ssh",
            "-i", str(self.ssh_key_path),
            "-o", "BatchMode=yes",
            "-o", "StrictHostKeyChecking=no",
            "-o", "UserKnownHostsFile=/dev/null",
            "-o", "ConnectTimeout=5",
            "--", destination,
            self._commands[action],
            env=self._ssh_env(),
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
        )
        try:
            out, err = await asyncio.wait_for(proc.communicate(), timeout=25.0)
        except asyncio.TimeoutError:
            proc.kill()
            await proc.wait()
            return False, "Game server SSH command timed out"
        txt = (out or b"").decode("utf-8", errors="replace").strip()
        if proc.returncode != 0:
            return False, (err or b"").decode("utf-8", errors="replace").strip() or txt
        return True, txt

    async def get_status(self) -> dict[str, Any]:
        api_ready = bool(self.stream_url) if not self.api_url and not self.has_container_control else False
        launchers: list[Any] = []
        if self.api_url:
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
            except (httpx.HTTPError, ValueError):
                pass

        ok, container_state = await self._ssh_ctl("status") if self.has_container_control else (False, "")
        running = api_ready or (ok and "running" in container_state.lower())
        return {
            "running": running,
            "api_ready": api_ready,
            "has_container_control": self.has_container_control,
            "container_state": container_state if ok else ("running" if api_ready else "unknown"),
            "stream_url": self.stream_url,
            "launchers": launchers,
        }

    async def start(self) -> dict[str, Any]:
        if not self.has_container_control:
            if self.stream_url:
                self.send_window_command(f"OPEN_KYBER {self.stream_url}")
            return await self.get_status()

        ok, msg = await self._ssh_ctl("start")
        if not ok:
            raise RuntimeError(msg)
        if not self.api_url:
            return await self.get_status()
        # Wait for the game server API to respond.
        for _ in range(10):
            st = await self.get_status()
            if st["api_ready"]:
                return st
            await asyncio.sleep(2.0)
        return await self.get_status()

    async def stop(self) -> dict[str, Any]:
        self.send_window_command("CLOSE_EXTRA")
        if not self.has_container_control:
            return await self.get_status()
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
