"""Uzun süreli hafıza (SQLite): kullanıcı hakkında bilgiler ve konuşma geçmişi."""

from __future__ import annotations

import sqlite3
import threading
import time
from pathlib import Path


def _norm(text: str) -> str:
    return (text or "").replace("İ", "i").replace("I", "ı").lower()


class Memory:
    def __init__(self, path: Path):
        self.path = path
        self._lock = threading.Lock()
        self._db = sqlite3.connect(str(path), check_same_thread=False)
        self._db.executescript("""
            CREATE TABLE IF NOT EXISTS facts (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                text TEXT NOT NULL,
                created REAL NOT NULL
            );
            CREATE TABLE IF NOT EXISTS messages (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                session TEXT NOT NULL,
                role TEXT NOT NULL,
                content TEXT NOT NULL,
                created REAL NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_messages_session ON messages(session, id);
            CREATE INDEX IF NOT EXISTS idx_messages_created ON messages(session, created);
        """)
        self._db.commit()

    # ------------------------------------------------------------------ facts
    def add_fact(self, text: str) -> int:
        text = text.strip()
        with self._lock:
            row = self._db.execute("SELECT id FROM facts WHERE text = ?", (text,)).fetchone()
            if row:
                return row[0]
            cur = self._db.execute("INSERT INTO facts(text, created) VALUES (?, ?)",
                                   (text, time.time()))
            self._db.commit()
            return cur.lastrowid

    def facts(self, limit: int = 60) -> list[tuple[int, str]]:
        with self._lock:
            return self._db.execute(
                "SELECT id, text FROM facts ORDER BY id DESC LIMIT ?", (limit,)).fetchall()

    def search_facts(self, query: str, limit: int = 20) -> list[tuple[int, str]]:
        words = [w for w in query.lower().split() if len(w) > 2] or [query.lower()]
        with self._lock:
            rows = self._db.execute("SELECT id, text FROM facts").fetchall()
        scored = []
        for fid, text in rows:
            low = text.lower()
            score = sum(1 for w in words if w in low)
            if score:
                scored.append((score, fid, text))
        scored.sort(reverse=True)
        return [(fid, text) for _, fid, text in scored[:limit]]

    def delete_fact(self, fid: int) -> bool:
        with self._lock:
            cur = self._db.execute("DELETE FROM facts WHERE id = ?", (fid,))
            self._db.commit()
            return cur.rowcount > 0

    # --------------------------------------------------------------- messages
    def add_message(self, session: str, role: str, content: str,
                    created: float | None = None) -> int | None:
        if not content:
            return None
        with self._lock:
            cur = self._db.execute(
                "INSERT INTO messages(session, role, content, created) VALUES (?, ?, ?, ?)",
                (session, role, content, created if created else time.time()))
            self._db.commit()
            return cur.lastrowid

    def add_message_once(self, session: str, role: str, content: str,
                         created: float | None = None, window: float = 120.0) -> int | None:
        """Başka cihazdan gelen kayıt: aynı söz ±window saniye içinde zaten varsa tekrar yazmaz."""
        when = created if created else time.time()
        with self._lock:
            row = self._db.execute(
                "SELECT id FROM messages WHERE session = ? AND role = ? AND content = ? "
                "AND ABS(created - ?) < ? LIMIT 1", (session, role, content, when, window)).fetchone()
        return None if row else self.add_message(session, role, content, when)

    def search_messages(self, query: str, limit: int = 12, scan: int = 6000
                        ) -> list[tuple[float, str, str]]:
        """Eski konuşmalarda kelime araması (Türkçe büyük/küçük harf duyarsız).
        Dönen: (zaman, rol, metin) — en çok kelime eşleşen, eşitse en yeni önce."""
        words = [w for w in _norm(query).split() if len(w) > 2] or [_norm(query).strip()]
        words = [w for w in words if w]
        if not words:
            return []
        with self._lock:
            rows = self._db.execute(
                "SELECT id, role, content, created FROM messages ORDER BY id DESC LIMIT ?",
                (scan,)).fetchall()
        scored = []
        for mid, role, content, created in rows:
            low = _norm(content)
            score = sum(1 for w in words if w in low)
            if score:
                scored.append((score, mid, created, role, content))
        scored.sort(key=lambda x: (-x[0], -x[1]))
        return [(c, r, t) for _, _, c, r, t in scored[:limit]]

    def history(self, session: str, limit: int = 16) -> list[tuple[str, str]]:
        with self._lock:
            rows = self._db.execute(
                "SELECT role, content FROM messages WHERE session = ? ORDER BY created DESC, id DESC LIMIT ?",
                (session, limit)).fetchall()
        return list(reversed(rows))

    def history_rows(self, session: str, limit: int = 100) -> list[dict]:
        """Arayüz için: [{"role", "text", "t" (ms)}], eskiden yeniye."""
        with self._lock:
            rows = self._db.execute(
                "SELECT role, content, created FROM messages WHERE session = ? ORDER BY created DESC, id DESC LIMIT ?",
                (session, limit)).fetchall()
        return [{"role": r, "text": c, "t": int((t or 0) * 1000)} for r, c, t in reversed(rows)]

    def clear_history(self, session: str):
        with self._lock:
            self._db.execute("DELETE FROM messages WHERE session = ?", (session,))
            self._db.commit()

    def sessions(self) -> list[str]:
        with self._lock:
            return [r[0] for r in self._db.execute(
                "SELECT session FROM messages GROUP BY session ORDER BY MAX(id) DESC")]
