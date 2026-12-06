"""Unit tests for TV Hub config, controller, and HTTP endpoints."""

from __future__ import annotations

import json
from pathlib import Path
import threading
import unittest
from urllib.error import HTTPError
from urllib.request import Request, urlopen

from tv_hub.config import load_config
from tv_hub.server import TvHubServer, is_valid_http_url
from tv_hub.wayland import ProcessController, build_chromium_command


class TvHubTests(unittest.TestCase):
    def setUp(self) -> None:
        example = Path(__file__).resolve().parent.parent / "config" / "config.example.json"
        self.config = load_config(example)
        self.controller = ProcessController(self.config, dry_run=True)
        self.server = TvHubServer(self.config, self.controller, bind_address=("127.0.0.1", 0))
        self.port = self.server.server_address[1]
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()

    def tearDown(self) -> None:
        self.server.shutdown()
        self.server.server_close()

    def _request(
        self, method: str, path: str, body: dict[str, object] | None = None
    ) -> tuple[int, dict[str, object]]:
        data = json.dumps(body).encode("utf-8") if body is not None else None
        headers = {"Content-Type": "application/json"} if body is not None else {}
        req = Request(f"http://127.0.0.1:{self.port}{path}", data=data, headers=headers, method=method)
        try:
            with urlopen(req, timeout=3) as resp:
                return resp.status, json.loads(resp.read().decode("utf-8"))
        except HTTPError as err:
            return err.code, json.loads(err.read().decode("utf-8"))

    def test_config_and_chromium_flags(self) -> None:
        self.assertIn("kyber", self.config.modes)
        self.assertIn("jellyfin", self.config.modes)
        cmd = build_chromium_command(self.config, "https://ha.timoz.fr")
        self.assertIn("--kiosk", cmd)
        self.assertIn("--ozone-platform=wayland", cmd)
        self.assertEqual(cmd[-1], "https://ha.timoz.fr")

    def test_remote_html_served(self) -> None:
        with urlopen(f"http://127.0.0.1:{self.port}/", timeout=3) as resp:
            self.assertEqual(resp.status, 200)
            html = resp.read().decode("utf-8")
            self.assertIn("TV Hub", html)
            self.assertIn("Kyber Gaming", html)

    def test_switch_mode_and_health(self) -> None:
        code, payload = self._request("POST", "/mode/kyber")
        self.assertEqual(code, 200)
        self.assertEqual(payload["active_mode"], "kyber")

        code, health = self._request("GET", "/health")
        self.assertEqual(code, 200)
        self.assertEqual(health["active_mode"], "kyber")

    def test_unknown_mode_returns_404(self) -> None:
        code, _ = self._request("POST", "/mode/nonexistent")
        self.assertEqual(code, 404)

    def test_open_url_validation(self) -> None:
        self.assertTrue(is_valid_http_url("https://stream.timoz.fr"))
        self.assertFalse(is_valid_http_url("file:///etc/passwd"))

        code, _ = self._request("POST", "/url", {"url": "javascript:alert(1)"})
        self.assertEqual(code, 400)

        code, payload = self._request("POST", "/url", {"url": "https://ha.timoz.fr"})
        self.assertEqual(code, 200)
        self.assertEqual(payload["active_mode"], "custom")
        self.assertEqual(payload["active_url"], "https://ha.timoz.fr")

    def test_display_power_toggle(self) -> None:
        code, payload = self._request("POST", "/display/off")
        self.assertEqual(code, 200)
        self.assertEqual(payload["display_power"], "off")
        self.assertEqual(payload["active_mode"], "idle")

        code, payload = self._request("POST", "/display/on")
        self.assertEqual(code, 200)
        self.assertEqual(payload["display_power"], "on")


if __name__ == "__main__":
    unittest.main()
