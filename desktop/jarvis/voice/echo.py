"""Yankı koruması: Jarvis'in hoparlörden çıkan kendi sesini kullanıcı sesi sanmaması için.

Katmanlar:
1. EchoGate (ses seviyesi): Jarvis konuşurken ve sustuktan sonraki kısa kuyrukta mikrofon sesi
   ancak hoparlörden beklenen yankıdan belirgin şekilde yüksekse (kullanıcı araya giriyorsa)
   geçirilir. Hoparlör→mikrofon geçiş oranı konuşma sırasında öğrenilir.
   vad=True ise (Canlı Mod) Jarvis susarken de yalnızca konuşma geçer: ortam gürültüsü, uzaktaki
   TV/konuşmalar sunucuya gitmez (yerine sessizlik gönderilir) — "hayali" cümleler duyulmasın.
2. is_echo (metin): Tanınan cümle Jarvis'in az önce söylediklerinin tekrarıysa yok sayılır.
3. is_hallucination (metin): Konuşma tanımanın gürültüde uydurduğu kalıp cümleler ("Altyazı M.K.",
   "İzlediğiniz için teşekkürler"…) yok sayılır.

Aynı kurallar arayüzde js/echo.js içinde de var (telefon ve tarayıcı Canlı Modu)."""

from __future__ import annotations

import collections
import re
import time
import unicodedata
from typing import Iterable, Optional

TAIL_S = 0.7          # konuşma bittikten sonra yankı/oda yansıması için bekleme
OPEN_CHUNKS = 2       # araya girme için art arda gereken yüksek parça sayısı
OPEN_CHUNKS_PLAYING = 3  # Jarvis konuşurken araya girme: biraz daha uzun (≈0,3 sn) kanıt
ECHO_CORR = 0.8       # mikrofon zarfı hoparlörünkini bu kadar izliyorsa duyulan Jarvis'in kendi sesidir
COUPLING_UP = 0.25    # yankı oranı yükselince hızlı öğren (yoksa ilk cümlelerde kendini keserdi)
COUPLING_DOWN = 0.05
SOFT_CHUNKS = 4       # kısık ama SÜREN ve inip çıkan ses (≈0,4 sn) de konuşma sayılır
SOFT_SWING = 1.35     # konuşmada heceler seviyeyi oynatır; fan/klima uğultusu düz kalır
HANGOVER_S = 0.8      # kullanıcı konuşmaya başlayınca kapının açık kalma süresi
PREROLL = 5           # açılınca baştaki kaybolmasın diye geri verilen parça sayısı
VAD_HANGOVER_S = 1.2  # konuşma kapısı: sözler arası duraklamalarda kapanmasın
AEC_TAIL_S = 0.4      # yankı engelleyici (kulaklık/telefon) iyi çalışıyorsa kısa kuyruk yeter
MIN_SPEECH = 380.0    # konuşma sayılacak en düşük seviye (int16 RMS)
OLD_MIN_SPEECH = 520.0  # v1.4.0 varsayılanı (kayıtlı ayarlarda görülürse yenisine çevrilir)
SENSITIVITY = {"high": 0.6, "normal": 1.0, "low": 1.6}


class EchoGate:
    """Parça parça (ör. 80–100 ms) mikrofon sesi için geçir/geçirme kararı verir.

    feed(mic_rms, out_rms, playing, now) → bu parça (ve gerekirse ön tampon) gönderilsin mi.
    out_rms: o anda hoparlöre giden sesin seviyesi (bilinmiyorsa 0).
    """

    def __init__(self, min_barge: float = 1500.0, ratio: float = 2.2, tail_s: float = TAIL_S,
                 vad: bool = False, min_speech: float = MIN_SPEECH, sensitivity: str = "normal",
                 coupling: Optional[float] = None):
        self.vad = vad
        self.min_speech = min_speech * SENSITIVITY.get(str(sensitivity), 1.0)
        self._soft = 0
        self._lv: collections.deque = collections.deque(maxlen=SOFT_CHUNKS)
        self.just_opened = False
        self.min_barge = min_barge
        self.ratio = ratio
        self.tail_s = tail_s
        self.floor = 150.0                 # ortam gürültüsü
        # mikrofon/hoparlör yankı oranı (öğrenilir; önceki oturumdan devralınabilir)
        self.coupling = min(3.0, max(0.02, coupling)) if coupling else 0.35
        self._pairs: collections.deque = collections.deque(maxlen=10)   # (mikrofon, hoparlör)
        self.echo = 0.0                    # konuşma sırasında ölçülen yankı seviyesi
        self.last_play = -1e9
        self._out_hist: collections.deque = collections.deque(maxlen=6)
        self._hot = 0
        self.open_until = 0.0
        self.pre: collections.deque = collections.deque(maxlen=PREROLL)

    def tail(self) -> float:
        """Yankı engelleyici Jarvis'in sesini zaten siliyorsa kuyruğu kısalt (hemen cevap verilebilsin)."""
        if self.coupling < 0.12 and self.echo < self.floor * 2:
            return min(self.tail_s, AEC_TAIL_S)
        return self.tail_s

    def guarded(self, now: Optional[float] = None) -> bool:
        """Jarvis konuşuyor ya da kuyruk süresi dolmadı mı?"""
        now = time.time() if now is None else now
        return now - self.last_play < self.tail()

    def speech_threshold(self) -> float:
        return max(self.min_speech, self.floor * 3.0)

    def soft_threshold(self) -> float:
        return max(self.speech_threshold() * 0.55, self.floor * 2.5)

    def is_open(self, now: Optional[float] = None) -> bool:
        now = time.time() if now is None else now
        return now < self.open_until

    def penalize(self):
        """Metin filtresi kendi sesini yakaladı: kapı yankıyı kaçırmış demektir — oranı yükselt."""
        self.coupling = min(3.0, max(self.coupling * 1.6, 0.6))
        self.echo = max(self.echo, self.floor * 4)

    def _learn(self, mic_rms: float):
        out = max(self._out_hist) if self._out_hist else 0.0
        if out > 300:
            c = min(3.0, max(0.02, mic_rms / out))
            a = COUPLING_UP if c > self.coupling else COUPLING_DOWN
            self.coupling = (1 - a) * self.coupling + a * c

    def echo_like(self) -> bool:
        """Mikrofon seviyesi hoparlörün inip çıkışını (0–2 parça gecikmeyle) izliyor mu? Kullanıcı
        Jarvis'in üstüne konuşunca zarf bozulur; yalnız yankıysa ikisi birlikte oynar."""
        if len(self._pairs) < 6:
            return False
        mic = [m for m, _ in self._pairs]
        out = [o for _, o in self._pairs]
        if max(out) < 300 or mic[-1] > 4.0 * max(self.coupling, 0.35) * max(out):
            return False
        return max(_corr(mic[lag:], out[:len(out) - lag]) for lag in range(3)) >= ECHO_CORR

    def threshold(self) -> float:
        out = max(self._out_hist) if self._out_hist else 0.0
        expected = max(self.echo, self.coupling * out)
        return max(self.min_barge, self.floor * 4.0, expected * self.ratio + self.floor)

    def feed(self, mic_rms: float, out_rms: float = 0.0, playing: bool = False,
             now: Optional[float] = None) -> bool:
        now = time.time() if now is None else now
        self.just_opened = False
        if playing:
            self.last_play = now
            self._out_hist.append(out_rms)
            self._pairs.append((mic_rms, out_rms))
        elif not self.guarded(now):
            self._out_hist.clear()
            self._pairs.clear()
        if not self.guarded(now):
            self.echo *= 0.9
            if not self.vad:
                # serbest: ortam gürültüsünü öğren, her şeyi geçir
                self.floor = 0.97 * self.floor + 0.03 * min(mic_rms, self.floor * 3 + 50)
                self._hot = 0
                return True
            # konuşma kapısı: yalnızca ortam gürültüsünden belirgin yüksek ses (kısa ve yüksek ya da
            # kısık ama süren) geçer
            th, soft = self.speech_threshold(), self.soft_threshold()
            if now < self.open_until:
                if mic_rms > soft * 0.8:
                    self.open_until = now + VAD_HANGOVER_S
                return True
            if mic_rms > th:
                self._hot += 1
                self._soft += 1
            elif mic_rms > soft:
                self._hot = 0
                self._soft += 1
            else:
                self._hot = self._soft = 0
            self._lv.append(mic_rms)
            swing = max(self._lv) / max(1.0, min(self._lv))
            if self._hot >= OPEN_CHUNKS or (self._soft >= SOFT_CHUNKS and swing >= SOFT_SWING):
                self._hot = self._soft = 0
                self._lv.clear()
                self.open_until = now + VAD_HANGOVER_S
                self.just_opened = True
                return True
            if mic_rms > th:
                return False
            # düz uğultu tabana katılır (eşik onun üstüne çıkar)
            self.floor = 0.97 * self.floor + 0.03 * min(mic_rms, self.floor * 3 + 50)
            return False
        self._soft = 0
        if now < self.open_until:
            # kullanıcı konuşuyor: sürdükçe açık tut
            if mic_rms > self.threshold() * 0.6:
                self.open_until = now + HANGOVER_S
            return True
        th = self.threshold()
        if mic_rms > th and playing and self.echo_like():
            # eşiği aşan ama hoparlörü birebir izleyen ses: yankı (oran düşük tahmin edilmiş)
            self._hot = 0
            self._learn(mic_rms)
            return False
        if mic_rms > th:
            self._hot += 1
            if self._hot >= (OPEN_CHUNKS_PLAYING if playing else OPEN_CHUNKS):
                self._hot = 0
                self.open_until = now + HANGOVER_S
                self.just_opened = True
                return True
        else:
            self._hot = 0
            # kapı kapalıyken duyulan ses yankıdır: oranı öğren
            if playing:
                self.echo = 0.9 * self.echo + 0.1 * mic_rms if self.echo else mic_rms
                self._learn(mic_rms)
        return False

    def process(self, chunk, mic_rms: float, out_rms: float = 0.0, playing: bool = False,
                now: Optional[float] = None) -> list:
        """feed() + ön tampon: gönderilecek parçaların listesi (boşsa bu parça yerine sessizlik
        gönderilmeli). Konuşma/araya girme kapıyı yeni açtıysa, kapalıyken bekletilen son birkaç
        parça da (sözün başı) önce gönderilir; aksi hâlde ön tampon atılır (içinde yankı kalmasın)."""
        now = time.time() if now is None else now
        if not self.feed(mic_rms, out_rms, playing, now):
            self.pre.append(chunk)
            return []
        if self.just_opened:
            out = list(self.pre) + [chunk]
            self.pre.clear()
            return out
        self.pre.clear()
        return [chunk]


def _corr(a: list, b: list) -> float:
    n = min(len(a), len(b))
    if n < 4:
        return 0.0
    a, b = a[-n:], b[-n:]
    ma, mb = sum(a) / n, sum(b) / n
    va = sum((x - ma) ** 2 for x in a)
    vb = sum((y - mb) ** 2 for y in b)
    if va <= 1e-9 or vb <= (0.15 * mb) ** 2 * n:   # hoparlör düz: karar verilemez
        return 0.0
    return sum((x - ma) * (y - mb) for x, y in zip(a, b)) / (va * vb) ** 0.5


# ------------------------------------------------------------------- metin
_TR = str.maketrans({"İ": "i", "I": "ı", "Â": "a", "â": "a", "Î": "i", "î": "i", "Û": "u", "û": "u"})


def normalize(text: str) -> list[str]:
    t = unicodedata.normalize("NFKC", str(text or "")).translate(_TR).lower()
    t = re.sub(r"[^\w\s]", " ", t)
    return [w for w in t.split() if w]


def _bigrams(words: list[str]) -> set[tuple[str, str]]:
    return {(a, b) for a, b in zip(words, words[1:])}


def is_echo(heard: str, recent: Iterable[str], during_playback: bool = False) -> bool:
    """heard, Jarvis'in az önce söylediklerinin (recent) tekrarı mı?

    during_playback: ses Jarvis konuşurken ya da hemen ardından (yankı kuyruğunda) duyuldu.
    - Bu durumda 3+ kelimede kelime ikililerinin %60'ı Jarvis'in sözlerinde geçiyorsa yankıdır;
      1-2 kelimelik sözler (ör. "tamam") yalnızca son cümlesinde aynen geçiyorsa yankı sayılır.
    - Sessizlikte duyulan söz ancak Jarvis'in uzun bir cümlesinin neredeyse aynısıysa (5+ kelime,
      %85) yankı sayılır; kullanıcının Jarvis'in sözlerini içeren soruları ("İstanbul'da 12 derece
      mi?") kaybolmasın."""
    h = normalize(heard)
    if not h:
        return False
    spoken = [normalize(r) for r in recent if r]
    if not spoken:
        return False
    if len(h) >= 3:
        hb = _bigrams(h)
        rb: set = set()
        for s in spoken:
            rb |= _bigrams(s)
        share = len(hb & rb) / len(hb)
        if during_playback:
            return share >= 0.6
        return len(h) >= 5 and share >= 0.85
    if not during_playback:
        return False
    last = " ".join(spoken[-1])
    return f" {' '.join(h)} " in f" {last} "


_HALLU = re.compile(
    r"^(altyaz[ıi]\s*(m\.?\s*k\.?)?|altyaz[ıi].*(taraf[ıi]ndan|yap[ıi]ld[ıi])|izledi[ğg]iniz i[çc]in te[şs]ekk[üu]r\w*|"
    r"abone ol\w*|kanal[ıi]ma abone\w*|(beğenmeyi|like).*unutmay\w*|te[şs]ekk[üu]rler herkese|"
    r"m[üu]zik|alk[ıi][şs]|g[üu]l[üu][şs]me|sessizlik|thank you( for watching)?|thanks for watching|"
    r"subtitles? by.*|please subscribe.*|you|bye\.?)$", re.I)


def is_hallucination(text: str, prompt: str = "") -> bool:
    """Konuşma tanımanın sessizlik/gürültüde uydurduğu kalıp cümle mi? (ör. "Altyazı M.K.")"""
    t = unicodedata.normalize("NFKC", str(text or "")).translate(_TR).lower()
    t = re.sub(r"[\[\]()♪*.…!,]+", " ", t).strip()
    t = re.sub(r"\s+", " ", t)
    if not t or not re.search(r"\w", t):
        return True
    if _HALLU.match(t):
        return True
    if prompt:
        # tanıyıcıya verilen ipucu cümlesinin kendisi geri geldiyse
        pw, tw = set(normalize(prompt)), normalize(t)
        if tw and sum(w in pw for w in tw) / len(tw) >= 0.8 and len(tw) >= 2:
            return True
    return False


class SpokenLog:
    """Son ~45 sn'de seslendirilen cümleler (metin yankı filtresi için)."""

    def __init__(self, keep_s: float = 45.0):
        self.keep_s = keep_s
        self.items: collections.deque = collections.deque(maxlen=60)

    def add(self, text: str, now: Optional[float] = None):
        if text and text.strip():
            self.items.append(((time.time() if now is None else now), text))

    def recent(self, now: Optional[float] = None) -> list[str]:
        now = time.time() if now is None else now
        while self.items and now - self.items[0][0] > self.keep_s:
            self.items.popleft()
        return [t for _, t in self.items]
