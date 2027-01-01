"""Açık duran Windows PowerShell. Her iş için yeni süreç açmak 0,5-1 sn sürer; açık kabukta aynı iş ~20 ms.
Kod ve metinler base64 ile gider: tırnak, Türkçe harf ya da başkasının yazdığı bir ad (Wi-Fi adı gibi) komutu bozamaz."""

from __future__ import annotations

import base64
import queue
import subprocess
import sys
import threading
import time

NO_WINDOW = 0x08000000 if sys.platform == "win32" else 0
BOS_SN = 600.0      # bu kadar kullanılmayınca kapanır (bellek boş yere tutulmasın)

# WinRT (Radyo, Medya, OCR) eşzamansız işlerini bekleyen yardımcı
HAZIRLIK = r"""
$global:ProgressPreference = 'SilentlyContinue'; $global:ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$global:AsTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
function global:Bekle($is, $tur) { $t = $global:AsTask.MakeGenericMethod($tur).Invoke($null, @($is)); if (-not $t.Wait(12000)) { throw 'zaman aşımı' }; $t.Result }
"""


class KabukHatasi(RuntimeError):
    pass


def tirnak(s: object) -> str:
    """Metni PowerShell ifadesine çevirir (içeriği ne olursa olsun güvenli)"""
    b = base64.b64encode(str(s).encode("utf-8")).decode("ascii")
    return f"([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('{b}')))"


class Kabuk:
    def __init__(self, exe: str = "powershell"):
        self.exe, self._p, self._q = exe, None, queue.Queue()
        self._kilit, self._n, self._son = threading.Lock(), 0, 0.0

    def _ac(self):
        self._p = subprocess.Popen([self.exe, "-NoLogo", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", "-"],
                                   stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, creationflags=NO_WINDOW)
        self._q = queue.Queue()
        threading.Thread(target=self._oku, args=(self._p, self._q), daemon=True, name="jarvis-kabuk").start()
        threading.Thread(target=self._nobet, args=(self._p,), daemon=True, name="jarvis-kabuk-nobet").start()
        self._yolla("[Console]::OutputEncoding = New-Object Text.UTF8Encoding $false")
        self._calis(HAZIRLIK, 30)

    @staticmethod
    def _oku(p, q):
        for ham in iter(p.stdout.readline, b""):
            q.put(ham.decode("utf-8", "replace").rstrip("\r\n"))
        q.put(None)

    def _nobet(self, p):
        while p.poll() is None:
            time.sleep(20)
            if time.time() - self._son > BOS_SN and self._kilit.acquire(blocking=False):
                try:
                    self._kapat(p)
                finally:
                    self._kilit.release()

    def _kapat(self, p=None):
        p = p or self._p
        if p is self._p:
            self._p = None
        if p is not None:
            try:
                p.kill()
            except OSError:
                pass

    def _yolla(self, satir: str):
        self._p.stdin.write((satir + "\n").encode("ascii"))
        self._p.stdin.flush()

    def _calis(self, kod: str, sure: float) -> str:
        self._n += 1
        son = f"##SON:{self._n}##"
        b = base64.b64encode(kod.encode("utf-8")).decode("ascii")
        self._yolla("try { . ([ScriptBlock]::Create([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('" + b + "')))) | Out-String -Stream -Width 4000 } "
                    "catch { '##HATA##' + $_.Exception.Message }; '" + son + "'")
        out, bit = [], time.time() + sure
        while True:
            try:
                s = self._q.get(timeout=max(.01, bit - time.time()))
            except queue.Empty:
                self._kapat()
                raise KabukHatasi("Windows zamanında yanıt vermedi") from None
            if s is None:
                self._kapat()
                raise KabukHatasi("PowerShell kapandı")
            if s == son:
                break
            if s.startswith("##HATA##"):
                hata = s[8:].strip()
                while self._q.get(timeout=5) not in (son, None):
                    pass
                raise KabukHatasi(hata)
            out.append(s)
        return "\n".join(out).strip()

    def calistir(self, kod: str, sure: float = 20.0) -> str:
        with self._kilit:
            self._son = time.time()
            if self._p is None or self._p.poll() is not None:
                self._ac()
            try:
                return self._calis(kod, sure)
            finally:
                self._son = time.time()

    def kapat(self):
        with self._kilit:
            self._kapat()


KABUK = Kabuk()
