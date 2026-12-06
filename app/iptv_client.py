"""Live TV (IPTV) catalog and CORS-free HLS stream proxy."""

from __future__ import annotations

import asyncio
import hashlib
import hmac
import ipaddress
import re
import socket
import time
from collections.abc import AsyncIterator, Callable
from contextlib import AsyncExitStack
from secrets import token_hex
from typing import Any
from urllib.parse import quote, urljoin, urlparse

import httpx

FRENCH_CHANNELS: list[dict[str, Any]] = [
    {"id": "tf1", "name": "TF1", "short": "TF1", "category": "Généraliste", "quality": "1080p", "accent": "#2563eb", "urls": ["https://r.eu.cdn-redge.media/livehls/oeu/mt/live/tf1/live.livx/playlist.m3u8"]},
    {"id": "france2", "name": "France 2", "short": "F2", "category": "Généraliste", "quality": "1080p", "accent": "#e11d48", "urls": ["https://r.eu.cdn-redge.media/livehls/oeu/mt/live/france_2/live.livx/playlist.m3u8"]},
    {"id": "france3", "name": "France 3", "short": "F3", "category": "Généraliste", "quality": "1080p", "accent": "#0284c7", "urls": ["https://r.eu.cdn-redge.media/livehls/oeu/mt/live/france_3/live.livx/playlist.m3u8"]},
    {"id": "france4", "name": "France 4", "short": "F4", "category": "Culture & Jeunesse", "quality": "1080p", "accent": "#9333ea", "urls": ["https://r.eu.cdn-redge.media/livehls/oeu/mt/live/france_4/live.livx/playlist.m3u8"]},
    {"id": "france5", "name": "France 5", "short": "F5", "category": "Découverte", "quality": "1080p", "accent": "#16a34a", "urls": ["https://r.eu.cdn-redge.media/livehls/oeu/mt/live/france_5/live.livx/playlist.m3u8"]},
    {"id": "m6", "name": "M6", "short": "M6", "category": "Généraliste", "quality": "1080p", "accent": "#ef4444", "urls": ["https://n-5-2.eu.cdn-redge.media/livehls/oeu/mt/live/m6_fr/live.livx/playlist.m3u8"]},
    {"id": "arte", "name": "Arte", "short": "ARTE", "category": "Culture", "quality": "1080p", "accent": "#f97316", "urls": ["https://r.eu.cdn-redge.media/livehls/oeu/mt/live/arte_fr/live.livx/playlist.m3u8"]},
    {"id": "w9", "name": "W9", "short": "W9", "category": "Divertissement", "quality": "1080p", "accent": "#db2777", "urls": ["https://r.eu.cdn-redge.media/livehls/oeu/mt/live/w9_fr/live.livx/playlist.m3u8"]},
    {"id": "tmc", "name": "TMC", "short": "TMC", "category": "Divertissement", "quality": "1080p", "accent": "#7c3aed", "urls": ["https://r.eu.cdn-redge.media/livehls/oeu/mt/live/tmc_fr/live.livx/playlist.m3u8"]},
    {"id": "tf1series", "name": "TF1 Séries Films", "short": "TF1S", "category": "Cinéma & Séries", "quality": "1080p", "accent": "#4f46e5", "urls": ["https://r.eu.cdn-redge.media/livehls/oeu/mt/live/tf1_series_films/live.livx/playlist.m3u8"]},
    {"id": "franceinfo", "name": "Franceinfo", "short": "FINFO", "category": "Info", "quality": "720p", "accent": "#eab308", "urls": ["https://r.eu.cdn-redge.media/livehls/oeu/mt/live/france_info/live.livx/playlist.m3u8"]},
    {"id": "france24", "name": "France 24", "short": "F24", "category": "Info", "quality": "1080p", "accent": "#0284c7", "urls": ["https://live.france24.com/hls/live/2037179-b/F24_FR_HI_HLS/master_5000.m3u8", "https://live.france24.com/hls/live/2037179/F24_FR_HI_HLS/master_5000.m3u8"]},
    {"id": "euronews", "name": "Euronews FR", "short": "EURO", "category": "Info", "quality": "720p", "accent": "#0ea5e9", "urls": ["https://cdn-euronews.akamaized.net/live/eds/euronews-fr/25026/index.m3u8"]},
    {"id": "bfmtv", "name": "BFM TV", "short": "BFM", "category": "Info", "quality": "1080p", "accent": "#1d4ed8", "urls": ["https://live-cdn-stream-euw1.bfmtv.bct.nextradiotv.com/master.m3u8"]},
    {"id": "lequipe", "name": "L'Équipe", "short": "LEQ", "category": "Sport", "quality": "1080p", "accent": "#dc2626", "urls": ["https://r.eu.cdn-redge.media/livehls/oeu/mt/live/l_equipe/live.livx/playlist.m3u8"]},
    {"id": "rmcdecouverte", "name": "RMC Découverte", "short": "RMCD", "category": "Documentaires", "quality": "1080p", "accent": "#0d9488", "urls": ["https://d16zzycxcd0m0r.cloudfront.net/v1/master/3722c60a815c199d9c0ef36c5b73da68a62b09d1/cc-hixvx5kymecr9/RMC_Decouverte_FR.m3u8"]},
    {"id": "rmcstory", "name": "RMC Story", "short": "RMCS", "category": "Découverte", "quality": "1080p", "accent": "#7c3aed", "urls": ["https://d15aro46bnpfm8.cloudfront.net/v1/master/3722c60a815c199d9c0ef36c5b73da68a62b09d1/cc-fqkqiax1078up/RMC_Story_FR.m3u8"]},
    {"id": "lcp", "name": "LCP", "short": "LCP", "category": "Débats", "quality": "720p", "accent": "#4f46e5", "urls": ["https://n-5-2.eu.cdn-redge.media/livehls/oeu/mt/live/lcp/live.livx/playlist.m3u8"]},
    {"id": "m6music", "name": "M6 Music", "short": "M6M", "category": "Musique", "quality": "1080p", "accent": "#ec4899", "urls": ["https://r.eu.cdn-redge.media/livehls/oeu/mt/live/m6_music_hits/live.livx/playlist.m3u8"]},
    {"id": "tv5monde", "name": "TV5Monde", "short": "TV5", "category": "Francophonie", "quality": "720p", "accent": "#2563eb", "urls": ["https://n-5-2.eu.cdn-redge.media/livehls/oeu/mt/live/tv5_monde_fbs/live.livx/playlist.m3u8"]},
]


INTERNATIONAL_CHANNELS: list[dict[str, Any]] = [
    {"id": "france24", "name": "France 24 English", "short": "F24", "category": "News", "quality": "1080p", "accent": "#0284c7", "urls": [
        "https://live.france24.com/hls/live/2037218/F24_EN_HI_HLS/master_5000.m3u8",
    ]},
    {"id": "dw", "name": "DW News", "short": "DW", "category": "News", "quality": "HD", "accent": "#155e75", "urls": [
        "https://dwamdstream102.akamaized.net/hls/live/2015525/dwstream102/master.m3u8",
        "https://dwamdstream102.akamaized.net/hls/live/2015525/dwstream102/index.m3u8",
    ]},
    {"id": "aljazeera", "name": "Al Jazeera English", "short": "AJE", "category": "News", "quality": "1080p", "accent": "#b45309", "urls": [
        "https://live-hls-apps-aje-fa.getaj.net/AJE/index.m3u8",
        "https://live-hls-apps-aje-v3-fa.getaj.net/AJE/index.m3u8",
    ]},
    {"id": "nhkworld", "name": "NHK World-Japan", "short": "NHK", "category": "News", "quality": "HD", "accent": "#be123c", "urls": [
        "https://masterpl.hls.nhkworld.jp/hls/w/live/smarttv.m3u8",
        "https://media-osa.hls.nhkworld.jp/hls/w/live/master.m3u8",
    ]},
    {"id": "euronews", "name": "Euronews English", "short": "EUR", "category": "News", "quality": "720p", "accent": "#4338ca", "urls": [
        "https://cdn-euronews.akamaized.net/live/eds/euronews-en/25002/index.m3u8",
    ]},
]
CURATED_CHANNELS = INTERNATIONAL_CHANNELS


class IPTVClient:
    """Provides curated live channels and an HMAC-signed HLS proxy to prevent CORS & SSRF."""

    def __init__(
        self,
        signing_secret: str,
        preset: str = "international",
        custom_channels: list[dict[str, Any]] | None = None,
        m3u_url: str = "",
        blocked_suffixes: list[str] | None = None,
    ) -> None:
        self._secret = (signing_secret or token_hex(32)).encode("utf-8")
        self._health_lock = asyncio.Lock()
        self._health_cache: dict[str, Any] | None = None
        self._health_expires = 0.0
        self._playlist_lock = asyncio.Lock()
        self._playlist_loaded = False
        self._playlist_retry_at = 0.0
        self._blocked_suffixes = tuple(
            suffix.strip().lower().strip(".") for suffix in (blocked_suffixes or ()) if suffix.strip(". ")
        )
        self._m3u_url = m3u_url
        if m3u_url and not self._is_safe_url(m3u_url):
            raise ValueError("Invalid IPTV playlist origin")
        curated = FRENCH_CHANNELS if preset == "fr" else INTERNATIONAL_CHANNELS
        self._custom_channels = custom_channels
        self._by_id = self._channel_index(custom_channels if custom_channels is not None else curated)
        self._http = httpx.AsyncClient(
            timeout=httpx.Timeout(12.0, connect=5.0),
            follow_redirects=True,
            trust_env=False,
            headers={"User-Agent": "Mozilla/5.0"},
            event_hooks={"request": [self._validate_request]},
        )

    def _is_safe_url(self, url: str) -> bool:
        return is_safe_iptv_url(url, self._blocked_suffixes)

    async def _validate_request(self, request: httpx.Request) -> None:
        await validate_iptv_request(request, self._blocked_suffixes)
        host = request.url.host
        try:
            addresses = await asyncio.get_running_loop().getaddrinfo(host, request.url.port, type=socket.SOCK_STREAM)
        except OSError as exc:
            raise httpx.ConnectError("IPTV origin could not be resolved", request=request) from exc
        if not addresses or any(not _is_public_ip(ipaddress.ip_address(info[4][0])) for info in addresses):
            raise ValueError("Invalid IPTV origin")

    def _channel_index(self, channels: list[dict[str, Any]]) -> dict[str, dict[str, Any]]:
        indexed = {}
        for channel in channels:
            if not isinstance(channel, dict):
                continue
            name = channel.get("name") or ""
            channel_id = re.sub(r"[^a-z0-9_-]+", "-", str(channel.get("id") or name).lower()).strip("-")
            urls = channel.get("urls") or [channel.get("url") or channel.get("stream_url")]
            if isinstance(urls, str):
                urls = [urls]
            urls = [url for url in urls if isinstance(url, str) and self._is_safe_url(url)]
            if channel_id and name and urls:
                indexed[channel_id] = {
                    "id": channel_id, "name": name, "short": channel.get("short") or name[:6],
                    "category": channel.get("category") or channel.get("group") or "Live TV", "quality": channel.get("quality") or "Auto",
                    "accent": channel.get("accent") or "#2563eb", "urls": urls,
                }
        return indexed

    async def load_m3u_channels(self) -> None:
        if not self._m3u_url or self._playlist_loaded or time.monotonic() < self._playlist_retry_at:
            return
        async with self._playlist_lock:
            if self._playlist_loaded or time.monotonic() < self._playlist_retry_at:
                return
            try:
                async with self._http.stream("GET", self._m3u_url) as response:
                    response.raise_for_status()
                    body = await read_playlist(response.aiter_bytes(chunk_size=CHUNK_SIZE))
                    channels = self._channel_index(_parse_channel_playlist(body, str(response.url)))
                if not channels:
                    raise ValueError("No compatible channels in the IPTV playlist")
            except (httpx.HTTPError, TimeoutError, ValueError):
                self._playlist_retry_at = time.monotonic() + 60
                return
            self._by_id = {**channels, **self._channel_index(self._custom_channels or [])}
            self._health_cache = None
            self._playlist_loaded = True

    async def close(self) -> None:
        await self._http.aclose()

    def list_channels(self) -> list[dict[str, Any]]:
        return [
            {
                "id": c["id"],
                "name": c["name"],
                "short": c["short"],
                "category": c["category"],
                "quality": c["quality"],
                "accent": c["accent"],
                "stream_url": f"/api/iptv/channel/{c['id']}.m3u8",
            }
            for c in self._by_id.values()
        ]

    def get_channel(self, channel_id: str) -> dict[str, Any] | None:
        return self._by_id.get(channel_id)

    def _sign(self, url: str) -> str:
        return hmac.new(self._secret, url.encode("utf-8"), hashlib.sha256).hexdigest()[:24]

    def verify_signed(self, url: str, sig: str) -> bool:
        return (
            self._is_safe_url(url)
            and bool(re.fullmatch(r"[a-f0-9]{24}", sig))
            and hmac.compare_digest(self._sign(url), sig)
        )

    def make_proxy_url(self, target_url: str) -> str:
        if not self._is_safe_url(target_url):
            raise ValueError("Invalid IPTV origin")
        sig = self._sign(target_url)
        return f"/api/iptv/proxy?url={quote(target_url, safe='')}&sig={sig}"

    async def fetch_playlist_rewritten(self, target_url: str) -> tuple[bytes, str]:
        for attempt in range(2):
            try:
                async with self._http.stream("GET", target_url) as upstream:
                    upstream.raise_for_status()
                    body = await read_playlist(upstream.aiter_bytes(chunk_size=CHUNK_SIZE))
                    return rewrite_playlist(body, str(upstream.url), self.make_proxy_url), PLAYLIST_TYPE
            except httpx.HTTPStatusError as exc:
                if attempt or exc.response.status_code not in (408, 429, 500, 502, 503, 504):
                    raise
            except httpx.TransportError:
                if attempt:
                    raise
            await asyncio.sleep(0.15)
        raise RuntimeError("Playlist unavailable")

    async def get_channel_playlist(self, channel_id: str) -> tuple[bytes, str]:
        urls = self._by_id[channel_id]["urls"]
        for index, url in enumerate(urls):
            try:
                async with asyncio.timeout(4 if len(urls) > 1 else 12):
                    return await self.fetch_playlist_rewritten(url)
            except (httpx.HTTPError, TimeoutError, ValueError):
                if index == len(urls) - 1:
                    raise
        raise RuntimeError("No source for this channel")

    async def stream_proxy_response(
        self, target_url: str, range_header: str | None = None,
    ) -> tuple[str, dict[str, str], ProxyBody]:
        return await open_proxy_stream(self._http, target_url, self.make_proxy_url, range_header)

    async def _probe(self, channel: dict[str, Any]) -> dict[str, Any]:
        start = time.monotonic()
        online = False
        urls = channel["urls"]
        for url in urls:
            try:
                async with asyncio.timeout(4 / len(urls)):
                    async with self._http.stream("GET", url) as response:
                        response.raise_for_status()
                        first = await anext(response.aiter_bytes(chunk_size=256), b"")
                        online = has_playlist_magic(first)
            except (httpx.HTTPError, TimeoutError, ValueError):
                continue
            if online:
                break
        return {"id": channel["id"], "online": online, "latency_ms": round((time.monotonic() - start) * 1000)}

    async def check_health(self, force: bool = False) -> dict[str, Any]:
        async with self._health_lock:
            if force or self._health_cache is None or time.monotonic() >= self._health_expires:
                channels = await asyncio.gather(*(self._probe(channel) for channel in self._by_id.values()))
                self._health_cache = {"channels": channels}
                self._health_expires = time.monotonic() + 300
            return self._health_cache


CHUNK_SIZE = 64 * 1024
PLAYLIST_TYPE = "application/vnd.apple.mpegurl"
URI_ATTRIBUTE = re.compile(r'(\bURI=")([^"]+)(")')
_BLOCKED_HOST_SUFFIXES = (".local", ".internal", ".lan", ".home.arpa", ".localhost")
_CGNAT_NET = ipaddress.ip_network("100.64.0.0/10")


def is_safe_iptv_url(url: str, blocked_suffixes: tuple[str, ...] = ()) -> bool:
    """Validate an IPTV origin/segment URL to prevent SSRF via playlists or redirects."""
    if not url or any(ord(ch) <= 32 or ord(ch) == 127 for ch in url):
        return False
    try:
        parsed = urlparse(url)
        port = parsed.port
    except ValueError:
        return False
    if parsed.scheme not in ("http", "https") or parsed.username is not None or parsed.password is not None:
        return False
    if port not in (None, 80, 443):
        return False
    host = (parsed.hostname or "").rstrip(".").lower()
    if not host or "." not in host or any(host.endswith(suffix) for suffix in _BLOCKED_HOST_SUFFIXES):
        return False
    if any(host == suffix or host.endswith(f".{suffix}") for suffix in blocked_suffixes):
        return False
    try:
        ip = ipaddress.ip_address(host)
    except ValueError:
        return True
    return _is_public_ip(ip)


def _is_public_ip(ip: ipaddress.IPv4Address | ipaddress.IPv6Address) -> bool:
    if getattr(ip, "ipv4_mapped", None) is not None:
        ip = ip.ipv4_mapped
    return not (
        ip.is_private
        or ip.is_loopback
        or ip.is_link_local
        or ip.is_multicast
        or ip.is_reserved
        or ip.is_unspecified
        or (ip.version == 4 and ip in _CGNAT_NET)
    )


async def validate_iptv_request(request: httpx.Request, blocked_suffixes: tuple[str, ...] = ()) -> None:
    """Enforce SSRF guard on initial requests and every HTTP redirect."""
    if not is_safe_iptv_url(str(request.url), blocked_suffixes):
        raise ValueError("Invalid IPTV origin")


def is_playlist_url(url: str, content_type: str = "") -> bool:
    return urlparse(url).path.lower().endswith(".m3u8") or "mpegurl" in content_type.lower()


def has_playlist_magic(body: bytes) -> bool:
    return body.removeprefix(b"\xef\xbb\xbf").lstrip().startswith(b"#EXTM3U")


async def read_playlist(chunks: AsyncIterator[bytes], first: bytes = b"") -> bytes:
    body = bytearray(first)
    async for chunk in chunks:
        if len(body) + len(chunk) > 16 * 1024 * 1024:
            raise ValueError("Playlist is too large")
        body.extend(chunk)
    return bytes(body)


def _parse_channel_playlist(body: bytes, base_url: str) -> list[dict[str, Any]]:
    if not has_playlist_magic(body):
        raise ValueError("Invalid IPTV channel playlist")
    channels = []
    current = None
    for line in body.decode("utf-8-sig").splitlines():
        line = line.strip()
        if line.startswith("#EXTINF:"):
            metadata, separator, name = line.partition(",")
            if not separator or not name.strip():
                current = None
                continue
            attributes = dict(re.findall(r'([\w-]+)="([^"]*)"', metadata))
            current = {
                "id": attributes.get("tvg-id"), "name": name.strip(), "category": attributes.get("group-title"),
            }
        elif line and not line.startswith("#") and current is not None:
            current["urls"] = [urljoin(base_url, line)]
            channels.append(current)
            current = None
    return channels


def rewrite_playlist(body: bytes, final_url: str, proxy_url: Callable[[str], str]) -> bytes:
    if not has_playlist_magic(body):
        raise ValueError("Invalid HLS playlist")

    def rewrite_uri(uri: str) -> str:
        absolute = urljoin(final_url, uri)
        if urlparse(absolute).scheme not in ("http", "https"):
            return uri
        if not is_safe_iptv_url(absolute):
            raise ValueError("Invalid IPTV URI")
        return proxy_url(absolute)

    lines = []
    for line in body.decode("utf-8-sig").splitlines():
        stripped = line.strip()
        if stripped.startswith("#EXT"):
            line = URI_ATTRIBUTE.sub(lambda m: m[1] + rewrite_uri(m[2]) + m[3], line)
        elif stripped and not stripped.startswith("#"):
            line = rewrite_uri(stripped)
        lines.append(line)
    return ("\n".join(lines) + "\n").encode()


class ProxyBody(AsyncIterator[bytes]):
    """An HTTP response body whose connection can be closed before iteration starts."""

    def __init__(self, status_code: int, chunks: AsyncIterator[bytes], resources: AsyncExitStack):
        self.status_code = status_code
        self._chunks = chunks
        self._resources = resources

    async def __anext__(self) -> bytes:
        return await anext(self._chunks)

    async def aclose(self) -> None:
        await self._resources.aclose()


async def open_proxy_stream(
    http: httpx.AsyncClient,
    url: str,
    proxy_url: Callable[[str], str],
    range_header: str | None = None,
) -> tuple[str, dict[str, str], ProxyBody]:
    request_headers = {"Accept-Encoding": "identity"}
    if range_header:
        request_headers["Range"] = range_header
    async with AsyncExitStack() as resources:
        upstream = await resources.enter_async_context(http.stream("GET", url, headers=request_headers))
        if upstream.status_code != 416:
            upstream.raise_for_status()
        final_url = str(upstream.url)
        content_type = upstream.headers.get("content-type", "application/octet-stream")
        chunks = upstream.aiter_bytes(chunk_size=CHUNK_SIZE)
        first = await anext(chunks, b"")
        is_playlist = upstream.status_code == 200 and (
            is_playlist_url(url, content_type) or is_playlist_url(final_url) or has_playlist_magic(first)
        )
        if is_playlist:
            first = rewrite_playlist(await read_playlist(chunks, first), final_url, proxy_url)
            return PLAYLIST_TYPE, {"Cache-Control": "no-store"}, ProxyBody(200, _prepend(first), AsyncExitStack())

        headers = {
            name: upstream.headers[name]
            for name in ("content-range", "accept-ranges")
            if name in upstream.headers
        }
        if upstream.headers.get("content-encoding", "identity") == "identity" and "content-length" in upstream.headers:
            headers["content-length"] = upstream.headers["content-length"]
        headers["Cache-Control"] = "no-store"
        return content_type, headers, ProxyBody(upstream.status_code, _prepend(first, chunks), resources.pop_all())


async def _prepend(first: bytes, chunks: AsyncIterator[bytes] | None = None) -> AsyncIterator[bytes]:
    if first:
        yield first
    if chunks is not None:
        async for chunk in chunks:
            yield chunk
