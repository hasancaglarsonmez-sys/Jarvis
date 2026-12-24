"""Web otomasyonu (Playwright + kullanıcının Edge/Chrome'u, kalıcı profil).

Sayfadaki etkileşimli öğeler numaralandırılır; model numarayla tıklar/yazar. DOM seviyesinde
çalıştığı için piksel tabanlı kontrole göre çok daha hızlı ve güvenilirdir."""

from __future__ import annotations

import asyncio
import logging
import os
from typing import Literal, Optional

from ..config import data_dir
from .registry import ToolResult, tool

log = logging.getLogger("jarvis.browser")

_SNAPSHOT_JS = r"""
() => {
  const sel = 'a[href], button, input:not([type=hidden]), textarea, select, summary, ' +
    '[role=button], [role=link], [role=tab], [role=menuitem], [role=checkbox], [role=radio], ' +
    '[role=option], [role=switch], [role=combobox], [role=searchbox], [role=textbox], ' +
    '[contenteditable=""], [contenteditable=true], [onclick], [tabindex]:not([tabindex="-1"])';
  document.querySelectorAll('[data-jid]').forEach(e => e.removeAttribute('data-jid'));
  const out = []; let id = 0; const seen = new Set();
  for (const el of document.querySelectorAll(sel)) {
    if (seen.has(el)) continue; seen.add(el);
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) continue;
    if (r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth) continue;
    const st = getComputedStyle(el);
    if (st.visibility === 'hidden' || st.display === 'none' || st.opacity === '0') continue;
    id++; el.setAttribute('data-jid', String(id));
    let label = (el.getAttribute('aria-label') || el.innerText || el.value ||
                 el.getAttribute('placeholder') || el.title || el.getAttribute('alt') ||
                 el.getAttribute('name') || '').trim().replace(/\s+/g, ' ');
    if (label.length > 80) label = label.slice(0, 77) + '…';
    out.push({id, tag: el.tagName.toLowerCase(), type: el.getAttribute('type') || '',
      role: el.getAttribute('role') || '', label,
      href: el.tagName === 'A' ? (el.getAttribute('href') || '').slice(0, 90) : '',
      value: (['INPUT','TEXTAREA','SELECT'].includes(el.tagName) && el.type !== 'password')
              ? String(el.value || '').slice(0, 60) : '',
      checked: !!el.checked, disabled: !!el.disabled});
    if (out.length >= 220) break;
  }
  return {url: location.href, title: document.title, items: out,
          scrollY: Math.round(scrollY), height: document.documentElement.scrollHeight,
          vh: innerHeight};
}
"""


class _Browser:
    def __init__(self):
        self.pw = None
        self.ctx = None
        self.page = None
        self.channel = "msedge"
        self.lock = asyncio.Lock()

    async def ensure(self):
        if self.ctx is not None:
            try:
                if self.page is None or self.page.is_closed():
                    pages = self.ctx.pages
                    self.page = pages[-1] if pages else await self.ctx.new_page()
                return self.page
            except Exception:
                self.ctx = None
        from playwright.async_api import async_playwright  # type: ignore
        if self.pw is None:
            self.pw = await async_playwright().start()
        profile = data_dir() / "browser-profile"
        last_err = None
        # JARVIS_BROWSER_EXE: başka bir Chromium tabanlı tarayıcı (Brave, Opera, taşınabilir Chrome…)
        exe = os.environ.get("JARVIS_BROWSER_EXE", "").strip()
        headless = os.environ.get("JARVIS_BROWSER_HEADLESS") == "1"
        for channel in ((f"exe:{exe}",) if exe else ()) + (self.channel, "chrome", "msedge", None):
            try:
                kw = dict(user_data_dir=str(profile), headless=headless, no_viewport=not headless,
                          args=["--start-maximized"])
                if channel and channel.startswith("exe:"):
                    kw["executable_path"] = channel[4:]
                elif channel:
                    kw["channel"] = channel
                self.ctx = await self.pw.chromium.launch_persistent_context(**kw)
                break
            except Exception as e:
                last_err = e
                continue
        if self.ctx is None:
            raise RuntimeError(f"Tarayıcı başlatılamadı: {last_err}")
        self.page = self.ctx.pages[0] if self.ctx.pages else await self.ctx.new_page()
        return self.page


_B = _Browser()


def configure(cfg):
    _B.channel = cfg.computer.browser_channel or "msedge"


async def _snapshot(page, limit_text: int = 0) -> str:
    try:
        await page.wait_for_load_state("domcontentloaded", timeout=8000)
    except Exception:
        pass
    data = await page.evaluate(_SNAPSHOT_JS)
    lines = [f"Sayfa: {data['title']}", f"URL: {data['url']}",
             f"Kaydırma: {data['scrollY']}/{max(0, data['height'] - data['vh'])}",
             "Öğeler:"]
    for it in data["items"]:
        kind = it["tag"] + (f":{it['type']}" if it["type"] else "") + \
            (f"[{it['role']}]" if it["role"] else "")
        s = f"[{it['id']}] {kind} \"{it['label']}\""
        if it["value"]:
            s += f' value="{it["value"]}"'
        if it["href"]:
            s += f" -> {it['href']}"
        if it["checked"]:
            s += " [işaretli]"
        if it["disabled"]:
            s += " [pasif]"
        lines.append(s)
    if limit_text:
        try:
            txt = await page.inner_text("body", timeout=4000)
            lines.append("\n--- Sayfa metni ---\n" + txt[:limit_text])
        except Exception:
            pass
    return "\n".join(lines)


def _loc(page, eid: int):
    return page.locator(f'[data-jid="{int(eid)}"]').first


async def _after(page) -> str:
    await asyncio.sleep(0.4)
    try:
        await page.wait_for_load_state("domcontentloaded", timeout=6000)
    except Exception:
        pass
    return await _snapshot(page)


CAT = "browser"


@tool("Jarvis'in otomasyon tarayıcısında bir adres açar ve sayfadaki numaralı öğeleri döndürür. "
      "Giriş yapılan oturumlar profilde saklanır.", category=CAT, thread="loop")
async def browser_open(url: str, new_tab: bool = False) -> str:
    async with _B.lock:
        page = await _B.ensure()
        if new_tab:
            page = await _B.ctx.new_page()
            _B.page = page
        if "://" not in url:
            url = "https://" + url
        await page.goto(url, wait_until="domcontentloaded", timeout=30000)
        await page.bring_to_front()
        return await _snapshot(page)


@tool("Otomasyon tarayıcısındaki sayfanın numaralı öğelerini (ve istenirse metnini) verir.",
      category=CAT, thread="loop")
async def browser_snapshot(include_text: bool = False) -> str:
    async with _B.lock:
        page = await _B.ensure()
        return await _snapshot(page, 6000 if include_text else 0)


@tool("Tarayıcıda numaralı öğeye tıklar.", category=CAT, thread="loop")
async def browser_click(id: int, double: bool = False) -> str:
    async with _B.lock:
        page = await _B.ensure()
        loc = _loc(page, id)
        if double:
            await loc.dblclick(timeout=8000)
        else:
            await loc.click(timeout=8000)
        return await _after(page)


@tool("Tarayıcıda numaralı alana metin yazar (submit=True ise Enter'a basar).",
      category=CAT, thread="loop")
async def browser_type(id: int, text: str, submit: bool = False, clear: bool = True) -> str:
    async with _B.lock:
        page = await _B.ensure()
        loc = _loc(page, id)
        try:
            if clear:
                await loc.fill(text, timeout=8000)
            else:
                await loc.click(timeout=5000)
                await page.keyboard.type(text, delay=10)
        except Exception:
            await loc.click(timeout=5000)
            await page.keyboard.type(text, delay=10)
        if submit:
            await page.keyboard.press("Enter")
        return await _after(page)


@tool("Tarayıcıda açılır listeden (select) seçim yapar.", category=CAT, thread="loop")
async def browser_select(id: int, option: str) -> str:
    async with _B.lock:
        page = await _B.ensure()
        loc = _loc(page, id)
        try:
            await loc.select_option(label=option, timeout=6000)
        except Exception:
            await loc.select_option(value=option, timeout=6000)
        return await _after(page)


@tool("Tarayıcıda tuş gönderir (Playwright adlarıyla: Enter, Escape, Tab, Control+L, "
      "ArrowDown...).", category=CAT, thread="loop")
async def browser_press(keys: str) -> str:
    async with _B.lock:
        page = await _B.ensure()
        await page.keyboard.press(keys)
        return await _after(page)


@tool("Tarayıcı sayfasını kaydırır.", category=CAT, thread="loop")
async def browser_scroll(direction: Literal["down", "up"] = "down", pages: float = 1.0) -> str:
    async with _B.lock:
        page = await _B.ensure()
        vh = await page.evaluate("innerHeight")
        await page.mouse.wheel(0, (1 if direction == "down" else -1) * vh * pages * 0.85)
        return await _after(page)


@tool("Tarayıcıda geri/ileri/yenile.", category=CAT, thread="loop")
async def browser_nav(action: Literal["back", "forward", "reload"] = "back") -> str:
    async with _B.lock:
        page = await _B.ensure()
        await {"back": page.go_back, "forward": page.go_forward,
               "reload": page.reload}[action](timeout=15000)
        return await _after(page)


@tool("Tarayıcıdaki sayfanın metnini okur (makale, sonuç, fiyat vb.).", category=CAT,
      thread="loop")
async def browser_read(max_chars: int = 9000) -> str:
    async with _B.lock:
        page = await _B.ensure()
        txt = await page.inner_text("body", timeout=8000)
        return f"{await page.title()}\n{page.url}\n\n{txt[:max_chars]}"


@tool("Tarayıcı sekmeleri: list, new (url ile), switch (index), close (index).",
      category=CAT, thread="loop")
async def browser_tabs(action: Literal["list", "new", "switch", "close"] = "list",
                       index: int = 0, url: str = "") -> str:
    async with _B.lock:
        await _B.ensure()
        pages = _B.ctx.pages
        if action == "new":
            p = await _B.ctx.new_page()
            _B.page = p
            if url:
                await p.goto(url if "://" in url else "https://" + url)
            return await _snapshot(p)
        if action == "switch" and 0 <= index < len(pages):
            _B.page = pages[index]
            await _B.page.bring_to_front()
            return await _snapshot(_B.page)
        if action == "close" and 0 <= index < len(pages):
            await pages[index].close()
        pages = _B.ctx.pages
        return "\n".join(f"{i}: {await p.title()} — {p.url}" + (" [aktif]" if p == _B.page else "")
                         for i, p in enumerate(pages))


@tool("Otomasyon tarayıcısının ekran görüntüsünü alır.", category=CAT, thread="loop")
async def browser_screenshot() -> ToolResult:
    from ..llm.types import ImagePart
    async with _B.lock:
        page = await _B.ensure()
        data = await page.screenshot(type="jpeg", quality=70)
        return ToolResult(text=f"{await page.title()} ({page.url})",
                          images=[ImagePart(data, "image/jpeg")])
