"""Çalışılan sistemin arkası: Windows'ta win.py. Testler B'nin yerine sahte arka koyar."""

from __future__ import annotations

import sys

if sys.platform == "win32":
    from . import win as B
else:
    B = None  # type: ignore[assignment]
