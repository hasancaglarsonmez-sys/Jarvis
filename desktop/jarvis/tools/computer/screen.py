"""Ekran görüntüsü (mss), ölçekleme ve set-of-mark (numaralı kutu) çizimi."""

from __future__ import annotations

import io
import sys
from dataclasses import dataclass
from typing import Iterable, Optional

from PIL import Image, ImageDraw, ImageFont

from ...llm.types import ImagePart


@dataclass
class Shot:
    image: Image.Image          # ölçeklenmiş görüntü
    scale: float                # görüntü pikseli = ekran pikseli * scale
    left: int                   # monitörün sanal ekrandaki sol üst köşesi
    top: int
    width: int                  # gerçek ekran boyutu
    height: int

    def to_screen(self, x: float, y: float) -> tuple[int, int]:
        return int(self.left + x / self.scale), int(self.top + y / self.scale)

    def to_image(self, x: float, y: float) -> tuple[int, int]:
        return int((x - self.left) * self.scale), int((y - self.top) * self.scale)


_last: Optional[Shot] = None


def last_shot() -> Optional[Shot]:
    return _last


def monitors() -> list[dict]:
    import mss
    with getattr(mss, "MSS", mss.mss)() as sct:
        return [dict(m) for m in sct.monitors]


def capture(monitor: int = 1, max_width: int = 1366, region: tuple | None = None) -> Shot:
    """Ekran görüntüsü al. region=(left, top, width, height) ekran koordinatlarında."""
    global _last
    import mss
    with getattr(mss, "MSS", mss.mss)() as sct:
        mons = sct.monitors
        mon = mons[monitor] if 0 <= monitor < len(mons) else mons[1 if len(mons) > 1 else 0]
        if region:
            l, t, w, h = (int(v) for v in region)
            mon = {"left": l, "top": t, "width": w, "height": h}
        raw = sct.grab(mon)
        img = Image.frombytes("RGB", raw.size, raw.bgra, "raw", "BGRX")
    scale = 1.0
    if img.width > max_width:
        scale = max_width / img.width
        img = img.resize((max_width, int(img.height * scale)), Image.LANCZOS)
    shot = Shot(image=img, scale=scale, left=mon["left"], top=mon["top"],
                width=mon["width"], height=mon["height"])
    if not region:
        _last = shot
    return shot


def encode(img: Image.Image, quality: int = 70, fmt: str = "JPEG") -> ImagePart:
    buf = io.BytesIO()
    if fmt.upper() == "PNG":
        img.save(buf, format="PNG", optimize=True)
        return ImagePart(buf.getvalue(), "image/png")
    img.convert("RGB").save(buf, format="JPEG", quality=quality, optimize=True)
    return ImagePart(buf.getvalue(), "image/jpeg")


def _font(size: int = 13):
    candidates = ["arialbd.ttf", "arial.ttf", "segoeui.ttf", "DejaVuSans-Bold.ttf"]
    for name in candidates:
        try:
            return ImageFont.truetype(name, size)
        except OSError:
            continue
    try:
        return ImageFont.load_default(size=size)
    except TypeError:  # eski Pillow
        return ImageFont.load_default()


_COLORS = ["#ff3b30", "#ff9500", "#34c759", "#007aff", "#af52de", "#ff2d55", "#00c7be",
           "#5856d6", "#a2845e", "#ffcc00"]


def draw_marks(shot: Shot, elements: Iterable, max_marks: int = 160) -> Image.Image:
    """Elemanları (id, rect=(l,t,r,b) ekran koordinatı) numaralı kutularla işaretler."""
    img = shot.image.copy()
    draw = ImageDraw.Draw(img, "RGBA")
    font = _font(12)
    for i, el in enumerate(elements):
        if i >= max_marks:
            break
        l, t, r, b = el.rect
        x1, y1 = shot.to_image(l, t)
        x2, y2 = shot.to_image(r, b)
        if x2 - x1 < 3 or y2 - y1 < 3:
            continue
        color = _COLORS[el.id % len(_COLORS)]
        draw.rectangle([x1, y1, x2, y2], outline=color, width=2)
        label = str(el.id)
        try:
            tw, th = draw.textbbox((0, 0), label, font=font)[2:]
        except Exception:
            tw, th = 7 * len(label), 12
        lx, ly = x1, max(0, y1 - th - 2)
        draw.rectangle([lx, ly, lx + tw + 4, ly + th + 2], fill=color)
        draw.text((lx + 2, ly), label, fill="white", font=font)
    return img


def draw_grid(shot: Shot, step: int = 100) -> Image.Image:
    """Koordinat ızgarası: görsel tabanlı tıklamalarda modele referans sağlar."""
    img = shot.image.copy()
    draw = ImageDraw.Draw(img, "RGBA")
    font = _font(10)
    for x in range(0, img.width, step):
        draw.line([(x, 0), (x, img.height)], fill=(0, 200, 255, 70), width=1)
        draw.text((x + 2, 2), str(x), fill=(0, 150, 255, 220), font=font)
    for y in range(0, img.height, step):
        draw.line([(0, y), (img.width, y)], fill=(0, 200, 255, 70), width=1)
        draw.text((2, y + 2), str(y), fill=(0, 150, 255, 220), font=font)
    return img


def save_screenshot(directory: str | None = None) -> str:
    import datetime
    import os
    from pathlib import Path
    if directory:
        d = Path(directory)
    elif sys.platform == "win32":
        d = Path(os.environ.get("USERPROFILE", Path.home())) / "Pictures" / "Screenshots"
    else:
        d = Path.home() / "Pictures"
    d.mkdir(parents=True, exist_ok=True)
    shot = capture(max_width=100000)
    path = d / f"jarvis_{datetime.datetime.now():%Y%m%d_%H%M%S}.png"
    shot.image.save(path)
    return str(path)
