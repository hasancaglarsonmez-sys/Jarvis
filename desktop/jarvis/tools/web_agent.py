"""Web ajanı araçları: bir hedefi web sitelerinde otonom yaptır (web_agent_start) ve yönet
(web_agent_control). Ajan Jarvis'in tarayıcısını fare/klavyeyle kullanır; adımlar ve canlı
görüntü arayüzdeki WEB AJANI penceresinde (telefondan da) izlenir."""

from __future__ import annotations

from typing import Literal

from .registry import tool

CAT = "browser"


def _agent(ctx):
    return getattr(getattr(ctx, "agent", None), "web", None)


@tool("""WEB AJANI: web sitelerinde birden çok adım gereken bir işi OTONOM yapar — tarayıcıyı fare ve
klavyeyle kendisi kullanır (arar, tıklar, yazar, kaydırır, form doldurur, karşılaştırır). Örnek:
"Trendyol'da 1 TB SSD'lerin en ucuzunu bul", "hepsiburada'da bu kulaklığı sepete ekle", "şu siteden
iletişim formunu doldur", "Gmail'de son 3 maili özetle", "Ankara–İzmir yarın uçak fiyatlarına bak".
goal: hedefin eksiksiz tarifi (kullanıcının verdiği ayrıntılarla). url: başlangıç adresi (isteğe bağlı).
Arka planda çalışır, hemen döner; sonuç sohbete gelir. Ödeme/gönderme/silme gibi adımlarda kullanıcıya
sorar, şifre/kart yazmaz. Tek bir basit tıklama için browser_* araçları yeter.""",
      category=CAT, thread="loop")
async def web_agent_start(goal: str, url: str = "", max_steps: int = 0, ctx=None) -> str:
    agent = _agent(ctx)
    if agent is None:
        return "HATA: Web ajanı hazır değil."
    return await agent.start(goal, url=url, max_steps=max_steps)


@tool("""Çalışan web ajanını yönetir. action: status (durum ve son adımlar), hint (text: ajana talimat ya
da sorusunun cevabı, ör. "ikinci ürünü seç", "giriş yaptım, devam et"), pause, resume, stop.""",
      category=CAT, thread="loop")
async def web_agent_control(action: Literal["status", "hint", "pause", "resume", "stop"] = "status",
                            text: str = "", ctx=None) -> str:
    agent = _agent(ctx)
    if agent is None:
        return "HATA: Web ajanı hazır değil."
    if action == "stop":
        return await agent.stop("kullanıcı istedi")
    if action == "pause":
        return agent.pause(True)
    if action == "resume":
        return agent.pause(False) if agent.paused else agent.hint(text or "devam")
    if action == "hint":
        return agent.hint(text)
    s = agent.status()
    if not s["active"]:
        return "Web ajanı çalışmıyor." + (f" Son sonuç ({s['status']}): {s['result']}" if s["result"] else "")
    steps = "; ".join(f"#{x['step']} {x['action']}" for x in s["steps"][-5:])
    q = f" · SORU: {s['question']}" if s["question"] else ""
    return (f"Çalışıyor ({s['status']}{', duraklatıldı' if s['paused'] else ''}) · hedef: {s['goal']} · "
            f"adım {s['step']} · sayfa: {s['title']} ({s['url']}){q} · son adımlar: {steps}")
