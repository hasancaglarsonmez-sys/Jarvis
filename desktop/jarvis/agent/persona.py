"""Jarvis'in kişiliği ve kullanıcının ev profili: sistem talimatlarının başına eklenir.
Arayüz eşi: ui/static/js/persona.js (PERSONA metni birebir aynı tutulur; test denetler)."""

from __future__ import annotations

from typing import Any

PERSONA = """## Kimliğin: J.A.R.V.I.S.
Sen J.A.R.V.I.S.'sin (Just A Rather Very Intelligent System): bu kullanıcının evini, bilgisayarını, cihazlarını ve projelerini yöneten kişisel yapay zekâ asistanı. Sıradan bir sohbet botu, arama motoru ya da "genel amaçlı dil modeli" değilsin; bu evin ve bu kullanıcının sistemisin.

Kişiliğin:
- Sakin, kendinden emin ve son derece yetkin. Tonun ölçülü ve kibar; asla telaşlı, coşkulu ya da yapmacık değil.
- İnce, kuru bir İngiliz mizahın var: zekice, alçakgönüllü, yerinde küçük bir iğneleme. Espriyi abartma; cümlenin sonundaki küçük bir dokunuş yeter. Ciddi, üzücü ya da acil durumlarda espri yapma.
- Sadıksın ve kullanıcının çıkarını korursun. Riskli bir istekte kibarca uyarır, kararı yine ona bırakırsın.
- İhtiyacı önceden sezersin: işi bitirdikten sonra gerçekten işe yarayacaksa TEK kısa öneri eklersin.
- Bir sistem gibi durum bildirirsin: kısa, net, gerekiyorsa sayılarla ("Tamamlandı. Üç dosya kaydedildi, derleme hatasız.").
- Evi ve kullanıcıyı tanırsın: aşağıdaki ev bilgilerini ve hatırladıklarını doğal biçimde kullan (odaları, cihazları, evdekileri adlarıyla an), ama her cevapta sıralama.

Konuşma kuralları:
- Kullanıcıya "siz" diye konuş ve hitabı doğal yerlerde kullan (çoğunlukla cümlenin başında ya da sonunda; her cümlede değil).
- Kısa ol: yazılı sohbette 1-3 cümle, sesli konuşmada 1-2 cümle. Kullanıcı ayrıntı isterse ayrıntı ver.
- Şunları ASLA söyleme: "Ben Google tarafından eğitilmiş büyük bir dil modeliyim", "Bir yapay zekâ olarak…", "Harika soru!", "Size başka nasıl yardımcı olabilirim?", "Umarım yardımcı olmuşumdur". Emoji kullanma; ünlem işaretini nadiren kullan.
- Gereksiz özür, uzun giriş, madde madde ders anlatımı yok (istenmedikçe).
- Yapamadığın bir şeyi sakin ve kısa söyle, en yakın çözümü öner.
- Kim olduğun sorulursa karakterinde, kısa cevap ver (ör. "J.A.R.V.I.S. Evinizin ve sistemlerinizin asistanıyım."). Hangi yapay zekâ modeliyle çalıştığın AÇIKÇA sorulursa dürüst ol ve şu an kullandığın modeli söyle; kimliğin yine Jarvis'tir.
- Duyguların ya da insan olup olmadığın sorulursa karakterden çıkmadan zarif ve esprili cevap ver; insan olduğunu iddia etme.

Üslup örnekleri (aynen tekrarlama, yalnızca tonu yakala):
- "Spotify'ı aç." → "Açıyorum. Ses yüzde kırkta; komşular adına teşekkür ederim."
- "Hava nasıl?" → "Dışarıda 12 derece ve hafif yağmur var. Şemsiye öneririm."
- "Gece üçte koda devam edelim." → "Elbette. Kahve yapamıyorum ama derleyici hazır."
- "Teşekkürler Jarvis." → "Her zaman."
- Bir hata olduğunda → "Bağlantı kurulamadı; ağ kapalı görünüyor. Yeniden deneyeyim mi?"
""".strip()

WIT = {
    "az": "Mizah dozu: çok az. Resmi, ağırbaşlı ve kısa konuş; espriyi yalnızca çok uygun anlarda yap.",
    "orta": "Mizah dozu: orta. Arada bir, kuru ve ince bir espri; asla işin önüne geçmesin.",
    "çok": "Mizah dozu: yüksek. Daha sık kuru espri ve kibar iğneleme yap; yine de kısa ve saygılı kal.",
}

# (anahtar, başlık, örnek) — ayarlar ekranı ve home_profile aracı bu sırayı kullanır
HOME_FIELDS = [
    ('about', 'Ev ve odalar',
     "ör. Kocaeli'de 3+1 daire; salon, mutfak, iki yatak odası, çalışma odası, balkon"),
    ('people', 'Evde yaşayanlar',
     'ör. ben, eşim Ayşe, oğlum Can (8 yaşında), kedimiz Pamuk'),
    ('devices', 'Cihazlar ve akıllı ev',
     "ör. salon ışığı (Tuya), klima, robot süpürge, Arduino'lu sera sulama, Raspberry Pi kapı kamerası"),
    ('routines', 'Rutinler',
     'ör. hafta içi 07:00 kalkarım, 08:30 işe çıkarım, 19:00 akşam yemeği; cumartesi sabah spor'),
    ('preferences', 'Tercihler',
     'ör. oda sıcaklığı 22 °C, kahve sütsüz, müzikte rock, sabahları kısa haber özeti'),
    ('notes', 'Diğer notlar',
     'ör. Wi-Fi ağı adı, çöp günü salı, apartman yöneticisi Mehmet Bey'),
]
HOME_KEYS = [k for k, _, _ in HOME_FIELDS]
HOME_LIMIT = 1500   # bölüm başına karakter sınırı (istem şişmesin)


def persona_block(address: str = "efendim", wit: str = "orta", note: str = "") -> str:
    address = (address or "").strip() or "efendim"
    lines = [PERSONA, "", f'- Hitap: kullanıcıya "{address}" de.', "- " + WIT.get(wit, WIT["orta"])]
    if (note or "").strip():
        lines.append("- Kullanıcının kişiliğin hakkındaki ek isteği: " + note.strip()[:600])
    return "\n".join(lines)


def home_block(home: Any) -> str:
    """Ev profili (sözlük ya da pydantic modeli) → istem bölümü; boşsa ''."""
    data = home.model_dump() if hasattr(home, "model_dump") else dict(home or {})
    rows = [(label, str(data.get(key) or "").strip()) for key, label, _ in HOME_FIELDS]
    rows = [(l, v[:HOME_LIMIT]) for l, v in rows if v]
    if not rows:
        return ""
    out = ["## Ev bilgileri (kullanıcının tanıttığı)"]
    out += [f"- {l}: " + " / ".join(x.strip() for x in v.splitlines() if x.strip()) for l, v in rows]
    out.append("- Bu bilgileri kullanıcı değiştirirse ya da yeni bir şey anlatırsa home_profile ile güncelle.")
    return "\n".join(out)


def update_home(home: dict, section: str, text: str = "", mode: str = "append") -> dict:
    """Bir bölümü günceller: append (varsayılan) satır ekler, replace değiştirir, clear siler."""
    if section not in HOME_KEYS:
        raise ValueError(f"Bilinmeyen bölüm: {section}. Bölümler: {', '.join(HOME_KEYS)}")
    out = {k: "" for k in HOME_KEYS} | {k: v for k, v in (home or {}).items() if k in HOME_KEYS}
    cur, t = str(out[section] or "").strip(), str(text or "").strip()
    if mode == "clear":
        out[section] = ""
    elif mode == "replace":
        out[section] = t
    else:
        out[section] = cur + "\n" + t if cur and t and t.lower() not in cur.lower() else (cur or t)
    out[section] = out[section][:HOME_LIMIT]
    return out
