"""Seerr (Movies & TV requests) client."""

from __future__ import annotations

from typing import Any

import httpx


class SeerrClient:
    """Async Seerr API wrapper supporting trending discovery, search, and 1-tap requests."""

    def __init__(self, base_url: str = "https://seerr.timoz.fr", api_key: str = "") -> None:
        self.base_url = (base_url or "https://seerr.timoz.fr").rstrip("/")
        self.api_key = api_key or ""
        self._cookie_jar: dict[str, str] = {}
        self._http = httpx.AsyncClient(
            timeout=httpx.Timeout(12.0, connect=4.0),
            follow_redirects=True,
        )

    async def close(self) -> None:
        await self._http.aclose()

    def _headers(self) -> dict[str, str]:
        h = {"Accept": "application/json"}
        if self.api_key:
            h["X-Api-Key"] = self.api_key
        return h

    async def ensure_jellyfin_session(self, username: str, password: str) -> bool:
        """Sign in with existing Jellyfin credentials if no API key is configured."""
        if self.api_key or not username or not password:
            return bool(self.api_key)
        try:
            st = await self._http.get(f"{self.base_url}/api/v1/status")
            if st.status_code != 200:
                return False
            resp = await self._http.post(
                f"{self.base_url}/api/v1/auth/jellyfin",
                json={"username": username, "password": password},
                headers={"Accept": "application/json"},
            )
            return resp.status_code == 200
        except Exception:
            return False

    async def get_status(self) -> dict[str, Any]:
        try:
            resp = await self._http.get(f"{self.base_url}/api/v1/status", headers=self._headers())
            if resp.status_code != 200:
                return {"online": False, "initialized": False, "url": self.base_url}
            data = resp.json()
            pub = await self._http.get(f"{self.base_url}/api/v1/settings/public", headers=self._headers())
            initialized = False
            if pub.status_code == 200:
                initialized = bool(pub.json().get("initialized"))
            return {
                "online": True,
                "initialized": initialized,
                "version": data.get("version", ""),
                "url": self.base_url,
            }
        except Exception as exc:
            return {"online": False, "initialized": False, "url": self.base_url, "error": str(exc)}

    def _format_result(self, item: dict[str, Any]) -> dict[str, Any]:
        mtype = item.get("mediaType") or ("movie" if item.get("title") else "tv")
        poster = item.get("posterPath")
        backdrop = item.get("backdropPath")
        mi = item.get("mediaInfo") or {}
        return {
            "id": item.get("id"),
            "media_type": mtype,
            "title": item.get("title") or item.get("name") or "",
            "overview": item.get("overview") or "",
            "year": (item.get("releaseDate") or item.get("firstAirDate") or "")[:4],
            "rating": round(float(item.get("voteAverage") or 0), 1) if item.get("voteAverage") else None,
            "poster_url": f"https://image.tmdb.org/t/p/w500{poster}" if poster else "",
            "backdrop_url": f"https://image.tmdb.org/t/p/w1280{backdrop}" if backdrop else "",
            "status": mi.get("status", 1),  # 1=unknown, 2=pending, 3=processing, 4=partial, 5=available
        }

    async def get_trending(self, jellyfin_user: str = "", jellyfin_pw: str = "") -> dict[str, Any]:
        st = await self.get_status()
        if not st["online"]:
            return {"online": False, "initialized": False, "items": [], "url": self.base_url}
        if not st["initialized"]:
            return {"online": True, "initialized": False, "items": [], "url": self.base_url}
        try:
            resp = await self._http.get(f"{self.base_url}/api/v1/discover/trending", headers=self._headers())
            if resp.status_code in (401, 403):
                await self.ensure_jellyfin_session(jellyfin_user, jellyfin_pw)
                resp = await self._http.get(f"{self.base_url}/api/v1/discover/trending", headers=self._headers())
            if resp.status_code != 200:
                return {"online": True, "initialized": True, "items": [], "auth_required": True, "url": self.base_url}
            results = [self._format_result(i) for i in (resp.json().get("results") or []) if i.get("mediaType") in ("movie", "tv")]
            return {"online": True, "initialized": True, "items": results[:28], "url": self.base_url}
        except Exception as exc:
            return {"online": True, "initialized": st["initialized"], "items": [], "error": str(exc), "url": self.base_url}

    async def search(self, query: str, jellyfin_user: str = "", jellyfin_pw: str = "") -> dict[str, Any]:
        if not query.strip():
            return await self.get_trending(jellyfin_user, jellyfin_pw)
        try:
            resp = await self._http.get(
                f"{self.base_url}/api/v1/search",
                params={"query": query.strip()},
                headers=self._headers(),
            )
            if resp.status_code in (401, 403):
                await self.ensure_jellyfin_session(jellyfin_user, jellyfin_pw)
                resp = await self._http.get(
                    f"{self.base_url}/api/v1/search",
                    params={"query": query.strip()},
                    headers=self._headers(),
                )
            if resp.status_code != 200:
                return {"online": True, "initialized": True, "items": [], "auth_required": True, "url": self.base_url}
            results = [self._format_result(i) for i in (resp.json().get("results") or []) if i.get("mediaType") in ("movie", "tv")]
            return {"online": True, "initialized": True, "items": results[:28], "url": self.base_url}
        except Exception as exc:
            return {"online": False, "initialized": False, "items": [], "error": str(exc), "url": self.base_url}

    async def request_media(self, media_type: str, tmdb_id: int, jellyfin_user: str = "", jellyfin_pw: str = "") -> dict[str, Any]:
        payload: dict[str, Any] = {"mediaType": media_type, "mediaId": int(tmdb_id)}
        if media_type == "tv":
            payload["seasons"] = "all"
        resp = await self._http.post(f"{self.base_url}/api/v1/request", json=payload, headers=self._headers())
        if resp.status_code in (401, 403):
            await self.ensure_jellyfin_session(jellyfin_user, jellyfin_pw)
            resp = await self._http.post(f"{self.base_url}/api/v1/request", json=payload, headers=self._headers())
        resp.raise_for_status()
        return resp.json()
