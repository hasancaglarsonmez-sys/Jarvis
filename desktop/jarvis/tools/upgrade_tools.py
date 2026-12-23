"""Kendini geliştirme araçları: arayüze yeni özellik ekle / listele / kaldır / geri al."""

from __future__ import annotations

from typing import Literal

from .registry import tool


def _up(ctx):
    return getattr(getattr(ctx, "agent", None), "upgrader", None)


@tool("""KENDİNİ GELİŞTİR: kullanıcının istediği yeni özelliği (arayüz widget'ı/uzantısı) yazar, testlerini
çalıştırır ve sonunda kullanıcıya "Kurayım mı?" diye sorar; ONAYSIZ ASLA kurmaz. Örnekler: "arayüze yılbaşı
ışıkları ekle", "sağ üst köşeye alışkanlık takipçisi koy", "bir pomodoro sayacı ekle". request: isteğin
ayrıntılı tarifi (konum, görünüm, davranış). slug: kısa İngilizce/Türkçe ad (isteğe bağlı). KURULU bir
uzantıyı değiştirmek için upgrade_list'teki slug'ını ver: mevcut kod üzerinde güncellenir (veriler korunur,
sürüm yükselir, eski sürüm yedeklenir). mode: "widget" (varsayılan: arayüze eklenen, korumalı
çalışan özellik) ya da "source" (Jarvis'in kendi Python kaynak kodunu Claude Code ile değiştirir, tüm testleri
çalıştırır, onayla birleştirir; yalnızca kullanıcı yeni bir yetenek/araç/davranış istediğinde ve Jarvis
kaynaktan çalışıyorsa). Arka planda çalışır; bu araç hemen döner.""",
      category="upgrade", thread="loop")
async def upgrade_self(request: str, slug: str = "", mode: Literal["widget", "source"] = "widget",
                       ctx=None) -> str:
    up = _up(ctx)
    if up is None:
        return "HATA: Kendini geliştirme modülü hazır değil."
    if not ctx.cfg.upgrade.enabled:
        return "Kendini geliştirme ayarlardan kapalı."
    job = up.start(request, slug, mode)
    eng = "Claude Code" if (ctx.cfg.upgrade.engine != "jarvis" and up._claude()) else "kendi beynim"
    return (f"Başladım ({eng} ile yazıyorum): '{job.slug}'. Testleri geçince 'Kurayım mı?' diye "
            "soracağım; siz onaylamadan kurulmaz. Kullanıcıya bunu kısaca söyle ve bitir.")


@tool("Kurulu uzantıları (Jarvis'e sonradan eklenen özellikleri) ve süren geliştirme işlerini listeler.",
      category="upgrade", thread="loop")
def upgrade_list(ctx=None) -> str:
    from ..upgrade import list_installed
    up = _up(ctx)
    items = list_installed()
    lines = [f"- {m['slug']}: {m.get('title', '')} ({'açık' if m['enabled'] else 'kapalı'})"
             for m in items] or ["Kurulu uzantı yok."]
    if up:
        lines += [f"* iş {j.slug}: {j.status} — {j.message}" for j in up.jobs.values()
                  if j.status not in ("installed", "rejected", "failed")]
    return "\n".join(lines)


@tool("Son kaynak kodu değişikliğini (upgrade_self mode=source) geri alır.", category="upgrade",
      thread="loop", confirm_if=lambda a: "Son kendini geliştirme kod değişikliği geri alınacak.")
def upgrade_rollback_source(ctx=None) -> str:
    up = _up(ctx)
    return up.rollback_source() if up else "HATA: modül hazır değil."


@tool("Bir uzantıyı yönetir: disable (gizle), enable (göster), remove (sil), rollback (önceki sürüme dön).",
      category="upgrade", thread="loop",
      confirm_if=lambda a: f"'{a.get('slug')}' uzantısı silinecek." if a.get("action") == "remove" else None)
async def upgrade_manage(slug: str, action: Literal["disable", "enable", "remove", "rollback"],
                         ctx=None) -> str:
    up = _up(ctx)
    if up is None:
        return "HATA: modül hazır değil."
    fn = {"disable": lambda: up.set_enabled(slug, False), "enable": lambda: up.set_enabled(slug, True),
          "remove": lambda: up.remove(slug), "rollback": lambda: up.rollback(slug)}[action]
    if not fn():
        return f"'{slug}' bulunamadı" + (" (yedek yok)" if action == "rollback" else "") + "."
    await ctx.bus.emit("extensions_changed")
    return f"{slug}: {action} tamam."
