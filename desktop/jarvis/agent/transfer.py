"""Veri aktarımı: PC ile telefon (ya da yeni bir kurulum) arasında sohbet, hafıza, kişilik/ev
bilgileri ve isteğe bağlı API anahtarları. Telefon arayüzündeki js/transfer.js ile aynı biçim:

{"kind": "jarvis-backup", "version": 1, "from": "pc"|"phone", "created": ms,
 "history": [{"role", "text", "t" (ms)}], "facts": [{"text"}],
 "profile": {"address", "wit", "persona_note", "home": {...}}, "keys": [{"name", "api_key", "base_url"}]}
"""

from __future__ import annotations

import time
from typing import Any

from .persona import HOME_KEYS, HOME_LIMIT

KIND = "jarvis-backup"
VERSION = 1
MAX_HISTORY = 5000
WITS = ("az", "orta", "çok")


def export_bundle(core, include_keys: bool = False, history_limit: int = MAX_HISTORY) -> dict:
    agent = core.cfg.agent
    out: dict[str, Any] = {
        "kind": KIND, "version": VERSION, "from": "pc", "created": int(time.time() * 1000),
        "history": core.memory.history_rows("default", history_limit),
        "facts": [{"id": i, "text": t} for i, t in reversed(core.memory.facts(1000))],
        "profile": {"address": agent.address, "wit": agent.wit, "persona_note": agent.persona_note,
                    "home": agent.home.model_dump()},
    }
    if include_keys:
        out["keys"] = [{"name": p.name, "api_key": p.api_key, "base_url": p.base_url}
                       for p in core.cfg.llm.providers if p.api_key]
    return out


def _profile_empty(agent) -> bool:
    return (agent.address in ("", "efendim") and agent.wit == "orta" and not agent.persona_note.strip()
            and not any(str(v or "").strip() for v in agent.home.model_dump().values()))


def import_bundle(core, data: dict, *, replace_profile: bool = False) -> dict:
    """Paketi PC'ye katar: aynı mesaj/bilgi iki kez yazılmaz; ev bilgileri PC'de boşsa (ya da
    replace_profile) alınır; API anahtarı yalnızca PC'de o sağlayıcının anahtarı boşsa yazılır."""
    if not isinstance(data, dict) or data.get("kind") != KIND:
        raise ValueError("Bu bir Jarvis yedek dosyası değil")
    res: dict[str, Any] = {"history": 0, "facts": 0, "profile": False, "keys": []}
    now = time.time()
    for it in (data.get("history") or [])[:MAX_HISTORY]:
        if not isinstance(it, dict) or it.get("role") not in ("user", "assistant"):
            continue
        text = str(it.get("text") or "").strip()[:3000]
        if not text:
            continue
        t = (it.get("t") or 0) / 1000
        t = t if 1_000_000_000 < t < now + 300 else None
        if core.memory.add_message_once("default", it["role"], text, t):
            res["history"] += 1
    known = {t for _, t in core.memory.facts(5000)}
    for f in (data.get("facts") or [])[:2000]:
        text = str((f or {}).get("text") if isinstance(f, dict) else f or "").strip()[:500]
        if text and text not in known:
            core.memory.add_fact(text)
            known.add(text)
            res["facts"] += 1
    prof = data.get("profile")
    agent = core.cfg.agent
    changed = False
    if isinstance(prof, dict) and (replace_profile or _profile_empty(agent)):
        if str(prof.get("address") or "").strip():
            agent.address = str(prof["address"]).strip()[:60]
        if prof.get("wit") in WITS:
            agent.wit = prof["wit"]
        agent.persona_note = str(prof.get("persona_note") or agent.persona_note)[:600]
        home = prof.get("home") if isinstance(prof.get("home"), dict) else {}
        for k in HOME_KEYS:
            if str(home.get(k) or "").strip():
                setattr(agent.home, k, str(home[k])[:HOME_LIMIT])
        res["profile"] = changed = True
    for k in (data.get("keys") or [])[:20]:
        if not isinstance(k, dict) or not str(k.get("api_key") or "").strip():
            continue
        p = next((p for p in core.cfg.llm.providers if p.name == k.get("name")), None)
        if p is not None and not p.api_key:
            p.api_key = str(k["api_key"]).strip()
            if p.type == "openai" and not p.base_url and str(k.get("base_url") or "").startswith("https://"):
                p.base_url = str(k["base_url"])
            res["keys"].append(p.name)
            changed = True
    if changed:
        core.cfg.save()
    return res
