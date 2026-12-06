"""Unit tests for Timoz TV FastAPI backend, safety guardrails, IPTV, and SponsorBlock."""

from __future__ import annotations

import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import AsyncMock, call, patch
from urllib.parse import parse_qs, urlsplit

import httpx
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

from app.config import contains_blocked_entity, save_state  # noqa: E402
from app.iptv_client import CURATED_CHANNELS, rewrite_playlist, validate_iptv_request  # noqa: E402
from app.server import app  # noqa: E402
from app.youtube_client import sign_youtube_url, validate_youtube_media_request  # noqa: E402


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
        self.assertEqual(len(channels), 20)
        self.assertEqual(next(c["short"] for c in channels if c["id"] == "france2"), "F2")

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
            self.assertEqual(len(channels), 20)
            self.assertEqual(channels[0], {"id": "tf1", "online": True, "latency_ms": 15})
            self.assertEqual(self.client.get("/api/iptv/health").json(), response.json())
            self.assertEqual(probe.await_count, 20)
            self.client.get("/api/iptv/health", params={"force": "true"})
            self.assertEqual(probe.await_count, 40)

    def test_iptv_channel_uses_mirror_and_rewrites_playlist_after_redirect(self) -> None:
        france24 = next(channel for channel in CURATED_CHANNELS if channel["id"] == "france24")
        primary, mirror = france24["urls"]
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

        async_client = httpx.AsyncClient(transport=httpx.MockTransport(upstream), follow_redirects=True)
        with patch.object(app.state.iptv, "_http", async_client):
            response = self.client.get("/api/iptv/channel/france24.m3u8")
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
        videos = [{"id": "dQw4w9WgXcQ", "title": "Exemple"}]
        with patch("app.server.get_youtube_feed", new=AsyncMock(return_value=videos)) as feed:
            response = self.client.get("/api/youtube/feed", params={"category": "tech", "limit": 4})
            feed.assert_awaited_once_with("tech", 4)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["category"], "tech")
        self.assertEqual(response.json()["items"], videos)
        self.assertEqual(len(response.json()["categories"]), 7)
        self.assertEqual(self.client.get("/api/youtube/feed?category=inconnue").status_code, 400)

    def test_youtube_resolution_with_dash_and_history(self) -> None:
        save_state({"youtube_history": []})
        video_url = "https://video.googlevideo.com/videoplayback?itag=137"
        audio_url = "https://audio.googlevideo.com/videoplayback?itag=140"
        metadata = {
            "title": "Exemple", "duration": 120, "channel": "Chaîne",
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
        trending = [{"id": "dQw4w9WgXcQ", "title": "Exemple"}]
        with patch.object(app.state.jellyfin, "get_library", new=AsyncMock(return_value={"items": resume})) as library, patch(
            "app.server.get_youtube_feed", new=AsyncMock(return_value=trending)
        ):
            response = self.client.get("/api/remote/catalog")
            library.assert_awaited_once_with(filter_mode="resume", limit=16)
        self.assertEqual(response.status_code, 200)
        catalog = response.json()
        self.assertEqual(catalog["resume"], resume)
        self.assertEqual(catalog["youtube_trending"], trending)
        self.assertEqual(len(catalog["channels"]), 20)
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
        self.assertEqual(data["screensaver_mode"], "Horloge Ambiante")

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


if __name__ == "__main__":
    unittest.main()
