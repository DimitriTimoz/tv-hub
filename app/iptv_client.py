"""Live French TV (IPTV) catalog and CORS-free HLS stream proxy."""

from __future__ import annotations

import hmac
import hashlib
import re
from typing import Any
from urllib.parse import quote, urljoin, urlparse

import httpx

CURATED_CHANNELS: list[dict[str, Any]] = [
    {"id": "tf1", "name": "TF1", "category": "Généraliste", "quality": "1080p", "accent": "#2563eb", "url": "https://r.eu.cdn-redge.media/livehls/oeu/mt/live/tf1/live.livx/playlist.m3u8"},
    {"id": "france2", "name": "France 2", "category": "Généraliste", "quality": "1080p", "accent": "#e11d48", "url": "https://r.eu.cdn-redge.media/livehls/oeu/mt/live/france_2/live.livx/playlist.m3u8"},
    {"id": "france3", "name": "France 3", "category": "Généraliste", "quality": "1080p", "accent": "#0284c7", "url": "https://r.eu.cdn-redge.media/livehls/oeu/mt/live/france_3/live.livx/playlist.m3u8"},
    {"id": "france4", "name": "France 4", "category": "Culture & Jeunesse", "quality": "1080p", "accent": "#9333ea", "url": "https://r.eu.cdn-redge.media/livehls/oeu/mt/live/france_4/live.livx/playlist.m3u8"},
    {"id": "france5", "name": "France 5", "category": "Découverte", "quality": "1080p", "accent": "#16a34a", "url": "https://r.eu.cdn-redge.media/livehls/oeu/mt/live/france_5/live.livx/playlist.m3u8"},
    {"id": "m6", "name": "M6", "category": "Généraliste", "quality": "1080p", "accent": "#ef4444", "url": "https://n-5-2.eu.cdn-redge.media/livehls/oeu/mt/live/m6_fr/live.livx/playlist.m3u8"},
    {"id": "arte", "name": "Arte", "category": "Culture", "quality": "1080p", "accent": "#f97316", "url": "https://r.eu.cdn-redge.media/livehls/oeu/mt/live/arte_fr/live.livx/playlist.m3u8"},
    {"id": "w9", "name": "W9", "category": "Divertissement", "quality": "1080p", "accent": "#db2777", "url": "https://r.eu.cdn-redge.media/livehls/oeu/mt/live/w9_fr/live.livx/playlist.m3u8"},
    {"id": "tmc", "name": "TMC", "category": "Divertissement", "quality": "1080p", "accent": "#7c3aed", "url": "https://r.eu.cdn-redge.media/livehls/oeu/mt/live/tmc_fr/live.livx/playlist.m3u8"},
    {"id": "tf1series", "name": "TF1 Séries Films", "category": "Cinéma & Séries", "quality": "1080p", "accent": "#4f46e5", "url": "https://r.eu.cdn-redge.media/livehls/oeu/mt/live/tf1_series_films/live.livx/playlist.m3u8"},
    {"id": "franceinfo", "name": "Franceinfo", "category": "Info", "quality": "720p", "accent": "#eab308", "url": "https://r.eu.cdn-redge.media/livehls/oeu/mt/live/france_info/live.livx/playlist.m3u8"},
    {"id": "france24", "name": "France 24", "category": "Info", "quality": "1080p", "accent": "#0284c7", "url": "https://live.france24.com/hls/live/2037179/F24_FR_HI_HLS/master_5000.m3u8"},
    {"id": "euronews", "name": "Euronews FR", "category": "Info", "quality": "720p", "accent": "#0ea5e9", "url": "https://cdn-euronews.akamaized.net/live/eds/euronews-fr/25026/index.m3u8"},
    {"id": "bfmtv", "name": "BFM TV", "category": "Info", "quality": "1080p", "accent": "#1d4ed8", "url": "https://live-cdn-stream-euw1.bfmtv.bct.nextradiotv.com/master.m3u8"},
    {"id": "lequipe", "name": "L'Équipe", "category": "Sport", "quality": "1080p", "accent": "#dc2626", "url": "https://r.eu.cdn-redge.media/livehls/oeu/mt/live/l_equipe/live.livx/playlist.m3u8"},
    {"id": "rmcdecouverte", "name": "RMC Découverte", "category": "Documentaires", "quality": "1080p", "accent": "#0d9488", "url": "https://d16zzycxcd0m0r.cloudfront.net/v1/master/3722c60a815c199d9c0ef36c5b73da68a62b09d1/cc-hixvx5kymecr9/RMC_Decouverte_FR.m3u8"},
    {"id": "rmcstory", "name": "RMC Story", "category": "Découverte", "quality": "1080p", "accent": "#7c3aed", "url": "https://d15aro46bnpfm8.cloudfront.net/v1/master/3722c60a815c199d9c0ef36c5b73da68a62b09d1/cc-fqkqiax1078up/RMC_Story_FR.m3u8"},
    {"id": "lcp", "name": "LCP", "category": "Débats", "quality": "720p", "accent": "#4f46e5", "url": "https://n-5-2.eu.cdn-redge.media/livehls/oeu/mt/live/lcp/live.livx/playlist.m3u8"},
    {"id": "m6music", "name": "M6 Music", "category": "Musique", "quality": "1080p", "accent": "#ec4899", "url": "https://r.eu.cdn-redge.media/livehls/oeu/mt/live/m6_music_hits/live.livx/playlist.m3u8"},
    {"id": "tv5monde", "name": "TV5Monde", "category": "Francophonie", "quality": "720p", "accent": "#2563eb", "url": "https://n-5-2.eu.cdn-redge.media/livehls/oeu/mt/live/tv5_monde_fbs/live.livx/playlist.m3u8"},
]


class IPTVClient:
    """Provides curated live channels and an HMAC-signed HLS proxy to prevent CORS & SSRF."""

    def __init__(self, signing_secret: str) -> None:
        self._secret = (signing_secret or "timoz-iptv-local").encode("utf-8")
        self._by_id = {c["id"]: c for c in CURATED_CHANNELS}
        self._http = httpx.AsyncClient(
            timeout=httpx.Timeout(12.0, connect=5.0),
            follow_redirects=True,
            headers={"User-Agent": "Mozilla/5.0"},
        )

    async def close(self) -> None:
        await self._http.aclose()

    def list_channels(self) -> list[dict[str, Any]]:
        return [
            {
                "id": c["id"],
                "name": c["name"],
                "category": c["category"],
                "quality": c["quality"],
                "accent": c["accent"],
                "stream_url": f"/api/iptv/channel/{c['id']}.m3u8",
            }
            for c in CURATED_CHANNELS
        ]

    def get_channel(self, channel_id: str) -> dict[str, Any] | None:
        return self._by_id.get(channel_id)

    def _sign(self, url: str) -> str:
        return hmac.new(self._secret, url.encode("utf-8"), hashlib.sha256).hexdigest()[:24]

    def verify_signed(self, url: str, sig: str) -> bool:
        parsed = urlparse(url)
        if parsed.scheme not in ("http", "https"):
            return False
        return hmac.compare_digest(self._sign(url), sig or "")

    def make_proxy_url(self, target_url: str) -> str:
        sig = self._sign(target_url)
        return f"/api/iptv/proxy?url={quote(target_url, safe='')}&sig={sig}"

    async def fetch_and_rewrite(self, target_url: str) -> tuple[bytes, str]:
        resp = await self._http.get(target_url)
        resp.raise_for_status()
        final_url = str(resp.url)
        ct = resp.headers.get("content-type", "application/octet-stream")
        body = resp.content

        if ".m3u8" in final_url.lower() or "mpegurl" in ct.lower() or body.lstrip().startswith(b"#EXTM3U"):
            text = body.decode("utf-8", errors="replace")
            rewritten_lines: list[str] = []
            for line in text.splitlines():
                stripped = line.strip()
                if not stripped:
                    rewritten_lines.append(line)
                elif stripped.startswith("#"):
                    # Rewrite URI="..." attributes inside #EXT-X-KEY / #EXT-X-MEDIA tags
                    def _rep_uri(m: re.Match[str]) -> str:
                        abs_u = urljoin(final_url, m.group(1))
                        return f'URI="{self.make_proxy_url(abs_u)}"'

                    rewritten_lines.append(re.sub(r'URI="([^"]+)"', _rep_uri, line))
                else:
                    abs_u = urljoin(final_url, stripped)
                    rewritten_lines.append(self.make_proxy_url(abs_u))
            return "\n".join(rewritten_lines).encode("utf-8"), "application/vnd.apple.mpegurl"

        return body, ct
