// Gemini Live oturumu neden açılmadı? Google'ın İngilizce (ve 123 karakterde kesilen) kapanış sebebinden tür ve
// kullanıcıya söylenecek Türkçe cümle. PC karşılığı: live/refusal.py — ikisi aynı örneklerle sınanır
// (tests/fixtures/live_refusals.json).

// Sıra önemli: "API Key not found" bir model hatası değildir, "check your plan and billing" kotadır.
export const KINDS = [
  ["key", /api[ _-]?key|unauthenticated|invalid authentication|credential/],
  ["region", /location is not supported|not available in your (?:country|region)|unsupported (?:country|region)/],
  ["quota", /quota|resource.{0,12}exhausted|rate.?limit|too many requests/],
  ["access", /permission.?denied|denied access|has not been used in project|is disabled|billing/],
  ["tools", /function_?declaration|function (?:declaration|calling)|\btools?\b/],
  ["thinking", /thinking/],
  ["voice", /voice/],
  ["model", /\bmodels?\/|\bmodel\b.{0,80}\bnot (?:found|supported)|not found for api version|supported for bidi/],
  ["busy", /unavailable|overloaded|internal error|deadline|try again|high demand/],
];

export function refusalKind(reason) {
  const low = String(reason || "").toLowerCase();
  return KINDS.find(([, re]) => re.test(low))?.[0] || "other";
}

/** Bütün denemeler bittikten sonra kullanıcıya gösterilecek cümle. */
export function refusalText(reason, model = "") {
  const said = String(reason || "").split(/\s+/).filter(Boolean).join(" ").slice(0, 200), tail = said ? ` (Google'ın yanıtı: ${said})` : "";
  switch (refusalKind(reason)) {
    case "key": return "Gemini API anahtarı kabul edilmedi. Ayarlar → Yapay zekâ bölümünden anahtarı yenileyin (aistudio.google.com).";
    case "region": return "Gemini Live bulunduğunuz bölgede kullanılamıyor. Ayarlar → Canlı Mod bölümünden ChatGPT hesabını seçebilirsiniz.";
    case "quota": return "Gemini Live kotanız şu an dolu. Biraz sonra yeniden deneyin ya da Ayarlar → Canlı Mod bölümünden ChatGPT hesabını seçin.";
    case "access": return "Google bu anahtara Canlı Mod izni vermedi. aistudio.google.com'dan yeni bir anahtar alıp Ayarlar → Yapay zekâ bölümüne girin." + tail;
    case "tools": return "Google, Jarvis'in araç listesini kabul etmedi." + tail;
    case "voice": return "Seçili Gemini sesi kabul edilmedi. Ayarlar → Canlı Mod bölümünden başka bir ses seçin." + tail;
    case "model": return (model ? `“${model}” modeli Canlı Mod için bulunamadı.` : "Canlı Mod modeli bulunamadı.") + " Ayarlar → Canlı Mod bölümünden model adını kontrol edin.";
    case "busy": return "Google'ın Canlı Mod sunucusu şu an yoğun. Biraz sonra yeniden deneyin.";
    default: return "Gemini Live oturumu açılmadı." + tail;
  }
}
