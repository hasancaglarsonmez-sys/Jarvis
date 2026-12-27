"""Windows penceresi: mikrofon/kamera izni yalnız Jarvis'in kendi sayfasına verilir (WebView2 yerine taklidiyle)."""

import sys
import types
from types import SimpleNamespace

from jarvis.app import allow_own_media


class Signal(list):
    def __iadd__(self, f):
        self.append(f)
        return self


def fake_dotnet(monkeypatch):
    kind = SimpleNamespace(Microphone=1, Camera=2, Geolocation=3)
    state = SimpleNamespace(Default=0, Allow=1, Deny=2)
    core = types.ModuleType("Microsoft.Web.WebView2.Core")
    core.CoreWebView2PermissionKind, core.CoreWebView2PermissionState = kind, state
    system = types.ModuleType("System")
    system.Action = lambda f: f
    for name in ("Microsoft", "Microsoft.Web", "Microsoft.Web.WebView2"):
        monkeypatch.setitem(sys.modules, name, types.ModuleType(name))
    monkeypatch.setitem(sys.modules, "Microsoft.Web.WebView2.Core", core)
    monkeypatch.setitem(sys.modules, "System", system)
    monkeypatch.setattr(sys, "platform", "win32")
    view = SimpleNamespace(PermissionRequested=Signal())
    form = SimpleNamespace(webview=SimpleNamespace(CoreWebView2=view), Invoke=lambda f: f())
    return SimpleNamespace(native=form), view, kind, state


def ask(view, uri, kind):
    a = SimpleNamespace(Uri=uri, PermissionKind=kind, State=0)
    for f in view.PermissionRequested:
        f(None, a)
    return a.State


def test_only_own_page_gets_the_microphone(monkeypatch):
    w, view, kind, state = fake_dotnet(monkeypatch)
    assert allow_own_media(w, "http://127.0.0.1:8765") is True
    assert ask(view, "http://127.0.0.1:8765/", kind.Microphone) == state.Allow
    assert ask(view, "http://127.0.0.1:8765/", kind.Camera) == state.Allow
    assert ask(view, "http://127.0.0.1:8765/", kind.Geolocation) == state.Default
    assert ask(view, "https://example.com/", kind.Microphone) == state.Default
    assert ask(view, "http://127.0.0.1:87650/", kind.Microphone) == state.Default
    assert allow_own_media(w, "http://127.0.0.1:8765") is False and len(view.PermissionRequested) == 1


def test_missing_parts_do_not_break_the_window(monkeypatch):
    w, *_ = fake_dotnet(monkeypatch)
    w.native = None
    assert allow_own_media(w, "http://127.0.0.1:8765") is False
    monkeypatch.setattr(sys, "platform", "linux")
    assert allow_own_media(w, "http://127.0.0.1:8765") is False
