"""Gemini Live oturumu neden açılmadı? Google'ın İngilizce (ve 123 karakterde kesilen) kapanış sebebinden tür ve
kullanıcıya söylenecek Türkçe cümle. Telefon karşılığı: js/live-refusal.js — ikisi aynı örneklerle sınanır
(tests/fixtures/live_refusals.json)."""

from __future__ import annotations

import re

# Sıra önemli: "API Key not found" bir model hatası değildir, "check your plan and billing" kotadır.
KINDS = [
    ("key", r"api[ _-]?key|unauthenticated|invalid authentication|credential"),
    ("region", r"location is not supported|not available in your (?:country|region)|unsupported (?:country|region)"),
    ("quota", r"quota|resource.{0,12}exhausted|rate.?limit|too many requests"),
    ("access", r"permission.?denied|denied access|has not been used in project|is disabled|billing"),
    ("tools", r"function_?declaration|function (?:declaration|calling)|\btools?\b"),
    ("thinking", r"thinking"),
    ("voice", r"voice"),
    ("model", r"\bmodels?/|\bmodel\b.{0,80}\bnot (?:found|supported)|not found for api version|supported for bidi"),
    ("busy", r"unavailable|overloaded|internal error|deadline|try again|high demand"),
]


def refusal_kind(reason: str) -> str:
    low = (reason or "").lower()
    return next((kind for kind, pattern in KINDS if re.search(pattern, low)), "other")


def refusal_text(reason: str, model: str = "") -> str:
    """Bütün denemeler bittikten sonra kullanıcıya gösterilecek cümle."""
    kind = refusal_kind(reason)
    said = " ".join((reason or "").split())[:200]
    tail = f" (Google'ın yanıtı: {said})" if said else ""
    if kind == "key":
        return ("Gemini API anahtarı kabul edilmedi. Ayarlar → Yapay zekâ bölümünden anahtarı yenileyin "
                "(aistudio.google.com).")
    if kind == "region":
        return ("Gemini Live bulunduğunuz bölgede kullanılamıyor. Ayarlar → Canlı Mod bölümünden ChatGPT "
                "hesabını seçebilirsiniz.")
    if kind == "quota":
        return ("Gemini Live kotanız şu an dolu. Biraz sonra yeniden deneyin ya da Ayarlar → Canlı Mod "
                "bölümünden ChatGPT hesabını seçin.")
    if kind == "access":
        return ("Google bu anahtara Canlı Mod izni vermedi. aistudio.google.com'dan yeni bir anahtar alıp "
                "Ayarlar → Yapay zekâ bölümüne girin." + tail)
    if kind == "tools":
        return "Google, Jarvis'in araç listesini kabul etmedi." + tail
    if kind == "voice":
        return "Seçili Gemini sesi kabul edilmedi. Ayarlar → Canlı Mod bölümünden başka bir ses seçin." + tail
    if kind == "model":
        name = f"“{model}” modeli Canlı Mod için bulunamadı." if model else "Canlı Mod modeli bulunamadı."
        return name + " Ayarlar → Canlı Mod bölümünden model adını kontrol edin."
    if kind == "busy":
        return "Google'ın Canlı Mod sunucusu şu an yoğun. Biraz sonra yeniden deneyin."
    return "Gemini Live oturumu açılmadı." + tail
