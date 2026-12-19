# J.A.R.V.I.S. — kişisel yapay zekâ asistanı

Holografik arayüzlü, sesle ve yazıyla çalışan bir asistan. Bilgisayarı sizin yerinize kullanır, kod yazıp çalıştırır, Arduino / ESP32 / Raspberry Pi projeleri hazırlar. **Gemini**, **Abacus.AI RouteLLM** ve **FreeLLMAPI** ile çalışır; biri yanıt vermezse sıradakine geçer.

| Parça | Nerede çalışır | Ne yapar |
|---|---|---|
| **Jarvis (Windows)** — `desktop/` | Windows 10/11 bilgisayar | PC kontrolü (fare/klavye gerekmeden), Canlı Mod, ses, kod, Arduino derleme/yükleme, dosyalar |
| **Jarvis uygulaması (iPhone/iPad)** — `desktop/jarvis/ui/static/` | Safari'den ana ekrana eklenen web uygulaması (PWA) | PC **yokken** kendi başına çalışır; PC açıkken onu uzaktan yönetir |
| **Pi Agent** — `pi-agent/` | Raspberry Pi | Komut, Python, GPIO, kamera (Jarvis'in Pi'yi yönetmesi için) |

---

## Neler yapabilir?

- **PC kontrolü:** “Spotify'ı aç ve Daft Punk çal”, “İndirilenler'deki PDF'leri Belgeler'e taşı”, “Excel'de B sütununu topla”. Jarvis ekranı görür, Windows'un erişilebilirlik ağacından (UI Automation) düğmeleri tanır, gerekirse fare ve klavyeyi kendisi kullanır.
- **Canlı Mod** (Gemini Live): Jarvis ekranınızı **canlı** görür ve sizi **sürekli** dinler. Konuşurken sözünü kesebilirsiniz. İşleri adım adım yapar.
- **Adım adım çalışma:** 3 adımdan uzun işlerde önce bir **görev planı** gösterir ve her adımı işaretler. **Adım onayı** açıksa PC'de her eylemden önce “yapayım mı?” diye sorar.
- **Kod:** Programı yazar, çalıştırır, hatayı düzeltir (Python, JS, C++ …), dosyaları proje klasörüne kaydeder.
- **Arduino / ESP32 / Pico:** Kodu, **Wokwi** simülasyon şemasını, SVG bağlantı şemasını, malzeme listesini ve README'yi oluşturur. PC'de `arduino-cli` ile derleyip karta yükler, seri monitörü okur.
- **Raspberry Pi:** Komut ve Python çalıştırır, GPIO (LED, servo, PWM) sürer, kameradan fotoğraf çeker.
- **Diğer:** Google ile güncel arama, web sayfası okuma, hava durumu, hatırlatma, hafıza (“adımı hatırla”).

---

## 1. Windows kurulumu

### A) Hazır Jarvis.exe (önerilen)
1. GitHub'da bu deponun **Actions** sekmesi → son başarılı **CI** çalışması → **Jarvis-Windows** dosyasını indirin.
2. Zip'i açın, `Jarvis/Jarvis.exe`'yi çalıştırın. (Windows SmartScreen uyarırsa: *Ek bilgi → Yine de çalıştır*.)

### B) Kaynaktan
1. [Python 3.11+](https://www.python.org/downloads/) kurun (“Add python.exe to PATH” işaretli).
2. `desktop\install.bat` → kurulum, `desktop\run.bat` → başlat.

### İlk ayarlar
Sağ üstteki **⚙ Ayarlar** → *Yapay zekâ*:

| Sağlayıcı | Anahtar | Not |
|---|---|---|
| **Gemini** | [aistudio.google.com/apikey](https://aistudio.google.com/apikey) (ücretsiz) | Canlı Mod ve Google araması için gerekli |
| **Abacus.AI RouteLLM** | [routellm.abacus.ai](https://routellm.abacus.ai) | Base URL `https://routellm.abacus.ai/v1`, model `route-llm` |
| **FreeLLMAPI** | Kendi [FreeLLMAPI](https://github.com/tashfeenahmed/freellmapi) sunucunuz | Base URL ör. `http://localhost:3001/v1`, model `auto` |

“Test et” ile anahtarı deneyin. Sıra alanı hangi sağlayıcının önce deneneceğini belirler.

### Kısayollar
| Tuş | İşlev |
|---|---|
| “Jarvis” deyin / **Ctrl+Alt+J** | Dinle (bas-konuş) |
| **Ctrl+Alt+L** | Canlı Mod aç/kapat |
| **Ctrl+Alt+X** | Durdur (konuşmayı ve görevi) |
| **Ctrl+Alt+H** | Pencereyi göster |

**Canlı Mod ipucu:** Kulaklık kullanırsanız en hızlı ve doğal sohbeti alırsınız (Ayarlar → Canlı Mod → Ses çıkışı: Kulaklık). Hoparlörde Jarvis kendi sesini duymasın diye konuşurken yüksek sesle araya girmeniz gerekir. “Canlı modu kapat” demeniz yeterli.

---

## 2. iPhone / iPad uygulaması (PC'ye bağlamadan kurulur)

Uygulama App Store'dan değil, **Safari'den** kurulur; kablo, Mac veya Xcode gerekmez.

1. Uygulama adresini Safari'de açın (aşağıdaki “Yayınlama”ya bakın), ör. `https://KULLANICI.github.io/jarvis/`.
2. **Paylaş** → **Ana Ekrana Ekle**. Jarvis tam ekran bir uygulama olarak açılır, internet yokken de arayüz yüklenir.
3. ⚙ Ayarlar → Gemini anahtarını girin. Artık PC olmadan sohbet, kod, Arduino projesi, web araması, Raspberry Pi ve **Canlı Mod** (sürekli sesli sohbet, isterseniz kamera ile) çalışır.

### PC'ye bağlanma
1. PC'de Jarvis → **⇄** düğmesi 6 haneli kodu ve adresi gösterir.
2. Telefonda **⇄** → PC adresi + kod → *Eşleştir*.
3. Bağlıyken: mesajlar PC'deki Jarvis'e gider. **EKRAN** sekmesinde PC ekranı canlı görünür; dokunmak tıklar, basılı tutmak sağ tıklar, iki parmak kaydırır. **CANLI** düğmesi telefondan konuşurken PC'yi yönetmenizi sağlar: Jarvis PC ekranını görür ve PC araçlarını kullanır. PC kapanırsa uygulama kendiliğinden telefonda çalışmaya devam eder.

**Neden Tailscale?** Ana ekrandaki uygulama HTTPS ile açılır. Tarayıcılar HTTPS sayfanın `http://192.168…` adreslerine erişmesine izin vermez. Bu yüzden:
- PC'ye ve telefona ücretsiz [Tailscale](https://tailscale.com/download) kurun (aynı hesap).
- PC'de ⇄ → **Tailscale ile HTTPS aç**. Çıkan `https://pc-adi.….ts.net` adresini telefonda kullanın. Bu adres evde de dışarıda da çalışır.

### Yayınlama (uygulama adresi)
Uygulama dosyaları `desktop/jarvis/ui/static/` klasöründedir; `.github/workflows/pages.yml` bunları GitHub Pages'e yükler:
1. Depo **Settings → Pages → Source: GitHub Actions**.
2. Değişikliği `main` dalına alın veya *Actions → PWA (GitHub Pages) → Run workflow*.

> ⚠️ Ücretsiz GitHub planında Pages yalnızca **herkese açık** depolarda çalışır. Depo özelse ya herkese açık yapın (API anahtarları depoda değil, cihazda saklanır) ya da GitHub Pro kullanın. Alternatif: klasörü Netlify / Cloudflare Pages'e sürükleyip bırakın.

---

## 3. Raspberry Pi

```bash
# Pi üzerinde:
curl -fsSL https://raw.githubusercontent.com/KULLANICI/jarvis/main/pi-agent/install.sh | bash
# veya depoyu kopyalayıp: bash pi-agent/install.sh
```
Kurulum sonunda adres ve **token** yazılır. Bunları Jarvis → Ayarlar → Raspberry Pi bölümüne girin. Telefon uygulaması HTTPS olduğu için telefondan doğrudan erişimde Pi'de de `tailscale serve 8770` kullanın; PC bağlıysa Pi'ye PC üzerinden erişilir.

## 4. Arduino
PC'ye [arduino-cli](https://arduino.github.io/arduino-cli/latest/installation/) kurun (veya Jarvis'e “arduino-cli'yi kur” deyin). “Arduino Uno ile park sensörü yap ve karta yükle” dediğinizde Jarvis kodu ve şemayı hazırlar, kartı bulur, derler ve yükler. Şemaları **⌬ Projeler**'den görüp ZIP olarak indirebilir, *WOKWI ↗* ile tarayıcıda simüle edebilirsiniz.

---

## Güvenlik
- Silme, kapatma, ödeme, mesaj gönderme ve tehlikeli sistem komutları gibi geri alınamaz adımlarda Jarvis onay ister (Ayarlar → Güvenlik).
- Yalnızca bu bilgisayardan açılan arayüz token'sız yetkilidir. Telefon/tablet eşleştirme token'ı kullanır. Tünel veya başka web siteleri üzerinden gelen istekler yerel sayılmaz.
- API anahtarları PC'de `%APPDATA%\Jarvis\config.yaml` dosyasında, telefonda yalnızca o cihazın tarayıcı deposunda tutulur.
- Ekrandaki veya web sayfalarındaki metinler Jarvis için talimat sayılmaz.

## Bilinen sınırlar
- Canlı Mod model adları Google tarafından sık değişir. Bağlanamazsa Ayarlar → Canlı Mod → Model alanını [Live API belgelerindeki](https://ai.google.dev/gemini-api/docs/live-api) güncel adla değiştirin; Jarvis yedek modelleri kendisi dener.
- Telefon uygulamasında Abacus/FreeLLMAPI'ye doğrudan erişim, sağlayıcının tarayıcı isteklerine (CORS) izin vermesine bağlıdır. Gemini izin verir. Diğerleri PC bağlıyken PC üzerinden sorunsuz çalışır.
- iPhone'da uygulama tamamen kapatılırsa hatırlatmalar çalmaz; PC'ye kurdurmak daha güvenilirdir.

## Geliştirme
```bash
cd desktop
pip install -r requirements-dev.txt
python -m pytest -q          # testler
python -m jarvis --console   # terminal modu
pyinstaller packaging/jarvis.spec   # Jarvis.exe
```
Arayüz derleme gerektirmez (saf ES modülleri). Bilgisayarda Jarvis açıkken `http://127.0.0.1:8765` adresi aynı arayüzü PC modunda açar.
