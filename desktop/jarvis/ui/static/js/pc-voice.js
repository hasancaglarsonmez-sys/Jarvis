// Bilgisayara doğrudan verilen sözler: "chrome'u sola al", "sesi kulaklığa ver", "karanlık moda geç"… Kurallar pc-rules.json'da; işi bilgisayar yapar
// (jarvis/tools/pc/soz.py aynı dosyayı kullanır). Burası yalnız sözün böyle bir komut olup olmadığını bulur: Dal basamakları ve sesli yardım için.
import { normText } from "./os-voice.js";

let RULES = null, READY = null, HELP = [], FIIL = new Set();
export const loadPC = () => (READY ||= fetch(new URL("./pc-rules.json", import.meta.url)).then((r) => r.json()).then(setPC).catch((e) => { READY = null; console.warn("PC komut kuralları yüklenemedi:", e); }));
export function setPC(d) {
  const exp = (s) => { for (let i = 0; i < 4; i++) s = s.replace(/\{([A-Z]+)\}/g, (m, k) => d.vars[k] ?? m); return s; };
  RULES = d.rules.map((r) => ({ ...r, rx: new RegExp(`^(?:${exp(r.re)})$`, "u") })); HELP = d.help; FIIL = new Set(d.fiil.split(" ")); return RULES;
}
/** Söylenebilecekler, gruplu: [[grup, [cümle…]]…] */
export const pcHelp = () => HELP;

const BIR = { bir: 1, iki: 2, üç: 3, dört: 4, beş: 5, altı: 6, yedi: 7, sekiz: 8, dokuz: 9 }, ON = { on: 10, yirmi: 20, otuz: 30, kırk: 40, elli: 50, altmış: 60, yetmiş: 70, seksen: 80, doksan: 90, yüz: 100 }, EK = { dörde: [4, "e"] };
for (const [k, v] of Object.entries({ ...BIR, ...ON })) if (k !== "bir" && k !== "on") for (const e of ["e", "a", "ye", "ya"]) EK[k + e] = [v, e];
const OLCU = new Set(["saniye", "sn", "dakika", "dk", "saat", "gün"]), SURE = new Set(["saat", "dakika", "dk"]);
/** Sayı sözcükleri rakam olur: "yüzde yirmi beş" → "yüzde 25", "bir buçuk saat" → "90 dakika", "ikiye" → "2ye" (soz.py rakam ile aynı) */
export function rakam(s) {
  const w = s.split(" "), out = [], ol = (x) => (x === "saat" ? "dakika" : "saniye"); let i = 0;
  while (i < w.length) {
    let top = 0, j = i, ek = "";
    while (j < w.length && !ek) { const [v, e] = EK[w[j]] || [ON[w[j]] || BIR[w[j]], ""]; if (v === undefined || (j > i && (v >= 100 || (v >= 10 && top % 100) || top % 10))) break; top += v; j++; ek = e; }
    const sonra = w[j] ?? "";
    if (j > i && !(j === i + 1 && (w[i] === "bir" || w[i] === "altı") && !OLCU.has(sonra) && sonra !== "buçuk")) {
      if (sonra === "buçuk" && SURE.has(w[j + 1])) { out.push(String(top * 60 + 30), ol(w[j + 1])); i = j + 2; continue; }
      out.push(top + ek); i = j; continue;
    }
    if ((w[i] === "yarım" || w[i] === "çeyrek") && SURE.has(w[i + 1])) { out.push(w[i] === "yarım" ? "30" : "15", ol(w[i + 1])); i += 2; continue; }
    if (/^\d+$/.test(w[i]) && w[i + 1] === "buçuk" && SURE.has(w[i + 2])) { out.push(String(+w[i] * 60 + 30), ol(w[i + 2])); i += 3; continue; }
    out.push(w[i++]);
  }
  return out.join(" ");
}
const KIP = /^(.+?)(?:y?[ıiuü]n(?:[ıiuü]z)?|y?[ae]l[ıi]m|y?[ıiuü]ver)$/u, RICA = /m[ae]n[ıi] (?:istiyorum|rica ediyorum|rica ederim)$/u, son = (s) => s.slice(s.lastIndexOf(" ") + 1);
/** Son sözcük emir kipine döner: "sesi kısalım" → "sesi kıs", "kaydeder misin" (sadeleşince "kayded") → "kaydet" */
export function emir(s) {
  const r = s.replace(RICA, ""); if (FIIL.has(son(r))) return r;
  const f = son(s), on = s.slice(0, s.length - f.length).trim(), m = KIP.exec(f); for (const k of m ? [f, m[1]] : [f]) { const v = [k, k.endsWith("d") ? k.slice(0, -1) + "t" : "", ...[..."aeıiuüy"].map((u) => k + u)].find((x) => FIIL.has(x)); if (v) return `${on} ${v}`.trim(); }
  return s;
}
const yalin = (text) => rakam(normText(text));
export const sadelestir = (text) => emir(yalin(text));

/** Sadeleşmiş parçanın söylendiği hâli: ham("chromeu", "Chrome'u sola al") → "Chrome'u" */
export function ham(parca, text) {
  const W = String(text).trim().split(/\s+/), n = W.map(yalin), q = parca;
  for (let i = 0; i < W.length; i++) for (let j = W.length; j > i; j--) if (n[i] && n[j - 1] && n.slice(i, j).filter(Boolean).join(" ") === q) return W.slice(i, j).join(" ");
  return parca;
}

const DURUM = { "system_display/dark_mode": "karanlik", "system_display/light_mode": "!karanlik", "system_display/night_light_on": "gece", "system_display/night_light_off": "!gece", "system_volume/mute": "sessiz", "system_volume/unmute": "!sessiz", "system_volume/mic_mute": "mikrofon", "system_volume/mic_unmute": "!mikrofon", "system_network/wifi_on": "wifi", "system_network/wifi_off": "!wifi" };
/** Sözün değiştirdiği durum: "karanlık moda geç" → "karanlik", "sesi aç" → "!sessiz" (tersi). Dal panelindeki anahtar gerçek hâliyle dursun diye */
export function pcDurum(soz) { const r = parsePC(soz), a = r && RULES[r.no].a; return a && !a.app ? DURUM[`${r.is}/${a.action}`] || "" : ""; }

/** Söz bir bilgisayar komutuysa { is: araç, no: kural sırası, g: yakalanan parçalar }, değilse null. has: { arka, pencere, uygulama, ses, … }(ad) → bool */
export function parsePC(text, has = {}) {
  if (!RULES) return null; const s = sadelestir(text); if (!s || s.length > 110) return null;
  for (let no = 0; no < RULES.length; no++) {
    const r = RULES[no], m = r.rx.exec(s); if (!m) continue; const g = m.slice(1).filter((x) => x !== undefined), kim = (k) => (k ? g[+k.slice(1) - 1] ?? "" : "");
    if ([r.need || []].flat().every((n) => { const [ne, k] = n.split(":"); return has[ne]?.(kim(k)); })) return { is: r.is, no, g };
  }
  return null;
}
