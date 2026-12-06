"""AI movie & series recommender powered by local Ollama (Qwen3.5)."""

from __future__ import annotations

import json
import re
from datetime import datetime
from typing import Any

import httpx

from .jellyfin_client import JellyfinClient


class AIRecommender:
    """Recommends 3 real titles from the local Jellyfin catalog using Ollama."""

    def __init__(
        self, ollama_url: str = "", jellyfin: JellyfinClient | None = None, *,
        model: str = "qwen3.5:2b", language: str = "en", owner_name: str = "",
    ) -> None:
        self.ollama_url = ollama_url.rstrip("/")
        self.jellyfin = jellyfin
        self.model = model
        self.language = language
        self.owner_name = owner_name
        self._http = httpx.AsyncClient(timeout=httpx.Timeout(22.0, connect=5.0))

    async def close(self) -> None:
        await self._http.aclose()

    async def recommend(self, mood: str = "") -> dict[str, Any]:
        if self.jellyfin is None:
            return {"mood": mood, "picks": [], "source": "empty"}
        candidates = await self.jellyfin.get_unwatched_sample(limit=36)
        if not candidates:
            lib = await self.jellyfin.get_library(limit=24)
            candidates = lib.get("items", [])
        if not candidates:
            return {"mood": mood, "picks": [], "source": "empty"}

        french = self.language == "fr"
        mood = mood.strip() or ("soirée détente devant la TV" if french else "a relaxing evening watching TV")
        picks = await self._ollama_picks(candidates, mood) if self.ollama_url else []
        source = "ollama" if picks else "fallback"
        ranked = sorted(candidates, key=lambda item: item.get("rating") or 0, reverse=True)
        for item in ranked:
            if len(picks) >= 3:
                break
            if any(pick["item"]["id"] == item["id"] for pick in picks):
                continue
            top_rated = (item.get("rating") or 0) >= 7.5
            genres = ", ".join(item.get("genres", [])[:2])
            if french:
                badge = "Bien noté" if top_rated else "À découvrir"
                reason = f"À découvrir dans votre bibliothèque{f' ({genres})' if genres else ''}."
            else:
                badge = "Top Rated" if top_rated else "Worth Exploring"
                reason = f"A pick from your library{f' ({genres})' if genres else ''}."
            picks.append({"item": item, "badge": badge, "reason": reason})

        return {"mood": mood, "picks": picks[:3], "source": source}

    async def _ollama_picks(self, candidates: list[dict[str, Any]], mood: str) -> list[dict[str, Any]]:
        by_id = {item["id"]: item for item in candidates[:28]}
        catalog = [
            {
                "id": item["id"], "title": item.get("name"), "type": item.get("type"),
                "year": item.get("year"), "genres": item.get("genres", [])[:3], "rating": item.get("rating"),
                "minutes": item.get("runtime_minutes"), "overview": (item.get("overview") or "")[:160],
            }
            for item in by_id.values()
        ]
        now = datetime.now().isoformat(timespec="minutes")
        french = self.language == "fr"
        if french:
            system = "Vous programmez des films et des séries. Répondez en JSON uniquement."
            owner = f" de {self.owner_name}" if self.owner_name else ""
            prompt = (
                f"Contexte : {now}. Envie{owner} : {mood}. "
                "Choisissez trois titres différents du catalogue. Rédigez les badges et les raisons en français."
            )
            badge, reason = "Sélection IA", "Un choix pour cette soirée."
        else:
            system = "You curate films and TV series. Return JSON only."
            owner = f" for {self.owner_name}" if self.owner_name else ""
            prompt = (
                f"Context: {now}. Mood{owner}: {mood}. "
                "Choose three distinct titles from the catalog. Write badges and reasons in English."
            )
            badge, reason = "AI Pick", "A pick for this evening."
        prompt += '\n{"picks":[{"id":"...","badge":"...","reason":"..."}]}\n'
        prompt += json.dumps(catalog, ensure_ascii=False)

        try:
            resp = await self._http.post(f"{self.ollama_url}/api/chat", json={
                "model": self.model, "stream": False, "think": False,
                "options": {"num_ctx": 4096, "temperature": 0.6},
                "messages": [{"role": "system", "content": system}, {"role": "user", "content": prompt}],
            })
            resp.raise_for_status()
            content = (resp.json().get("message") or {}).get("content") or ""
            match = re.search(r"\{.*\}", content, re.DOTALL)
            if not match:
                return []
            picks = {}
            for pick in json.loads(match.group(0)).get("picks") or []:
                item_id = pick.get("id") if isinstance(pick, dict) else None
                if isinstance(item_id, str) and item_id in by_id and item_id not in picks:
                    picks[item_id] = {
                        "item": by_id[item_id], "badge": str(pick.get("badge") or badge)[:28],
                        "reason": str(pick.get("reason") or reason)[:200],
                    }
            return list(picks.values())[:3]
        except (httpx.HTTPError, AttributeError, TypeError, ValueError):
            return []
