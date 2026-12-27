"""Jarvis'in kendini yönetmesi: ayarlarını değiştirmek ve Canlı Mod'un kamerasını, mikrofonunu kullanmak."""

from __future__ import annotations

from typing import Literal

from ..agent import options, screen
from .registry import ToolResult, tool

PAGE = "Jarvis penceresi açık değil; bu ayar o pencerenin ayarı."


def _asks(args: dict):
    """Onay gereken değişiklik (güvenliği azaltan): "her adımda sorma"."""
    if str(args.get("action")) != "set":
        return None
    try:
        key = options.find(args.get("key", ""))
        if key and options.TABLE[key].get("confirm_off") and options.parse(key, args.get("value")) is False:
            return options.TABLE[key]["confirm_off"]
    except options.OptionError:
        pass
    return None


async def _ask_page(media, kind: str, prefer: str, **data) -> ToolResult:
    """İşi ekran yapar (telefon ya da PC penceresi) ve sonucunu söyler."""
    if media is None or not media.ready(prefer):
        return ToolResult.error("Telefonun Jarvis ekranı şu an bağlı değil." if prefer == "remote" else PAGE)
    try:
        r = await media.request(kind, 20, prefer=prefer, **data)
    except RuntimeError as e:
        return ToolResult.error(str(e))
    r = r if isinstance(r, dict) else {}
    return ToolResult(text=str(r.get("text") or "Tamam.")[:2500], ok=r.get("ok") is not False)


@tool(f"""Jarvis'in KENDİ AYARLARI (kullanıcı "bana patron de", "daha az şaka yap", "beni duymuyorsun", "ChatGPT
Live'a geç", "altyazıları kapat", "adımlarda sorma", "arayüz sesini kıs" deyince hemen kullan). action: list = bütün
ayarlar ve şu anki değerleri; get = tek ayar; set = değiştir (key + value). Konuşma sesi ve hızı için voice_control,
panel/pencere düzeni için os_control kullanılır. where boş: isteğin geldiği cihaz; "phone" / "pc": öteki cihaz.
API anahtarı, şifre, uzaktan erişim ve güvenlik ayarları buradan değişmez. Ayarlar: {options.guide()}""",
      category="meta", thread="loop", confirm_if=_asks,
      params={"action": "yapılacak iş", "key": "ayar adı (listedeki)", "value": "yeni değer: açık/kapalı, sayı, metin "
              "ya da listedeki seçenek", "where": "hangi cihazın ayarı (boş: buradaki)"})
async def jarvis_settings(action: Literal["list", "get", "set"], key: str = "", value: str = "",
                          where: Literal["", "pc", "phone"] = "", ctx=None) -> ToolResult:
    cfg, agent = ctx.cfg, getattr(ctx, "agent", None)
    media = getattr(agent, "media", None)
    try:
        opt = options.find(key) if key else ""
    except options.OptionError as e:
        return ToolResult.error(str(e))
    if action != "list" and not opt:
        return ToolResult.error(f"“{key}” diye bir ayar yok. Ayarlar: " + ", ".join(
            f"{k} ({o['label']})" for k, o in options.TABLE.items()))
    o = options.TABLE.get(opt, {})
    phone = where == "phone" or (not where and screen.who(getattr(ctx, "source", "")) == screen.REMOTE)
    # yalnız bir tarafta olan ayar, nereden istenirse istensin orada değişir
    if o and phone and not (o.get("phone") or o.get("ui")):
        phone = False
    elif o and not phone and not (o.get("pc") or o.get("ui")):
        phone = True
    if phone or o.get("ui"):
        return await _ask_page(media, "jarvis_settings", "remote" if phone else "host", action=action, key=opt,
                               value=str(value if value is not None else ""))
    if action == "list":
        mine = options.listing({k: options.get(cfg, k) for k in options.KEYS if options.on_pc(k)})
        page = await _ask_page(media, "jarvis_settings", "host", action="list", key="", value="") \
            if media is not None and media.ready("host") else None
        return ToolResult(text=mine + ("\n" + page.text if page and page.ok else ""))
    if action == "get":
        return ToolResult(text=f"{o['label']}: {options.show(opt, options.get(cfg, opt))}")
    try:
        new = options.parse(opt, value)
        if options.get(cfg, opt) == new:
            return ToolResult(text=f"{o['label']} zaten {options.show(opt, new)}.")
        hook = getattr(agent, "options_changed", None)
        note = await hook(opt, new) if hook else options.put(cfg, opt, new)
    except options.OptionError as e:
        return ToolResult.error(str(e))
    return ToolResult(text=f"{o['label']} artık {options.show(opt, new)}." + (f" {note}" if note else ""))


@tool("""Açık Canlı Mod'un kendisini yönetir: camera_on = kamerayı aç (kullanıcıyı ya da çevreyi görürsün),
camera_off = kapat, camera_flip = ön/arka kamera değiştir, mute = mikrofonu bir süre kapat ("beş dakika beni dinleme";
minutes, en çok 60; süre dolunca kendiliğinden açılır), status = kamera/mikrofon/yapay zekâ durumu. Canlı Mod'u
kapatmak için end_live; Gemini ↔ ChatGPT geçişi için jarvis_settings (live_provider).""",
      category="live", thread="loop",
      params={"action": "yapılacak iş", "minutes": "mute için süre (dakika)"})
async def live_control(action: Literal["status", "camera_on", "camera_off", "camera_flip", "mute"],
                       minutes: float = 5, ctx=None) -> ToolResult:
    agent = getattr(ctx, "agent", None)
    live, media = getattr(agent, "live", None), getattr(agent, "media", None)
    if getattr(ctx, "source", "") == "ios":
        return await _ask_page(media, "live_control", "remote", action=action, minutes=minutes)
    if live is None or not live.active:
        return ToolResult.error("Canlı Mod şu an kapalı.")
    if action == "mute":
        m = max(0.5, min(60.0, float(minutes or 5)))
        await live.mute(m * 60)
        return ToolResult(text=f"Mikrofon birkaç saniye sonra {m:g} dakika kapanacak, sonra kendiliğinden açılacak. "
                               "Tek kısa cümleyle söyle.")
    if action == "status":
        s = live.status()
        page = await _ask_page(media, "live_control", "host", action="status") if media and media.ready("host") else None
        return ToolResult(text=f"Yapay zekâ: {'ChatGPT Live' if s.get('provider') == 'chatgpt' else 'Gemini Live'}. "
                          f"Ekranı görme: {'açık' if ctx.cfg.live.send_screen else 'kapalı'}. "
                          + (page.text if page and page.ok else ""))
    return await _ask_page(media, "live_control", "host", action=action)
