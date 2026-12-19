@echo off
chcp 65001 >nul
title J.A.R.V.I.S. kurulum
cd /d "%~dp0"
where py >nul 2>nul
if errorlevel 1 (
  echo Python 3.11 veya ustu gerekli: https://www.python.org/downloads/  ^(kurarken "Add to PATH" isaretleyin^)
  pause
  exit /b 1
)
if not exist .venv py -3 -m venv .venv
call .venv\Scripts\python -m pip install --upgrade pip
call .venv\Scripts\python -m pip install -r requirements.txt
if errorlevel 1 (
  echo Paketler kurulamadi. Hata mesajini kontrol edin.
  pause
  exit /b 1
)
echo.
echo Kurulum tamam. Jarvis'i baslatmak icin run.bat dosyasini calistirin.
echo Ilk acilista Ayarlar'dan Gemini anahtarinizi girin: https://aistudio.google.com/apikey
pause
