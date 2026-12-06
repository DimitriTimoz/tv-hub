"""Unit tests for Timoz TV FastAPI backend, safety guardrails, IPTV, and SponsorBlock."""

from __future__ import annotations

import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import AsyncMock, patch

from fastapi.testclient import TestClient

# Point backend config paths to an isolated temp directory for tests
_TMP = tempfile.mkdtemp(prefix="timoz-tv-test-")
os.environ["TIMOZ_TV_BASE_DIR"] = _TMP
os.environ["TIMOZ_TV_SECRETS_PATH"] = str(Path(_TMP) / "secrets.json")
os.environ["TIMOZ_TV_STATE_PATH"] = str(Path(_TMP) / "state.json")
os.environ["TIMOZ_TV_CACHE_DIR"] = str(Path(_TMP) / "cache")
os.environ["TIMOZ_TV_AIRPLAY_STATUS"] = str(Path(_TMP) / "airplay.json")
os.environ["TIMOZ_TV_WINDOW_CMD"] = str(Path(_TMP) / "window.cmd")
os.environ["TIMOZ_TV_WEB_DIR"] = str(Path(__file__).resolve().parent.parent / "web")

from app.config import contains_blocked_entity  # noqa: E402
from app.server import app  # noqa: E402


class TimozTvTests(unittest.TestCase):
    def setUp(self) -> None:
        self._p1 = patch("app.server.select_best_hdmi_sink_on_boot", new=AsyncMock(return_value={}))
        self._p2 = patch("app.server.get_audio_status", new=AsyncMock(return_value={
            "default_sink": "hdmi",
            "volume": 60,
            "muted": False,
            "active_label": "TV Toshiba (HDMI)",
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
        self.assertIn("Timoz", tv.text)

        rem = self.client.get("/remote")
        self.assertEqual(rem.status_code, 200)
        self.assertIn("Télécommande", rem.text)

    def test_switch_lit_is_strictly_blocked(self) -> None:
        self.assertEqual(contains_blocked_entity({"entity_id": "switch.lit"}), "switch.lit")
        self.assertEqual(contains_blocked_entity({"entity_id": ["light.lampe", "switch.lit"]}), "switch.lit")
        self.assertIsNone(contains_blocked_entity({"entity_id": "light.lampe"}))

        resp = self.client.post(
            "/api/ha/service",
            json={"domain": "switch", "service": "turn_off", "service_data": {"entity_id": "switch.lit"}},
        )
        self.assertEqual(resp.status_code, 403)

    def test_iptv_channels_and_signed_proxy_validation(self) -> None:
        res = self.client.get("/api/iptv/channels")
        self.assertEqual(res.status_code, 200)
        channels = res.json()["channels"]
        self.assertGreaterEqual(len(channels), 15)
        self.assertTrue(any(c["id"] == "france2" for c in channels))

        bad_proxy = self.client.get("/api/iptv/proxy?url=https://example.com/a.m3u8&sig=invalid")
        self.assertEqual(bad_proxy.status_code, 403)

    def test_tv_settings_persistence(self) -> None:
        r = self.client.post("/api/tv/settings", json={"ambilight_hue": True, "screensaver_mode": "Horloge Ambiante"})
        self.assertEqual(r.status_code, 200)
        data = r.json()
        self.assertTrue(data["ambilight_hue"])
        self.assertEqual(data["screensaver_mode"], "Horloge Ambiante")


if __name__ == "__main__":
    unittest.main()
