"""Web ajanı: bir hedefi ("Trendyol'da 1 TB SSD'lerin en ucuzunu bul", "şu formu doldur") web
sitelerinde OTONOM yapar. Jarvis'in tarayıcısını (kullanıcının Edge/Chrome'u, ayrı kalıcı profil)
fare ve klavyeyle kullanır: sayfada parlayan bir imleç hedefe kayar, tıklar, harf harf yazar.

Döngü (her adım ~2–5 sn):
  1. Gözle: sayfanın numaralı öğeleri (DOM) + ekran görüntüsü
  2. Düşün: görsel model hedef + geçmiş + gözlemle TEK bir JSON hamle verir
  3. Yap: tıkla / yaz / tuş / kaydır / adres / geri / seç / koordinata tıkla / bekle
  4. Arayüze canlı kare + adım gönder (telefondan da izlenir, durdurulur, ipucu verilir)

Güvenlik: satın alma, ödeme, gönderme, paylaşma, silme gibi geri alınamaz adımlardan önce
kullanıcıya "Yapayım mı?" diye sorulur. Şifre ve kart bilgisi ASLA yazılmaz: giriş gerekirse ajan
durur ve kullanıcının kendisinin giriş yapmasını bekler. Adım ve süre sınırı vardır."""

from __future__ import annotations

import asyncio
import base64
import json
import logging
import re
import time
from typing import TYPE_CHECKING, Any, Awaitable, Callable, Optional

from .llm.types import ImagePart, Message

if TYPE_CHECKING:
    from .agent.events import EventBus

log = logging.getLogger("jarvis.webagent")

MAX_STEPS = 40
MAX_MINUTES = 15.0
HISTORY = 8

ACTIONS = ("click", "type", "press", "scroll", "goto", "back", "select", "click_xy", "wait",
           "read", "ask", "done", "fail")

RISKY = re.compile(
    r"satın al|hemen al|sipariş|siparişi (onayla|tamamla|ver)|öde\b|ödeme|ödemeyi|sepeti onayla|"
    r"gönder|paylaş|yayınla|tweetle|\bsil\b|sil$|kaldır|hesabı kapat|abone ol|aboneliği|bağış|"
    r"rezervasyonu (onayla|tamamla)|bileti al|onayla|"
    r"\bbuy\b|purchase|checkout|place order|\bpay\b|send\b|post\b|publish|delete|remove|"
    r"subscribe|donate|confirm|submit order", re.I)
SECRET_FIELD = re.compile(r"şifre|parola|password|passcode|kart numara|card number|cvv|cvc|"
                          r"son kullanma|expir|iban|pin\b|tc kimlik|kimlik no|ssn", re.I)

PROMPT = """Sen J.A.R.V.I.S.'in WEB AJANISIN: kullanıcının hedefini web sitelerinde OTONOM \
yapıyorsun. Tarayıcıyı fare ve klavyeyle sen kullanıyorsun. Her adımda sayfanın adresini, \
numaralı tıklanabilir/yazılabilir öğelerini ve ekran görüntüsünü görürsün; bir sonraki hamleni \
TEK bir JSON nesnesiyle verirsin.

Hamleler ("do"):
- {"do":"click","id":12}                         numaralı öğeye tıkla
- {"do":"type","id":5,"text":"...","submit":true} alana yaz (submit: sonra Enter)
- {"do":"select","id":7,"option":"..."}          açılır listeden seç
- {"do":"press","keys":"Enter"}                  tuş (Escape, Tab, ArrowDown, Control+L…)
- {"do":"scroll","dir":"down"}                   kaydır (down/up)
- {"do":"goto","url":"https://..."}              adrese git
- {"do":"back"}                                  geri
- {"do":"click_xy","x":500,"y":300}              listede olmayan bir şeye (harita, tuval) tıkla; \
x,y ekran görüntüsünde 0–1000
- {"do":"wait","seconds":2}                      sayfa yüklenirken bekle
- {"do":"read"}                                  sayfanın tüm metnini oku (fiyatlar, makale)
- {"do":"ask","question":"..."}                  kullanıcıya sor (seçim, eksik bilgi, giriş)
- {"do":"done","answer":"..."}                   hedef tamam: sonucu Türkçe, kısa ve somut ver \
(bulduğun fiyat/ad/bağlantı, ne yaptığın)
- {"do":"fail","reason":"..."}                   yapılamıyor

Kurallar:
- Bir adımda TEK hamle. Öğe numaralarını listeden al; numaralar her adımda değişebilir.
- Arama kutusu varsa onu kullan. Çerez/bildirim pencerelerini kapat (Reddet/Kabul/Kapat).
- Aynı hamle işe yaramadıysa tekrar etme; başka yol dene (kaydır, başka bağlantı, arama).
- ŞİFRE, kart numarası, CVV, kimlik no ASLA yazma. Giriş gerekiyorsa "ask" ile kullanıcıdan \
tarayıcıda kendisinin giriş yapmasını iste.
- Satın alma, ödeme, sipariş, gönderme, paylaşma, silme, abonelik, rezervasyon onayı gibi geri \
alınamaz adımlarda "risky": true yaz (kullanıcıya sorulur). Kullanıcı hedefte açıkça istemediyse \
satın alma/ödeme adımına GEÇME; sepete kadar git ve "done" ile durumu bildir.
- Kullanıcının kişisel bilgilerini (adres, telefon) yalnızca hedefte verildiyse yaz.
- Hedefe ulaşınca hemen "done". Bilgi istendiyse cevabı answer'a yaz.

Yalnızca JSON döndür:
{"observe":"sayfada ne var (≤20 kelime)","thought":"ne yapacaksın ve neden (≤25 kelime)",\
"action":{...},"risky":false,"say":"kullanıcıya kısa durum (≤8 kelime, isteğe bağlı)"}"""


# ------------------------------------------------------------- yardımcılar
def parse_step(text: str) -> dict:
    """Model çıktısından hamleyi çıkarır ve doğrular. Geçersizse ValueError."""
    raw = re.sub(r"^```(?:json)?\s*|\s*```$", "", (text or "").strip(), flags=re.I | re.S)
    data: Any = None
    for cand in (raw, raw[raw.find("{"): raw.rfind("}") + 1] if "{" in raw else ""):
        if not cand:
            continue
        for fix in (cand, re.sub(r",\s*([}\]])", r"\1", cand)):
            try:
                data = json.loads(fix)
                break
            except json.JSONDecodeError:
                continue
        if isinstance(data, dict):
            break
    if not isinstance(data, dict):
        raise ValueError("geçerli JSON hamle yok: " + raw[:160])
    act = data.get("action")
    if isinstance(act, str):
        act = {"do": act}
    if not isinstance(act, dict) and data.get("do"):
        act = {k: v for k, v in data.items() if k not in ("observe", "thought", "risky", "say")}
    if not isinstance(act, dict):
        raise ValueError("hamle yok")
    do = str(act.get("do") or act.get("type") or "").lower().strip()
    aliases = {"fill": "type", "input": "type", "navigate": "goto", "open": "goto", "key": "press",
               "finish": "done", "answer": "done", "question": "ask", "tap": "click"}
    do = aliases.get(do, do)
    if do not in ACTIONS:
        raise ValueError(f"bilinmeyen hamle: {do!r}")
    act["do"] = do
    if do in ("click", "type", "select") and not str(act.get("id", "")).strip().lstrip("-").isdigit():
        raise ValueError(f"{do} için öğe numarası (id) gerekli")
    return {"observe": str(data.get("observe", ""))[:200], "thought": str(data.get("thought", ""))[:240],
            "action": act, "risky": bool(data.get("risky")), "say": str(data.get("say", ""))[:80]}


def describe(act: dict, items: dict[int, dict] | None = None) -> str:
    """Hamlenin insan okunur tarifi (arayüz ve onay için)."""
    do = act.get("do")
    lab = ""
    if "id" in act and items is not None:
        it = items.get(int(act["id"]))
        lab = f' "{it["label"]}"' if it and it.get("label") else ""
    if do == "click":
        return f"tıkla #{act.get('id')}{lab}"
    if do == "type":
        return f"yaz #{act.get('id')}{lab}: “{str(act.get('text', ''))[:60]}”" + (" ⏎" if act.get("submit") else "")
    if do == "select":
        return f"seç #{act.get('id')}{lab}: {act.get('option')}"
    if do == "press":
        return f"tuş {act.get('keys')}"
    if do == "scroll":
        return "kaydır " + ("↑" if act.get("dir") == "up" else "↓")
    if do == "goto":
        return f"git {act.get('url')}"
    if do == "click_xy":
        return f"tıkla ({act.get('x')}, {act.get('y')})"
    if do == "wait":
        return f"bekle {act.get('seconds', 2)} sn"
    if do == "back":
        return "geri"
    if do == "read":
        return "sayfayı oku"
    if do == "ask":
        return "sor: " + str(act.get("question", ""))[:80]
    if do == "done":
        return "bitti"
    if do == "fail":
        return "yapılamadı: " + str(act.get("reason", ""))[:80]
    return str(do)


def is_risky(step: dict, items: dict[int, dict]) -> str:
    """Kullanıcıya sorulması gereken bir adım mı? Sebebi döndürür (değilse boş)."""
    act = step["action"]
    if act["do"] not in ("click", "press", "click_xy", "type", "select"):
        return ""
    it = items.get(int(act["id"])) if "id" in act else None
    label = (it or {}).get("label", "")
    if step.get("risky"):
        return f"{label or describe(act)}"
    if act["do"] == "click" and label and RISKY.search(label):
        return label
    if act["do"] == "type" and act.get("submit") and it and RISKY.search(label):
        return label
    return ""


def secret_field(act: dict, items: dict[int, dict]) -> bool:
    if act.get("do") != "type":
        return False
    it = items.get(int(act.get("id", -1))) or {}
    return it.get("type") == "password" or bool(SECRET_FIELD.search(it.get("label", "")))


# ------------------------------------------------------------- sürücü
class PlaywrightDriver:
    """Jarvis'in tarayıcısı (tools/browser.py) üzerinde görünür fare/klavye ile çalışır."""

    CURSOR_JS = r"""
    (() => {
      if (window.__jarvisCursor) return;
      const mk = () => {
        if (document.getElementById('__jx_cur') || !document.body) return;
        const c = document.createElement('div'); c.id = '__jx_cur';
        c.style.cssText = 'position:fixed;left:-40px;top:-40px;width:22px;height:22px;z-index:2147483647;' +
          'pointer-events:none;border:2px solid #5ad8ff;border-radius:50%;box-shadow:0 0 12px #5ad8ff,inset 0 0 6px #5ad8ff;' +
          'transition:left .45s cubic-bezier(.3,.7,.2,1),top .45s cubic-bezier(.3,.7,.2,1);transform:translate(-50%,-50%)';
        const d = document.createElement('div');
        d.style.cssText = 'position:absolute;left:50%;top:50%;width:4px;height:4px;margin:-2px;background:#e8f9ff;border-radius:50%';
        c.appendChild(d);
        const tag = document.createElement('div'); tag.id = '__jx_tag';
        tag.style.cssText = 'position:fixed;right:12px;bottom:12px;z-index:2147483647;pointer-events:none;' +
          'font:600 12px/1.4 system-ui,sans-serif;letter-spacing:.12em;color:#04121f;background:#5ad8ff;padding:4px 9px;border-radius:2px;opacity:.92';
        tag.textContent = 'J.A.R.V.I.S. · WEB AJANI';
        document.body.appendChild(c); document.body.appendChild(tag);
      };
      window.__jarvisCursor = (x, y, click) => {
        mk(); const c = document.getElementById('__jx_cur'); if (!c) return;
        c.style.left = x + 'px'; c.style.top = y + 'px';
        if (click) {
          const r = document.createElement('div');
          r.style.cssText = `position:fixed;left:${x}px;top:${y}px;width:10px;height:10px;z-index:2147483646;pointer-events:none;` +
            'border:2px solid #5ad8ff;border-radius:50%;transform:translate(-50%,-50%);transition:all .5s ease-out;opacity:1';
          document.body.appendChild(r);
          requestAnimationFrame(() => { r.style.width = r.style.height = '46px'; r.style.opacity = '0'; });
          setTimeout(() => r.remove(), 600);
        }
      };
      window.__jarvisTag = (t) => { mk(); const g = document.getElementById('__jx_tag'); if (g) g.textContent = t; };
      if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mk); else mk();
    })();
    """

    def __init__(self):
        from .tools import browser
        self.b = browser._B
        self.browser = browser
        self.cursor = (0.0, 0.0)
        self._inited: set = set()

    async def page(self):
        page = await self.b.ensure()
        ctx = self.b.ctx
        if id(ctx) not in self._inited:
            try:
                await ctx.add_init_script(self.CURSOR_JS)
            except Exception:
                pass
            self._inited.add(id(ctx))
        try:
            await page.evaluate(self.CURSOR_JS)
        except Exception:
            pass
        return page

    async def observe(self) -> tuple[dict, bytes]:
        async with self.b.lock:
            page = await self.page()
            try:
                await page.wait_for_load_state("domcontentloaded", timeout=8000)
            except Exception:
                pass
            data = await page.evaluate(self.browser._SNAPSHOT_JS)
            shot = await page.screenshot(type="jpeg", quality=55)
            vw = await page.evaluate("[innerWidth, innerHeight]")
            data["vw"], data["vh"] = vw[0], vw[1]
            return data, shot

    async def _move(self, page, x: float, y: float, click: bool = False):
        try:
            await page.evaluate("([x,y,c]) => window.__jarvisCursor && window.__jarvisCursor(x,y,c)", [x, y, click])
        except Exception:
            pass
        await page.mouse.move(x, y, steps=14)
        self.cursor = (x, y)
        await asyncio.sleep(0.35)

    async def _center(self, page, eid: int):
        loc = self.browser._loc(page, eid)
        try:
            await loc.scroll_into_view_if_needed(timeout=3000)
        except Exception:
            pass
        box = await loc.bounding_box()
        return loc, ((box["x"] + box["width"] / 2, box["y"] + box["height"] / 2) if box else None)

    async def act(self, act: dict, items: dict[int, dict]) -> str:
        do = act["do"]
        async with self.b.lock:
            page = await self.page()
            if do in ("click", "type", "select"):
                loc, pt = await self._center(page, int(act["id"]))
                if do == "select":
                    try:
                        await loc.select_option(label=str(act.get("option", "")), timeout=6000)
                    except Exception:
                        await loc.select_option(value=str(act.get("option", "")), timeout=6000)
                elif pt:
                    await self._move(page, *pt)
                    await self._move(page, *pt, click=True)
                    await page.mouse.click(*pt)
                else:
                    await loc.click(timeout=8000)
                if do == "type":
                    await asyncio.sleep(0.15)
                    await page.keyboard.press("Control+A")
                    await page.keyboard.press("Delete")
                    await page.keyboard.type(str(act.get("text", "")), delay=28)
                    if act.get("submit"):
                        await page.keyboard.press("Enter")
            elif do == "click_xy":
                w, h = await page.evaluate("[innerWidth, innerHeight]")
                x, y = float(act.get("x", 500)) / 1000 * w, float(act.get("y", 500)) / 1000 * h
                await self._move(page, x, y)
                await self._move(page, x, y, click=True)
                await page.mouse.click(x, y)
            elif do == "press":
                await page.keyboard.press(str(act.get("keys") or "Enter"))
            elif do == "scroll":
                vh = await page.evaluate("innerHeight")
                await page.mouse.wheel(0, (-1 if act.get("dir") == "up" else 1) * vh * 0.8)
            elif do == "goto":
                url = str(act.get("url", "")).strip()
                if "://" not in url:
                    url = "https://" + url
                await page.goto(url, wait_until="domcontentloaded", timeout=30000)
                await page.bring_to_front()
            elif do == "back":
                await page.go_back(timeout=15000)
            elif do == "wait":
                await asyncio.sleep(max(0.5, min(float(act.get("seconds", 2)), 8)))
            elif do == "read":
                txt = await page.inner_text("body", timeout=8000)
                return txt[:7000]
            await asyncio.sleep(0.6)
            try:
                await page.wait_for_load_state("domcontentloaded", timeout=6000)
            except Exception:
                pass
            return ""

    async def tag(self, text: str):
        try:
            page = await self.b.ensure()
            await page.evaluate("(t) => window.__jarvisTag && window.__jarvisTag(t)", text)
        except Exception:
            pass


def router_llm(get_router) -> Callable[[list[Message]], Awaitable[str]]:
    async def call(messages: list[Message]) -> str:
        r = await get_router().chat(messages, None, tier="smart", max_tokens=900)
        return r.text
    return call


# ------------------------------------------------------------------ ajan
class WebAgent:
    def __init__(self, bus: "EventBus", llm: Callable[[list[Message]], Awaitable[str]],
                 driver: Any = None, max_steps: int = MAX_STEPS, minutes: float = MAX_MINUTES):
        self.bus = bus
        self.llm = llm
        self._driver = driver
        self.max_steps = max_steps
        self.minutes = minutes
        self.task: Optional[asyncio.Task] = None
        self.goal = ""
        self.status_ = "idle"
        self.step = 0
        self.history: list[dict] = []
        self.hints: list[str] = []
        self.paused = False
        self.question = ""
        self.result = ""
        self.url = ""
        self.title = ""
        self.started = 0.0
        self.last_read = ""
        self._resume = asyncio.Event()

    @property
    def driver(self):
        if self._driver is None:
            self._driver = PlaywrightDriver()
        return self._driver

    @property
    def active(self) -> bool:
        return self.task is not None and not self.task.done()

    def status(self) -> dict:
        return {"active": self.active, "status": self.status_, "goal": self.goal, "step": self.step,
                "paused": self.paused, "question": self.question, "result": self.result,
                "url": self.url, "title": self.title,
                "elapsed": round(time.time() - self.started) if self.started else 0,
                "steps": [{k: h.get(k) for k in ("step", "observe", "thought", "action", "result")}
                          for h in self.history[-12:]]}

    async def _state(self, message: str = ""):
        await self.bus.emit("web_agent_state", **self.status(), message=message)

    async def start(self, goal: str, url: str = "", max_steps: int = 0) -> str:
        goal = (goal or "").strip()
        if not goal:
            return "HATA: hedef boş."
        if self.active:
            await self.stop("yeni hedef")
        self.goal, self.step, self.history, self.hints, self.last_read = goal, 0, [], [], ""
        self.paused, self.question, self.result = False, "", ""
        self.status_, self.started = "running", time.time()
        if max_steps:
            self.max_steps = max(3, min(int(max_steps), 80))
        self._resume = asyncio.Event()
        self.task = asyncio.create_task(self._run(url))
        await self._state("başladı")
        return (f"Web ajanı başladı: “{goal}”. Tarayıcıyı kendisi kullanıyor; adımlar ve canlı görüntü "
                "WEB AJANI penceresinde. Riskli adımlarda (ödeme, gönderme, silme) size sorar. "
                "Kullanıcıya kısaca söyle; durdurmak için web_agent_control(stop).")

    async def stop(self, reason: str = "durduruldu") -> str:
        if self.task and not self.task.done():
            self.task.cancel()
            try:
                await self.task
            except (asyncio.CancelledError, Exception):
                pass
        if self.status_ in ("running", "need_user"):
            self.status_ = "stopped"
        self.paused = False
        await self._state(reason)
        return f"Web ajanı durdu ({reason})."

    def pause(self, on: bool) -> str:
        self.paused = on
        if not on:
            self._resume.set()
        asyncio.ensure_future(self._state("duraklatıldı" if on else "devam"))
        return "Duraklatıldı." if on else "Devam ediyor."

    def hint(self, text: str) -> str:
        text = (text or "").strip()
        if not text:
            return "İpucu boş."
        self.hints.append(text[:400])
        if self.status_ == "need_user":
            self.status_, self.question = "running", ""
        self._resume.set()
        return "İletildi: " + text[:80]

    # ---------------------------------------------------------------- döngü
    def _messages(self, obs: dict, shot: bytes, note: str) -> list[Message]:
        items = obs.get("items") or []
        lines = [f"HEDEF: {self.goal}", ""]
        if self.hints:
            lines += ["KULLANICININ NOTLARI (öncelikli):"] + [f"- {h}" for h in self.hints[-5:]] + [""]
        if self.history:
            lines.append("SON HAMLELER:")
            for h in self.history[-HISTORY:]:
                lines.append(f"#{h['step']} {h['action']} → {h['result'][:160]}")
            lines.append("")
        if self.last_read:
            lines += ["OKUDUĞUN SAYFA METNİ (son 'read'):", self.last_read[:6000], ""]
        if note:
            lines += ["UYARI: " + note, ""]
        lines += [f"ADIM {self.step + 1}/{self.max_steps} · Sayfa: {obs.get('title', '')}",
                  f"URL: {obs.get('url', '')}",
                  f"Kaydırma: {obs.get('scrollY', 0)}/{max(0, int(obs.get('height', 0)) - int(obs.get('vh', 0)))}",
                  "Öğeler:"]
        for it in items[:160]:
            kind = it["tag"] + (f":{it['type']}" if it.get("type") else "") + (f"[{it['role']}]" if it.get("role") else "")
            s = f"[{it['id']}] {kind} \"{it.get('label', '')}\""
            if it.get("value"):
                s += f' value="{it["value"]}"'
            if it.get("href"):
                s += f" -> {it['href'][:70]}"
            if it.get("checked"):
                s += " [işaretli]"
            if it.get("disabled"):
                s += " [pasif]"
            lines.append(s)
        if not items:
            lines.append("(öğe yok — sayfa boş olabilir; goto ile bir siteye git)")
        return [Message.system(PROMPT), Message.user("\n".join(lines), [ImagePart(shot, "image/jpeg")] if shot else [])]

    async def _frame(self, shot: bytes, obs: dict):
        try:
            await self.bus.emit("web_agent_frame", data=base64.b64encode(shot).decode(),
                                url=obs.get("url", ""), title=obs.get("title", ""), step=self.step)
        except Exception:
            pass

    async def _wait_user(self, question: str) -> bool:
        """Kullanıcı yanıt verene (hint) ya da devam diyene kadar bekle. Zaman aşımında False."""
        self.status_, self.question = "need_user", question
        self._resume = asyncio.Event()
        await self._state(question)
        await self.bus.emit("assistant_message", session="webagent", final=True,
                            text="🌐 Web ajanı soruyor: " + question)
        try:
            await asyncio.wait_for(self._resume.wait(), 600)
        except asyncio.TimeoutError:
            return False
        self.status_, self.question = "running", ""
        await self._state("devam")
        return True

    async def _finish(self, status: str, text: str):
        self.status_, self.result = status, text
        await self._state(text)
        icon = {"done": "✅", "failed": "⚠", "stuck": "⚠"}.get(status, "🌐")
        await self.bus.emit("assistant_message", session="webagent", final=True,
                            text=f"{icon} Web ajanı: {text}")
        try:
            await self.driver.tag("J.A.R.V.I.S. · " + ("BİTTİ" if status == "done" else "DURDU"))
        except Exception:
            pass

    async def _run(self, url: str):
        drv = self.driver
        note = ""
        repeats: dict[str, int] = {}
        deadline = self.started + self.minutes * 60
        try:
            if url:
                await drv.act({"do": "goto", "url": url}, {})
            while self.step < self.max_steps:
                if time.time() > deadline:
                    await self._finish("stuck", f"süre doldu ({self.minutes:.0f} dk). Son durum: {self.title or self.url}")
                    return
                while self.paused:
                    self._resume = asyncio.Event()
                    await self._resume.wait()
                obs, shot = await drv.observe()
                self.url, self.title = obs.get("url", ""), obs.get("title", "")
                await self._frame(shot, obs)
                items = {int(it["id"]): it for it in obs.get("items") or []}
                try:
                    step = parse_step(await self.llm(self._messages(obs, shot, note)))
                except ValueError as e:
                    note = f"Önceki yanıtın geçersizdi ({e}). Yalnızca şemaya uygun JSON ver."
                    self.history.append({"step": self.step, "observe": "", "thought": "", "action": "—",
                                         "result": "geçersiz yanıt"})
                    self.step += 1
                    continue
                note = ""
                act = step["action"]
                self.step += 1
                text = describe(act, items)
                rec = {"step": self.step, "observe": step["observe"], "thought": step["thought"],
                       "action": text, "result": ""}
                self.history.append(rec)
                await self.bus.emit("web_agent_step", step=self.step, observe=step["observe"],
                                    thought=step["thought"], action=text, say=step["say"], url=self.url)
                if act["do"] == "done":
                    await self._finish("done", str(act.get("answer") or "tamamlandı").strip()[:1500])
                    return
                if act["do"] == "fail":
                    await self._finish("failed", str(act.get("reason") or "yapılamadı")[:600])
                    return
                if act["do"] == "ask":
                    q = str(act.get("question") or "Nasıl devam edeyim?")[:400]
                    rec["result"] = "kullanıcıya soruldu"
                    if not await self._wait_user(q):
                        await self._finish("stopped", "yanıt gelmedi, durdum.")
                        return
                    rec["result"] = "kullanıcı yanıtladı: " + (self.hints[-1] if self.hints else "devam")
                    continue
                if secret_field(act, items):
                    rec["result"] = "ENGELLENDİ: şifre/kart alanına yazılmaz"
                    if not await self._wait_user("Bu alana şifre ya da kart bilgisi gerekiyor. Lütfen tarayıcıda "
                                                 "kendiniz doldurun, sonra 'devam' deyin."):
                        await self._finish("stopped", "giriş/ödeme bilgisi beklenirken durdum.")
                        return
                    continue
                why = is_risky(step, items)
                if why:
                    ok = await self.bus.request_confirm("Web ajanı: yapayım mı?",
                                                        f"{text}\nSayfa: {self.title}\n{self.url}", timeout=180)
                    if not ok:
                        rec["result"] = "KULLANICI ONAYLAMADI — bu adımı yapma, başka yol öner ya da done ile durumu bildir"
                        continue
                # aynı sayfa durumunda (adres + kaydırma + öğe sayısı) aynı hamle = ilerleme yok
                sig = f"{self.url}:{obs.get('scrollY', 0)}:{len(items)}"
                key = f"{act['do']}:{act.get('id', '')}:{act.get('text', '')}:{act.get('url', '')}:{sig}"
                repeats[key] = repeats.get(key, 0) + 1
                if repeats[key] >= 3:
                    note = "Aynı hamleyi 3 kez yaptın ve sonuç değişmedi. Farklı bir yol dene."
                if repeats[key] >= 5:
                    await self._finish("stuck", f"takıldım: “{text}” işe yaramıyor. Son sayfa: {self.title}")
                    return
                try:
                    out = await drv.act(act, items)
                    self.last_read = out if act["do"] == "read" else self.last_read
                    rec["result"] = "sayfa metni okundu (aşağıda)" if out else "tamam"
                except Exception as e:  # noqa: BLE001
                    rec["result"] = f"HATA: {str(e)[:160]}"
                    log.info("web ajanı hamlesi başarısız: %s", e)
            await self._finish("stuck", f"{self.max_steps} adımda bitiremedim. Son sayfa: {self.title or self.url}")
        except asyncio.CancelledError:
            raise
        except Exception as e:  # noqa: BLE001
            log.exception("web ajanı hatası")
            await self._finish("failed", str(e)[:300])
