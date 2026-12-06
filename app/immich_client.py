"""Asynchronous Immich API client for Photos & Ken Burns screensaver."""

from __future__ import annotations

import asyncio
from typing import Any

import httpx


def _format_asset(asset: dict[str, Any]) -> dict[str, Any]:
    aid = asset.get("id", "")
    exif = asset.get("exifInfo") or {}
    city = exif.get("city") or ""
    country = exif.get("country") or ""
    location = ", ".join(p for p in (city, country) if p)
    dt = exif.get("dateTimeOriginal") or asset.get("fileCreatedAt") or ""
    date_label = dt[:10] if len(dt) >= 10 else ""
    return {
        "id": aid,
        "type": asset.get("type", "IMAGE"),
        "date": date_label,
        "datetime": dt,
        "location": location,
        "description": exif.get("description") or "",
        "make": exif.get("make") or "",
        "model": exif.get("model") or "",
        "thumb_url": f"/api/immich/image/{aid}?size=thumbnail",
        "preview_url": f"/api/immich/image/{aid}?size=preview",
    }


class ImmichClient:
    """Async Immich client proxying albums, memories, and image previews."""

    def __init__(self, cfg: dict[str, Any]) -> None:
        self.base_url = (cfg.get("url") or "").rstrip("/")
        self.api_key = cfg.get("api_key") or ""
        self._http = httpx.AsyncClient(
            timeout=httpx.Timeout(15.0, connect=5.0),
            follow_redirects=True,
        )

    async def close(self) -> None:
        await self._http.aclose()

    def _headers(self) -> dict[str, str]:
        return {"x-api-key": self.api_key, "Accept": "application/json"}

    async def get_albums(self) -> list[dict[str, Any]]:
        if not self.base_url or not self.api_key:
            return []
        resp = await self._http.get(f"{self.base_url}/api/albums", headers=self._headers())
        resp.raise_for_status()
        albums = resp.json()
        out = []
        for a in albums:
            thumb_id = a.get("albumThumbnailAssetId") or ""
            out.append({
                "id": a.get("id"),
                "name": a.get("albumName") or "Album",
                "description": a.get("description") or "",
                "asset_count": a.get("assetCount", 0),
                "cover_url": f"/api/immich/image/{thumb_id}?size=thumbnail" if thumb_id else "",
                "updated_at": a.get("updatedAt", ""),
            })
        return out

    async def get_album_assets(self, album_id: str, limit: int = 80) -> dict[str, Any]:
        if not self.base_url or not self.api_key:
            return {"album": None, "assets": []}
        resp = await self._http.get(f"{self.base_url}/api/albums/{album_id}", headers=self._headers())
        resp.raise_for_status()
        data = resp.json()
        assets = [
            _format_asset(a)
            for a in (data.get("assets") or [])
            if a.get("type", "IMAGE") == "IMAGE"
        ][:limit]
        return {
            "album": {
                "id": data.get("id"),
                "name": data.get("albumName") or "Album",
                "asset_count": len(assets),
            },
            "assets": assets,
        }

    async def get_random_memories(self, size: int = 24) -> list[dict[str, Any]]:
        if not self.base_url or not self.api_key:
            return []
        resp = await self._http.post(
            f"{self.base_url}/api/search/random",
            headers={**self._headers(), "Content-Type": "application/json"},
            json={"size": size, "type": "IMAGE"},
        )
        resp.raise_for_status()
        items = resp.json()
        return [_format_asset(a) for a in items if a.get("id")]

    async def get_image(self, asset_id: str, size: str = "preview") -> tuple[bytes, str]:
        safe_size = "thumbnail" if size == "thumbnail" else "preview"
        resp = await self._http.get(
            f"{self.base_url}/api/assets/{asset_id}/thumbnail",
            params={"size": safe_size},
            headers={"x-api-key": self.api_key},
        )
        resp.raise_for_status()
        return resp.content, resp.headers.get("content-type", "image/jpeg")
