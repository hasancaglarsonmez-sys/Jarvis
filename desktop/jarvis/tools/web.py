"""Web araçları: arama (DuckDuckGo, yedek: Bing), sayfa okuma, hava durumu."""

from __future__ import annotations

import html
import re
from html.parser import HTMLParser
from urllib.parse import parse_qs, quote_plus, unquote, urlparse

import httpx

from .registry import tool

UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) "
      "Chrome/131.0 Safari/537.36")


def _clean(s: str) -> str:
    return html.unescape(re.sub(r"<[^>]+>", "", s)).strip()


def _ddg(query: str, n: int) -> list[dict]:
    r = httpx.post("https://html.duckduckgo.com/html/", data={"q": query, "kl": "tr-tr"},
                   headers={"User-Agent": UA}, timeout=15, follow_redirects=True)
    r.raise_for_status()
    out = []
    blocks = re.split(r'<div class="result results_links', r.text)[1:]
    for b in blocks:
        m = re.search(r'class="result__a"[^>]*href="([^"]+)"[^>]*>(.*?)</a>', b, re.S)
        if not m:
            continue
        href = html.unescape(m.group(1))
        if "uddg=" in href:
            href = unquote(parse_qs(urlparse(href).query).get("uddg", [href])[0])
        sn = re.search(r'class="result__snippet"[^>]*>(.*?)</a>', b, re.S)
        if "duckduckgo.com/y.js" in href:  # reklam
            continue
        out.append({"title": _clean(m.group(2)), "url": href,
                    "snippet": _clean(sn.group(1)) if sn else ""})
        if len(out) >= n:
            break
    return out


def _bing(query: str, n: int) -> list[dict]:
    r = httpx.get(f"https://www.bing.com/search?q={quote_plus(query)}&setlang=tr",
                  headers={"User-Agent": UA}, timeout=15, follow_redirects=True)
    out = []
    for b in re.findall(r'<li class="b_algo".*?</li>', r.text, re.S):
        m = re.search(r'<h2[^>]*><a[^>]*href="([^"]+)"[^>]*>(.*?)</a>', b, re.S)
        if not m:
            continue
        sn = re.search(r"<p[^>]*>(.*?)</p>", b, re.S)
        out.append({"title": _clean(m.group(2)), "url": html.unescape(m.group(1)),
                    "snippet": _clean(sn.group(1)) if sn else ""})
        if len(out) >= n:
            break
    return out


@tool("İnternette arama yapar ve sonuçları (başlık, adres, özet) döndürür. Güncel bilgi, "
      "dokümantasyon, kütüphane kullanımı, datasheet vb. için kullan.", category="web")
def web_search(query: str, max_results: int = 6) -> str:
    results = []
    for engine in (_ddg, _bing):
        try:
            results = engine(query, max_results)
        except Exception:
            results = []
        if results:
            break
    if not results:
        return "Sonuç bulunamadı (internet bağlantısını kontrol et)."
    return "\n\n".join(f"{i}. {r['title']}\n{r['url']}\n{r['snippet']}"
                       for i, r in enumerate(results, 1))


class _TextExtractor(HTMLParser):
    SKIP = {"script", "style", "noscript", "svg", "nav", "footer", "header", "form", "iframe"}
    BLOCK = {"p", "div", "br", "li", "h1", "h2", "h3", "h4", "h5", "tr", "section", "article",
             "pre", "table", "ul", "ol"}

    def __init__(self):
        super().__init__()
        self.parts: list[str] = []
        self.skip = 0
        self.title = ""
        self._in_title = False

    def handle_starttag(self, tag, attrs):
        if tag in self.SKIP:
            self.skip += 1
        if tag == "title":
            self._in_title = True
        if tag in self.BLOCK:
            self.parts.append("\n")
        if tag in ("h1", "h2", "h3"):
            self.parts.append("## ")

    def handle_endtag(self, tag):
        if tag in self.SKIP and self.skip:
            self.skip -= 1
        if tag == "title":
            self._in_title = False

    def handle_data(self, data):
        if self._in_title:
            self.title += data
        elif not self.skip:
            self.parts.append(data)


def metne(html: str) -> str:
    """Sayfanın okunan yazısı (betik, biçim ve boş satırlar atılır)"""
    p = _TextExtractor()
    p.feed(html)
    return re.sub(r"\n\s*\n+", "\n\n", re.sub(r"[ \t]+", " ", "".join(p.parts))).strip()


@tool("Bir web sayfasını indirip okunabilir metnini döndürür.", category="web")
def fetch_url(url: str, max_chars: int = 9000) -> str:
    r = httpx.get(url, headers={"User-Agent": UA, "Accept-Language": "tr,en;q=0.8"},
                  timeout=20, follow_redirects=True)
    ctype = r.headers.get("content-type", "")
    if "json" in ctype or "text/plain" in ctype:
        return r.text[:max_chars]
    p = _TextExtractor()
    p.feed(r.text)
    text = re.sub(r"[ \t]+", " ", "".join(p.parts))
    text = re.sub(r"\n\s*\n+", "\n\n", text).strip()
    return f"# {p.title.strip()}\n{r.url}\n\n{text[:max_chars]}"


@tool("Bir şehrin güncel hava durumu ve 3 günlük tahmini.", category="web")
def weather(city: str = "Istanbul") -> str:
    r = httpx.get(f"https://wttr.in/{quote_plus(city)}?format=j1&lang=tr",
                  headers={"User-Agent": "curl/8"}, timeout=15)
    d = r.json()
    cur = d["current_condition"][0]
    desc = (cur.get("lang_tr") or cur.get("weatherDesc") or [{"value": ""}])[0]["value"]
    lines = [f"{city}: {cur['temp_C']}°C (hissedilen {cur['FeelsLikeC']}°C), {desc}, "
             f"nem %{cur['humidity']}, rüzgar {cur['windspeedKmph']} km/s"]
    for day in d.get("weather", [])[:3]:
        lines.append(f"{day['date']}: {day['mintempC']}–{day['maxtempC']}°C")
    return "\n".join(lines)
