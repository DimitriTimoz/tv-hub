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

    def __init__(self, ollama_url: str, jellyfin: JellyfinClient) -> None:
        self.ollama_url = ollama_url.rstrip("/")
        self.jellyfin = jellyfin
        self._http = httpx.AsyncClient(timeout=httpx.Timeout(22.0, connect=5.0))

    async def close(self) -> None:
        await self._http.aclose()

    async def recommend(self, mood: str = "") -> dict[str, Any]:
        candidates = await self.jellyfin.get_unwatched_sample(limit=36)
        if not candidates:
            lib = await self.jellyfin.get_library(limit=24)
            candidates = lib.get("items", [])
        if not candidates:
            return {"mood": mood, "picks": [], "source": "empty"}

        by_id = {c["id"]: c for c in candidates}
        compact_list = [
            {
                "id": c["id"],
                "title": c["name"],
                "type": c["type"],
                "year": c["year"],
                "genres": c["genres"][:3],
                "rating": c["rating"],
                "minutes": c["runtime_minutes"],
                "overview": (c["overview"] or "")[:160],
            }
            for c in candidates[:28]
        ]

        now_txt = datetime.now().strftime("%A %H:%M")
        mood_txt = mood.strip() or "soirée détente devant la TV"
        prompt = (
            f"Contexte: {now_txt}. Envie de Dimitri: {mood_txt}.\n"
            "Choisis EXACTEMENT 3 titres différents parmi cette liste JSON Jellyfin.\n"
            "Réponds UNIQUEMENT en JSON valide au format:\n"
            '{"picks":[{"id":"...","badge":"2-3 mots","reason":"1 phrase chaleureuse en français"}]}\n\n'
            f"Catalogue:\n{json.dumps(compact_list, ensure_ascii=False)}"
        )

        picks: list[dict[str, Any]] = []
        source = "fallback"
        try:
            resp = await self._http.post(
                f"{self.ollama_url}/api/chat",
                json={
                    "model": "qwen3.5:2b",
                    "stream": False,
                    "think": False,
                    "options": {"num_ctx": 4096, "temperature": 0.6},
                    "messages": [
                        {"role": "system", "content": "Tu es un programmateur cinéma expert style Apple TV. Réponds uniquement en JSON pur."},
                        {"role": "user", "content": prompt},
                    ],
                },
            )
            resp.raise_for_status()
            content = (resp.json().get("message") or {}).get("content") or ""
            match = re.search(r"\{.*\}", content, re.DOTALL)
            if match:
                parsed = json.loads(match.group(0))
                for p in parsed.get("picks") or []:
                    cid = p.get("id")
                    if cid in by_id and not any(x["item"]["id"] == cid for x in picks):
                        picks.append({
                            "item": by_id[cid],
                            "badge": str(p.get("badge") or "Sélection IA")[:28],
                            "reason": str(p.get("reason") or "Un excellent choix pour ce moment.")[:200],
                        })
                if picks:
                    source = "ollama"
        except Exception:
            pass

        if len(picks) < 3:
            ranked = sorted(candidates, key=lambda x: (x.get("rating") or 0.0), reverse=True)
            for item in ranked:
                if any(x["item"]["id"] == item["id"] for x in picks):
                    continue
                picks.append({
                    "item": item,
                    "badge": "Pépite" if (item.get("rating") or 0) >= 7.5 else "À découvrir",
                    "reason": f"{'Série' if item['type']=='Series' else 'Film'} {', '.join(item['genres'][:2]) or 'recommandé'} dans ta bibliothèque.",
                })
                if len(picks) >= 3:
                    break

        return {"mood": mood_txt, "picks": picks[:3], "source": source}
