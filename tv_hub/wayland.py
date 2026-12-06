"""Wayland, Chromium VA-API, audio, and display helpers for TV Hub."""

from __future__ import annotations

import logging
import os
from pathlib import Path
import shutil
import signal
import subprocess
from typing import Sequence

from .config import HubConfig, ModeConfig

LOGGER = logging.getLogger("tv_hub.wayland")


def build_chromium_command(config: HubConfig, url: str) -> list[str]:
    """Build a Wayland + Intel VA-API Chromium kiosk command."""
    profile_dir = str(Path(config.chromium_profile_dir).expanduser())
    return [
        config.chromium_bin,
        "--kiosk",
        "--ozone-platform=wayland",
        "--enable-features=VaapiVideoDecoder,VaapiVideoEncoder,VaapiIgnoreDriverChecks",
        "--ignore-gpu-blocklist",
        "--no-first-run",
        "--no-default-browser-check",
        "--disable-infobars",
        "--disable-session-crashed-bubble",
        "--autoplay-policy=no-user-gesture-required",
        f"--user-data-dir={profile_dir}",
        url,
    ]


def build_mode_command(config: HubConfig, mode: ModeConfig) -> list[str]:
    """Resolve the OS command for a configured mode."""
    if mode.kind == "chromium":
        if not mode.url:
            raise ValueError(f"Mode '{mode.name}' requires a 'url'")
        return build_chromium_command(config, mode.url)
    if mode.kind == "command":
        if not mode.command:
            raise ValueError(f"Mode '{mode.name}' requires a 'command'")
        return list(mode.command)
    raise ValueError(f"Unsupported mode type: {mode.kind}")


class ProcessController:
    """Manages the active foreground TV application and Wayland peripherals."""

    def __init__(self, config: HubConfig, dry_run: bool = False) -> None:
        self.config = config
        self.dry_run = dry_run
        self._proc: subprocess.Popen[bytes] | None = None
        self.active_mode: str = "idle"
        self.active_url: str | None = None
        self.display_power: str = "on"

    def _run_helper(self, cmd: Sequence[str]) -> tuple[int, str]:
        if self.dry_run:
            LOGGER.info("[dry-run] %s", " ".join(cmd))
            return 0, ""
        if not shutil.which(cmd[0]):
            return 127, f"Command not found: {cmd[0]}"
        result = subprocess.run(
            list(cmd),
            capture_output=True,
            text=True,
            timeout=5,
            check=False,
        )
        return result.returncode, (result.stdout or result.stderr).strip()

    def stop_current(self) -> None:
        """Terminate the currently running foreground process group cleanly."""
        if self._proc is None:
            return
        if self._proc.poll() is None:
            try:
                pgid = os.getpgid(self._proc.pid)
                os.killpg(pgid, signal.SIGTERM)
                self._proc.wait(timeout=4)
            except subprocess.TimeoutExpired:
                pgid = os.getpgid(self._proc.pid)
                os.killpg(pgid, signal.SIGKILL)
                self._proc.wait(timeout=2)
            except ProcessLookupError:
                pass
        self._proc = None

    def launch(self, cmd: Sequence[str], mode_name: str, url: str | None = None) -> None:
        """Stop any running foreground app and launch a new command."""
        self.stop_current()
        if self.display_power == "off":
            self.set_display_power(True)

        if self.dry_run:
            LOGGER.info("[dry-run] launch(%s): %s", mode_name, " ".join(cmd))
        else:
            self._proc = subprocess.Popen(
                list(cmd),
                start_new_session=True,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
        self.active_mode = mode_name
        self.active_url = url

    def activate_mode(self, mode_name: str) -> None:
        """Switch to a named mode from config, or 'idle' to clear the screen."""
        if mode_name == "idle":
            self.stop_current()
            self.active_mode = "idle"
            self.active_url = None
            return
        mode = self.config.modes.get(mode_name)
        if mode is None:
            raise KeyError(f"Unknown mode: {mode_name}")
        cmd = build_mode_command(self.config, mode)
        self.launch(cmd, mode_name=mode.name, url=mode.url)

    def open_url(self, url: str) -> None:
        """Open an arbitrary HTTP/HTTPS URL in Chromium kiosk mode."""
        cmd = build_chromium_command(self.config, url)
        self.launch(cmd, mode_name="custom", url=url)

    def set_display_power(self, on: bool) -> tuple[bool, str]:
        """Turn the HDMI output on or off using wlopm."""
        flag = "--on" if on else "--off"
        code, msg = self._run_helper(["wlopm", flag, self.config.display_output])
        if code == 0:
            self.display_power = "on" if on else "off"
            if not on:
                self.stop_current()
                self.active_mode = "idle"
                self.active_url = None
            return True, msg or f"Display {self.display_power}"
        return False, msg

    def set_volume(self, action: str) -> tuple[bool, str]:
        """Adjust PipeWire/PulseAudio volume: up, down, mute."""
        if shutil.which("wpctl") or self.dry_run:
            mapping = {
                "up": ["wpctl", "set-volume", "@DEFAULT_AUDIO_SINK@", "5%+"],
                "down": ["wpctl", "set-volume", "@DEFAULT_AUDIO_SINK@", "5%-"],
                "mute": ["wpctl", "set-mute", "@DEFAULT_AUDIO_SINK@", "toggle"],
            }
            if action not in mapping:
                return False, f"Unknown volume action: {action}"
            code, msg = self._run_helper(mapping[action])
            return code == 0, msg

        mapping_pa = {
            "up": ["pactl", "set-sink-volume", "@DEFAULT_SINK@", "+5%"],
            "down": ["pactl", "set-sink-volume", "@DEFAULT_SINK@", "-5%"],
            "mute": ["pactl", "set-sink-mute", "@DEFAULT_SINK@", "toggle"],
        }
        if action not in mapping_pa:
            return False, f"Unknown volume action: {action}"
        code, msg = self._run_helper(mapping_pa[action])
        return code == 0, msg

    def media_control(self, action: str) -> tuple[bool, str]:
        """Send MPRIS media key via playerctl."""
        allowed = {"play-pause", "next", "previous", "stop"}
        if action not in allowed:
            return False, f"Unsupported media action: {action}"
        code, msg = self._run_helper(["playerctl", action])
        return code == 0, msg

    def status(self) -> dict[str, object]:
        """Return current controller status."""
        running = self._proc is not None and self._proc.poll() is None
        return {
            "active_mode": self.active_mode,
            "active_url": self.active_url,
            "display_power": self.display_power,
            "display_output": self.config.display_output,
            "process_running": running,
            "dry_run": self.dry_run,
        }
