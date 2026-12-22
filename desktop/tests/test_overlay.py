"""Ekran katmanı (çizim mantığı), çalışma düzeni yerleşimi."""
import time

from jarvis.agent.events import EventBus
from jarvis.config import Config
from jarvis.overlay import Overlay, Scene, attach_bus, render, wrap
from jarvis.tools.computer.workspace import layout_rect, norm_position, site_url


class FakeCanvas:
    def __init__(self):
        self.calls = []

    def __getattr__(self, name):
        def rec(*a, **kw):
            self.calls.append((name, a, kw))
        return rec


def texts(c):
    return [kw.get("text") for n, a, kw in c.calls if n == "create_text"]


def test_scene_expiry_and_single_caption():
    s = Scene()
    from jarvis.overlay import Item
    s.add(Item("point", 1, 2, expires=time.time() - 1))
    s.add(Item("caption", text="a"))
    s.add(Item("caption", text="b"))
    live = s.live()
    assert [i.kind for i in live] == ["caption"] and live[0].text == "b"


def test_render_all_kinds_with_virtual_screen_offset():
    o = Overlay(enabled=True)
    o.available = False  # pencere açma, yalnızca öğeler
    o.point(-1900, 500, "Buraya tıklayın")
    o.box(100, 100, 300, 200, "Arama kutusu")
    o.arrow(10, 10, 50, 50, "şurası")
    o.text(400, 400, "Bilgi")
    o.caption("Merhaba efendim, Google sonuçlarında üç makale var.")
    o.status("listening")
    c = FakeCanvas()
    render(c, o.scene.live(), (-1920, 0, 3840, 1080))
    t = texts(c)
    assert "Buraya tıklayın" in t and "Arama kutusu" in t and "Bilgi" in t
    assert "JARVIS ›" in t and "DİNLİYORUM" in t
    ovals = [a for n, a, kw in c.calls if n == "create_oval"]
    assert any(abs((a[0] + a[2]) / 2 - 20) < 1 for a in ovals)  # -1900 → yerel x=20
    assert any(kw.get("arrow") == "last" for n, a, kw in c.calls if n == "create_line")


def test_disabled_overlay_draws_nothing_and_wrap():
    o = Overlay(enabled=False)
    assert o.point(1, 1, "x") == 0 and o.items() == []
    assert wrap("bir iki üç dört beş", 8) == ["bir iki", "üç dört", "beş"]


async def test_bus_feeds_captions_and_status():
    bus = EventBus()
    cfg = Config()
    o = Overlay(enabled=True)
    o.available = False
    attach_bus(bus, o, cfg)
    await bus.emit("assistant_message", text="Yazılı sohbet cevabı", session="ui", final=True)
    assert not any(i["kind"] == "caption" for i in o.items())   # yazılı sohbet: altyazı yok
    await bus.emit("user_message", text="hey", source="voice", session="default")
    await bus.emit("assistant_message", text="Sesli cevap", session="default", final=True)
    assert any(i["kind"] == "caption" and i["text"] == "Sesli cevap" for i in o.items())
    await bus.emit("live_transcript", role="assistant", text="ve devamı")
    cap = next(i for i in o.items() if i["kind"] == "caption")
    assert cap["text"] == "Sesli cevap ve devamı"
    await bus.emit("status", state="thinking")
    assert any(i["kind"] == "status" and i["text"] == "thinking" for i in o.items())
    await bus.emit("status", state="idle")
    assert not any(i["kind"] == "status" for i in o.items())
    cfg.overlay.captions = "always"
    await bus.emit("assistant_message", text="Her zaman", session="ui", final=True)
    assert any(i["text"] == "Her zaman" for i in o.items())


def test_workspace_layout_and_sites():
    area = (0, 0, 1920, 1040)
    assert layout_rect("left", area) == (0, 0, 960, 1040)
    assert layout_rect("right", area) == (960, 0, 960, 1040)
    assert layout_rect("bottom-right", (1920, 0, 3840, 1040)) == (2880, 520, 960, 520)
    assert norm_position("sağ") == "right" and norm_position("arkada") == "back"
    assert norm_position("bilinmeyen") == "full"
    assert site_url("Instagram") == "https://www.instagram.com"
    assert site_url("gmail") == "https://mail.google.com"
    assert site_url("ornek.com") == "https://ornek.com"
    assert site_url("hava durumu") == "https://www.google.com/search?q=hava+durumu"
