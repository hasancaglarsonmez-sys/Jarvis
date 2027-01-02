# J.A.R.V.I.S. — kişisel yapay zekâ asistanı

Holografik arayüzlü, sesle ve yazıyla çalışan bir asistan. Bilgisayarı sizin yerinize kullanır, kod yazıp çalıştırır, Arduino / ESP32 / Raspberry Pi projeleri hazırlar, oyun oynar, reklam filmi çeker ve kendine yeni özellik ekler. Beyin olarak **Gemini** (ücretsiz modeller, kota dolunca otomatik geçiş), **Claude** ve **ChatGPT** (API anahtarı değil, **kendi hesabınızla**), **Abacus.AI RouteLLM** ve **FreeLLMAPI** ile çalışır; biri yanıt vermezse sıradakine geçer.

| Parça | Nerede çalışır | Ne yapar |
|---|---|---|
| **Jarvis (Windows)** — `desktop/` | Windows 10/11 bilgisayar | PC kontrolü (fare/klavye gerekmeden), Canlı Mod, ses, kod, Arduino derleme/yükleme, dosyalar |
| **Jarvis uygulaması (iPhone/iPad)** — `desktop/jarvis/ui/static/` | Safari'den ana ekrana eklenen web uygulaması (PWA) | PC **yokken** kendi başına çalışır; PC açıkken onu uzaktan yönetir |
| **Pi Agent** — `pi-agent/` | Raspberry Pi | Komut, Python, GPIO, kamera (Jarvis'in Pi'yi yönetmesi için) |

---

## Neler yapabilir?

- **PC kontrolü:** “Spotify'ı aç ve Daft Punk çal”, “İndirilenler'deki PDF'leri Belgeler'e taşı”, “Excel'de B sütununu topla”. Jarvis ekranı görür, Windows'un erişilebilirlik ağacından (UI Automation) düğmeleri tanır, gerekirse fare ve klavyeyi kendisi kullanır.
- **PC kontrolü, yapay zekâyı beklemeden (v1.14):** 180'i aşkın söz kalıbı doğrudan Windows'ta çalışır. *Pencereler:* “Chrome ve Spotify'ı yan yana koy”, “bunu sağ üçte bire al”, “bunu diğer monitöre taşı”, “bunu hep üstte tut”. *Ses ve müzik:* “sesi yüzde 30 yap”, “Spotify'ın sesini kıs”, “ne çalıyor?”. *Ekran ve ağ:* “parlaklığı 60 yap”, “karanlık moda geç”, “Wi-Fi ağlarını göster”. *Uygulamalar:* “Discord'u kur”, “uygulamaları güncelle”, “bilgisayar neden yavaş?”. *Dosyalar:* “indirilenleri düzenle”, “aynı dosyaları bul”. *Öndeki programda:* “Gönder düğmesine tıkla”, “numaraları göster”, “ekranı kaydet”. “Geri al” pencere ve dosya işlerini eski hâline döndürür; silme, kurma ve kapatma gibi işler önce sorar. Aynı işleri Canlı Mod ve bağlı telefon da yapar.
- **Atölye konuşması (v1.14):** Projenizle filmdeki gibi konuşarak çalışırsınız. “Yeni proje dosyası aç, adı Mark 2 olsun” → dosya açılır, Jarvis ortak klasörde mi yalnız bu bilgisayarda mı tutacağını sorar. “Bu çok ağır oldu” → not alır, parçaların gerçek hacminden ağırlığı hesaplar, daha hafif bir malzeme önerir. “Altın titanyum yap” → dallı pencerelerle gövdeyi yeniden yapılandırır, yeni ağırlığı ve dayanımı söyler, render almak ister. “Biraz kırmızı ekle”, “render al”, “son sürümü göster”, “bunu üret”. Render'lar sürüm sürüm (`V01`, `V02`…) resim olarak, notlar `notlar.md`, üretim klasörü de STL dosyaları, malzeme listesi, bağlantılar ve montaj adımlarıyla projenin klasörüne yazılır. Proje yeniden açılınca son metali ve boyasıyla gelir.
- **Canlı Mod** (Gemini Live): Jarvis ekranınızı **canlı** görür ve sizi **sürekli** dinler. Konuşurken sözünü kesebilirsiniz. İşleri adım adım yapar. Canlı Mod yazılı sohbetin devamıdır: son konuşmayı ve hatırladıklarını bilerek başlar, söylenenler sohbete ve hafızaya kaydedilir. Telefonda geçen konuşmalar PC'ye bağlanınca PC'deki Jarvis'in hafızasına da yazılır (PC kapalıyken bekler). Canlı Mod'da “bana bir uzay mekiği modeli yap” demeniz yeter: Jarvis tasarımı arka planda hazırlar ve 3D görüntüleyicide açar.
- **Kamera — Jarvis sizi canlı görür:** Canlı Mod açıkken 📷 düğmesine basın. Jarvis sizi, yüz ifadenizi, elinizdekini ve çevrenizi görür: “beni görüyor musun?”, “bu ne?”, “bu tişört nasıl?”. Sahnede yeni bir şey olunca (siz sessizken, en çok 25 saniyede bir) **kendiliğinden** kısa bir yorum yapar; önizlemedeki 💬 ile kapatılır. Telefonda ön/arka kamera arasında ⟲ ile geçilir; PC'de bilgisayarın web kamerası kullanılır. Telefon PC'ye bağlıyken de çalışır (kamera açıkken PC ekranı yerine kamera görüntüsü gider). Görüntü yalnızca Canlı Mod oturumuna (Gemini Live) gönderilir, kaydedilmez.
- **Web ajanı:** “Trendyol'da en ucuz 1 TB SSD'yi bul ve sepete ekle”, “şu sitedeki iletişim formunu doldur”, “yarın Ankara–İzmir uçak fiyatlarına bak”. Jarvis tarayıcıyı **fare ve klavyeyle kendisi** kullanır: sayfada parlayan bir imleç hedefe kayar, tıklar, harf harf yazar, kaydırır, sonuçları okur, karşılaştırır. Her adımı ve tarayıcının **canlı görüntüsünü** *WEB AJANI* penceresinde (⊕ ya da *Hızlı komut → Web ajanı*) izlersiniz; telefondan da izler, duraklatır, durdurur, not verirsiniz (“sadece Samsung olsun”). Ödeme, sipariş, gönderme, silme gibi geri alınamaz adımlarda **önce size sorar**; şifre ve kart bilgisini **asla yazmaz** — giriş gerekirse sizden tarayıcıda kendiniz giriş yapmanızı ister. PC'siz telefonda araştırma modunda çalışır: internette arar, sayfaları okur ve sonucu bağlantılarıyla verir.
- **Adım adım çalışma:** 3 adımdan uzun işlerde önce bir **görev planı** gösterir ve her adımı işaretler. **Adım onayı** açıksa PC'de her eylemden önce “yapayım mı?” diye sorar.
- **Kod:** Programı yazar, çalıştırır, hatayı düzeltir (Python, JS, C++ …), dosyaları proje klasörüne kaydeder.
- **Proje motoru (v1.9):** “Bana ateş atan bir repulsor yap” dersiniz, Jarvis projeyi baştan sona kurar: parça listesi, kablo kablo devre, çalışan kod, 3D yazıcı için gövde parçaları (STL), adım adım montaj, deneme listesi ve sorun giderme. Kurduğu her projeyi kendisi denetler (kısa devre, yanlış pin, eksik besleme, akım sınırı), simülatörde çalıştırır ve hata bulursa düzeltir. Sonra yalnızca konuşursunuz: “ateşle”, “devreyi göster”, “gövdeyi göster”, “montajı anlat”, “sonraki adım”, “simüle et”. Repulsor hazır kitaplıkta olduğu için yapay zekâ kotası bitse bile saniyeler içinde gelir; başka istekleri Jarvis yapay zekâyla tasarlar. PC'de, telefonda ve Canlı Mod'da aynı şekilde çalışır. *Repulsordaki “ateş”, ışıkla aydınlatılan buhardır; alev ya da yanıcı madde yoktur.*
- **Canlı Mod her şeyi yönetir (v1.9):** Canlı Mod'da Jarvis'in bütün araçları açıktır: ayarları değiştirir, pencereleri ve projeleri yönetir, kamerayı açıp çevirir, mikrofonu susturur, uzun işleri arka planda yapıp bitince söz arasında haber verir. “Hitabını patron yap”, “ChatGPT'ye geç”, “beş dakika dinleme”, “arka planda ne yapıyorsun?” demeniz yeter.
- **ChatGPT Live (v1.9):** Canlı Mod'u Gemini yerine **ChatGPT hesabınızla** (API anahtarı olmadan) kullanabilirsiniz: Ayarlar → Canlı Mod → *Sağlayıcı*. Oturumu PC'deki resmî Codex aracı açar; Jarvis giriş bilgilerinizi görmez ve saklamaz. Telefonda da çalışır, ancak PC'nin açık ve telefona bağlı olması gerekir.
- **Ses motorları: Cartesia ve Fish Audio (v1.9):** Edge, Gemini ve cihaz sesinin yanına iki motor eklendi. Anahtarınızı Ayarlar → *Ses* bölümüne girince **kendi klonladığınız sesler** listede çıkar. Yazılı sohbette, Canlı Mod'da ve telefonda kullanılır; “klon sesimi kullan”, “Cartesia'ya geç”, “daha yavaş konuş” diyerek sesle de değiştirirsiniz.
- **Önce siz (v1.10):** Jarvis günün ilk açılışında ve uzun aradan sonra sizi karşılar: saat, hava, hatırlatmalar, yarım kalan montaj, bilgisayarın durumu (yalnız gerçek veriler). “Durum raporu”, “günaydın”, “iyi geceler”, “ben çıkıyorum”, “bir saat beni rahatsız etme” sözlerini yapay zekâyı beklemeden yapar. Uzun çalışınca mola, geç saat, azalan pil, yağmur ve yaklaşan randevu için kendiliğinden uyarır; *Ayarlar → Kişilik ve ev bilgilerim → Kendiliğinden konuşma* seçeneğinden azaltılır ya da kapatılır.
- **Kalıcı hatırlatmalar (v1.10):** “Yarın 9'da dişçiyi hatırlat”, “her hafta içi 7.30'da uyandır”. PC ve telefon aynı listeyi kullanır; program kapanıp açılsa da silinmez, Canlı Mod'da söz arasında söylenir.
- **İşe göre kurulan ekran (v1.10):** Proje, ses, bağlantı ya da sonuç öne çıkınca ilgili pencere bütün ekranı kaplar, iş bitince eski düzen geri gelir. **GÜNÜNÜZ** penceresi sıradaki işi, havayı ve kaldığınız yeri gösterir. Elle taşıdığınız pencereye dokunulmaz.
- **Dal, Jarvis'in kodlama dili (v1.13):** Yapılacak işi söylersiniz, Jarvis onu birbirine kabloyla bağlı pencerelere böler ve gözünüzün önünde çalıştırır. “Repulsor'u titanyum yap” deyince proje ve malzeme pencereleri açılır, kaplamaya bağlanır, render alınır, sonucu söyler. “Film modu dediğimde sesi 40 yap ve Netflix'i aç” ya da “her sabah 8'de havayı söyle” derseniz program saklanır; saati gelince, olay olunca ya da adı söylenince yapay zekâ gerekmeden çalışır. Pencereleri sürükleyebilir, kabloları elle takıp çıkarabilir, yanındaki kodu yazabilirsiniz. Telefonda DALLAR sayfası aynı işi yapar. Ayrıntı: [Dal dili](#dal-dili). **Kendi panelleriniz (v1.14):** Dal artık gerçek kumandalar da yapar: düğme, sürgü, anahtar, sayaç, gösterge, grafik, liste, tablo, yapılacaklar, notlar. “Ses ve ekran sürgüsü, işlemci göstergesi, film modu düğmesi” aynı pencerede durur, canlı çalışır, yeri ve değerleri saklanır; telefonda da açılır.
- **Kendini toparlayan bağlantı (v1.10):** Google bir aracın tarifini kabul etmezse Jarvis yalnız onu ayıklar, Canlı Mod ve sohbet açık kalır. Kopan bağlantı yeniden denenir, sessiz kalan modelin yerine sıradaki geçer. Hiçbir servis yanıt vermezse sebepleri sade Türkçe yazılır (ör. “ChatGPT: kullanım sınırı doldu; 18:47 gibi yeniden açılır”).
- **Arduino / ESP32 / Pico:** Kodu, **Wokwi** simülasyon şemasını, SVG bağlantı şemasını, malzeme listesini ve README'yi oluşturur. PC'de `arduino-cli` ile derleyip karta yükler, seri monitörü okur.
- **Raspberry Pi:** Komut ve Python çalıştırır, GPIO (LED, servo, PWM) sürer, kameradan fotoğraf çeker.
- **Kartsız simülatör (Arduino + Raspberry Pi):** “Park sensörünü simüle et” → Jarvis kodu uygulamanın içinde, gerçek kart olmadan çalıştırır. LED'ler yanar, servo döner, LCD/OLED yazar, NeoPixel renklenir, buzzer öter; seri monitörü görürsünüz. Butona basabilir, potansiyometre, mesafe, sıcaklık ve nem kaydırıcılarını oynatabilirsiniz. Raspberry Pi Python kodları (gpiozero, RPi.GPIO) tarayıcıda çalışan Python'la (Pyodide) simüle edilir. PC'siz telefonda da çalışır. Jarvis yaptığı projeyi kendisi simüle edip doğrular.
- **Harita ve yakındaki yerler:** “Bana en yakın 5 yıldızlı restoranı bul”, “yakında açık eczane var mı”, “Kadıköy'de iyi bir kahveci”. Jarvis konumunuzu alır, Gemini anahtarı varsa **Google Haritalar** verisiyle puan, yorum sayısı, adres ve uzaklığı bulur, sonuçları atölye görünümlü bir **harita penceresinde** numaralı işaretlerle ve *YOL TARİFİ* bağlantılarıyla gösterir. Anahtar yoksa OpenStreetMap kullanılır (puan bilgisi olmadan).
- **Yol tarifi ve navigasyon:** “İstanbul'a kaç km?”, “eve nasıl giderim?”, “Kadıköy'e yürüyerek yol tarifi”, “en yakın eczaneye götür”. Jarvis konumunuzu kendisi alır (size konum sormaz), arabayla/yürüyerek/bisikletle **alternatifli rota**, mesafe, süre ve varış saatini verir. *BAŞLAT* ile Google Haritalar gibi **canlı sesli navigasyon** açılır: dönüş okları, “300 metre sonra sağa dönün”, rotadan çıkınca yeniden hesaplama, varışta haber. *ÖNİZLE* rotayı simüle eder. Toplu taşıma için tek dokunuşla Google/Apple Haritalar'a aktarır. Ayarlara *ev* ve *iş* konumunu yazarsanız “eve götür” yeter. PC'siz telefonda da çalışır; anahtar gerekmez.
- **3D tasarım:** “Bana bir drone tasarla”, “3D masa lambası modeli yap”. Jarvis parçalardan bir 3D model kurar, film atölyesi tarzı hologram görüntüleyicide döndürür, parçalara ayırır (patlatma), ölçüleri gösterir ve 3D yazıcı için **STL** olarak kaydeder. Canlı Mod'da tasarım genelde 10–30 saniye sürer; ilerleme ekranda “3D tasarım · N parça” olarak görünür. Yapay zekâ kotası doluysa ya da yanıt vermiyorsa ampul, yastık, kupa, şişe, masa, sandalye, lamba, ev, araba, roket, drone, robot kol, uçak, tekne, kutu, dişli, tekerlek, kule, saksı, telefon, kulaklık, saat ve kalem için hazır, özgün bir şablon açılır.
- **Kimya laboratuvarı:** “Kafeinin yapısını göster”, “C3H8 + O2 -> CO2 + H2O denkleştir”, “CuSO4·5H2O'nun molar kütlesi”. Molekülün 3D yapısı PubChem'den gelir ve döndürülebilir holografik görüntüleyicide açılır (top-çubuk / dolgu / çubuk, CPK renkleri, atom etiketleri). Formül, molar kütle, IUPAC adı ve kütlece yüzde bileşim gösterilir. Tepkimeler tam sayılarla, kesin olarak denkleştirilir. İnternet yokken temel moleküller (su, metan, benzen…) yine açılır.
- **Fizik simülatörü:** “45 derece 20 m/s atışta menzil ne?”, “2 metrelik sarkacın periyodu”, “dünyanın yörüngesini göster”. Eğik atış (hava direnci dahil), sarkaç (büyük açılarda kesin periyot), yay–kütle, gezegen yörüngesi (Kepler), çarpışma (esnek / esnek olmayan) ve eğik düzlem (sürtünmeli) sahneleri canlı canlandırılır. Kaydırıcılarla değerleri değiştirirsiniz; canlı grafik ve **formül ↔ simülasyonda ölçülen** karşılaştırması (✓) gösterilir.
- **Jarvis kişiliği ve ev bilgileri:** Jarvis sakin, kısa ve kuru espirili bir asistan gibi konuşur; genel “yapay zekâ dil modeli” cümleleri kurmaz. *Ayarlar → Kişilik ve ev bilgilerim* bölümünden hitabı (efendim, patron…), mizah dozunu ve evinizi (odalar, evde yaşayanlar, cihazlar, rutinler, tercihler) yazarsınız. *🎙 Jarvis'e evimi tanıtayım* düğmesine basarsanız Jarvis size sırayla sorar ve kendisi kaydeder. Sohbette “kedimizin adı Pamuk” demeniz de yeterli. Telefon PC'ye bağlıyken bu bilgiler iki tarafta eşitlenir.
- **Klavye kontrolü:** Tüm tuşlar, kısayollar, basılı tutma ve tuş dizileri (gerçek tarama kodlarıyla; oyunlar da algılar). Telefondan/iPad'den tam klavye çubuğu, fiziksel klavye ve oyun kumandası (WASD çubuğu + fare/kamera).
- **Otonom oyun oynama:** “Minecraft'ta 5 odun topla”, “satrançta beyazla kazan”. Jarvis oyunu görür, klavye/fareyle gerçek zamanlı oynar; siz dokununca duraklar.
- **Ekrana yazma:** Jarvis ekranın üstüne saydam bir katmanla işaret, kutu, ok, not ve altyazı çizer; tıklayacağı yeri önce gösterir. Katman tıklamaları engellemez, ekran görüntülerine girmez.
- **“Ne görüyorsun?”:** Ekrandaki içeriği (ör. Google sonuçları) okuyup özetler.
- **Çalışma düzeni:** “Çalışmaya başlıyorum, her şeyi ayarla” → tarayıcıda Instagram, X, Gmail sekmeleri; uygulamalar açılıp pencereler yan yana/arkada yerleşir. Düzeni adıyla kaydedip tek komutla geri kurar.
- **Kamera + sinematik reklam:** “Bunun reklamını yap” → ürünü kameraya gösterirsiniz (PC kamerası ya da telefon), Jarvis ürünü tanır, senaryo yazar, seslendirir; kamera hareketleri, ışık süpürmesi, parçacıklar ve kinetik yazıyla ~1 dakikada filmi üretip kaydeder (yatay, dikey Reels/TikTok ya da kare).
- **Kendini geliştirme:** “Sağ üst köşeye alışkanlık takipçisi ekle”, “arayüze yılbaşı ışıkları koy”. Jarvis önce kısa bir **tasarım planı** çıkarır, kodu yazar (Claude Code hesabınızla ya da kendi beyniyle), **testlerini çalıştırır**, hata varsa 4 tura kadar kendisi düzeltir, sohbette yeni özelliğin **canlı önizlemesini** gösterir ve “X testin X'i geçti. **Kurayım mı?**” diye sorar; **onay vermeden hiçbir şey kurulmaz**. Kurulu bir özelliği değiştirmek istediğinizde (“takipçiye haftalık grafik ekle”) sıfırdan yazmaz, mevcut kodu günceller, verilerinizi korur, sürümü yükseltir, eski sürümü yedekler (“eski sürüme dön”). Düzeltmek zorunda kaldığı hataları **ders** olarak hatırlar ve sonraki işlerde tekrarlamaz. **PC'siz telefonda da çalışır** (Gemini anahtarıyla). Kaynaktan çalışıyorsa kendi Python kodunu da değiştirebilir (tüm testler geçerse, onayla birleştirir, tek komutla geri alınır).
- **Film atölyesi görünümü:** Açık gri başlık şeritli paneller, yanlarda dönen şema (drone ya da simüle edilen kartın pin çağrıları) ve sesli komutları büyük harflerle yazan komut şeridi, ortada gökkuşağı parçacık küresi. Telefonda da aynı görünüm. Ayarlar → *Görünüm*'den klasik HUD'a dönülebilir.
- **Jarvis OS (ATÖLYE arayüzü):** PC'de ve yatay iPad'de açılışta gelen, işletim sistemi gibi çalışan tam ekran görünüm: parçacık küresi, sinir ağı, terminal akışı, telemetri, dönen şema, sohbet ve ekran pencereleri. Alttaki görev çubuğunda açık pencereler, panel sayısı ve saat; **◈ JARVIS** başlat menüsünde uygulamalar (harita, navigasyon, 3D, kimya, fizik, simülatör, web ajanı…) ve komut kutusu (yazdığınız şey uygulama değilse Jarvis'e komut olarak gider). Harita, 3D ve simülatör gibi uygulamalar ekranı kaplamaz, taşınıp boyutlanan pencerede açılır. Pencereler sürüklenir, küçültülür, yerleşim hatırlanır (▦ ya da Ctrl+Alt+A; başlat menüsü Ctrl+Alt+Boşluk). Klasik görünüme ⏻ ile dönülür.
- **Jarvis'in açtığı paneller:** Bir şeyi göstermek anlatmaktan iyiyse Jarvis kendisi ekranda panel açar: karşılaştırmalar **tablo**, adımlar **kontrol listesi**, ölçümler **gösterge**, değişen değerler **grafik**, planlar **zaman çizelgesi**, bağlantılar ve veri akışı **akış şeması**, kod **renkli kod**, cihazlar **tel kafes şema** (parça etiketleriyle; 3D model gösterildiyse onun şeması). Paneller açık pencereleri ve sohbeti örtmeyecek boş yere yerleşir; telefonda sohbette kart olarak görünür, ⤢ ile tam ekran açılır. "Bunları tabloda karşılaştır", "akış şemasını çiz", "panelleri kapat" diyebilirsiniz; başlat menüsündeki *ÖRNEK PANELLER* neler açabildiğini gösterir.
- **Film monitörü görünümü (v1.7):** Jarvis OS artık filmdeki atölye ekranlarına benziyor: canlı mavi masaüstü, arkada akan kod ve veri sütunları, onaltılık döküm, radar ve sayı akışları; yarı saydam lacivert pencereler **dağınık ve üst üste** dizilir (▦ ya da Ctrl+Alt+G; Shift ile ızgara). Solda üst üste renkli halka göstergeler, ortada çerçevesiz **altın proje hologramı** ve renk patlaması. **KOD** penceresinde Jarvis'in yazdığı kod harf harf akar (boştayken özgün sistem kodu); **TERMİNAL**'de her araç çağrısı kabuk satırı olarak görünür ve alttaki `jarvis@os:~$` komut satırından masaüstünü yönetirsiniz (`aç harita`, `düzen ızgara`, `masaüstü 2`, `ekran2`, `tanı`, `yardım`; tanınmayan satır Jarvis'e gider).
- **Resim ve video panelleri:** Jarvis bir nesneyi, cihazı, parçayı, yeri ya da bilim konusunu anlatırken kendisi **resmini açar**, bir işin nasıl yapıldığını anlatırken **video** gösterir (Wikimedia Commons'taki özgür lisanslı görseller; elindeki bağlantıları ve YouTube videolarını da açar). Resimler sırayla değişir, altta küçük resimler ve kaynak/lisans bilgisi var. Bir projede çalışırken parça listesi, ölçümler, şema, kod ve görselleri birlikte açarak ekranı kendisi kurar. Telefonda sohbette kart olarak görünür.
- **2. monitör:** Görev çubuğundaki **⧉ 2** düğmesi (ya da "2. monitörü aç", komut satırında `ekran2`) ikinci ekranı açar: ortada büyük görünüm, altta küçük resimler, solda kod akışı, sağda olay günlüğü ve hologram. Açıkken Jarvis'in açtığı resim ve videolar oraya gider. PC uygulamasında 2. monitör takılıysa pencere orada **tam ekran** açılır; tarayıcıda açılan pencereyi 2. monitöre sürükleyip ⛶ ya da F11'e basın.
- **Tam ekran:** **F11** (ya da görev çubuğundaki ⛶) PC uygulamasında pencereyi, tarayıcıda sayfayı tam ekran yapar; 2. monitör penceresinde de çalışır.
- **Diğer:** Google ile güncel arama, web sayfası okuma, hava durumu, hafıza (“adımı hatırla”).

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
| **Gemini** (önerilen) | [aistudio.google.com/apikey](https://aistudio.google.com/apikey) (ücretsiz) | Canlı Mod ve Google araması için gerekli. *Yalnızca ücretsiz modeller* açıkken bir modelin kotası dolunca Jarvis sıradaki ücretsiz modele kendisi geçer ve kota açılınca geri döner |
| **Claude** (hesabınla) | Anahtar yok: Claude Pro/Max hesabınız | Ayarlar → *Hesabımla kullan* → **Kur** → **Hesapla giriş yap**. Resmî Claude Code üzerinden çalışır; kullanım aboneliğinizden düşer |
| **ChatGPT** (hesabınla) | Anahtar yok: ChatGPT Plus/Pro hesabınız | Aynı yerden **Kur** → **Hesapla giriş yap** (resmî Codex CLI). Kullanım aboneliğinizden düşer |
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
| **Ctrl+Alt+A** | Jarvis OS (tam ekran çok pencereli arayüz) aç/kapat |
| **Ctrl+Alt+Boşluk** | Jarvis OS başlat menüsü (uygulamalar + komut kutusu) |
| **F11** | Tam ekran (Jarvis OS ve 2. monitör penceresi) |
| **Ctrl+Alt+G** | Pencereleri dağınık film düzenine diz (Shift ile ızgara) |
| **Ctrl+Alt+T** | Terminal komut satırına geç |

PC penceresini doğrudan tam ekran ATÖLYE ile açmak için: Ayarlar → Sunucu → *Tam ekran ATÖLYE ile aç* ya da `Jarvis.exe --atolye`.

### Dal dili

Her sözcük bir pencere, her `→` bir kablodur; metin ile ekrandaki dallı pencereler aynı programdır. Programlar çalışma klasöründeki `dallar/` içinde düz metin dosyası olarak durur.

```
dal "Günaydın"
saat 08:00 hafta içi → hava → söyle "Günaydın efendim. {hava}"
hava → eğer yağış > 40 → söyle "Şemsiyenizi alın."
değilse → söyle "Hava güzel."
```

- **Kurallar:** ` + ` ile yan yana yazılan pencereler aynı anda çalışır (`aç Spotify + ses 30 → müzik çal`). Satır başında adı geçen pencereden kol çıkar; aynı türden ikinci pencereye ad verilir (`a = hava İzmir`). `{hava.derece}` gibi yerler değere döner. Koşuldan sonra `değilse`, döngüden sonra `bitince`, hata için `olmazsa` yazılır.
- **Başlatanlar:** `saat` · `tarih` · `her` · `söz` · `açılınca` · `dönünce` · `boşta` · `olay` (proje bitti, pil azaldı, şarj takıldı, internet gitti…)
- **Veri ve akıl:** `hava` · `ajanda` · `haber` · `ara` · `oku` · `pano` · `ekran` · `sistem` · `proje` · `malzeme` · `konum` · `sor` · `hesapla` · `düşün` · `özetle` · `çevir` · `karar` · `jarvis`
- **Akış ve proje:** `eğer` · `bekle` · `tekrar` · `her biri` · `dur` · `yap` · `kapla` · `render` · `patlat` · `birleştir` · `döndür` · `ateşle` · `simüle` · `yükle` · `kart` · `pi`
- **Eylemler:** `söyle` · `bildir` · `aç` · `kapat` · `pencere` · `ses` · `parlaklık` · `müzik` · `tuş` · `yaz` · `komut` · `kaydet` · `kopyala` · `hatırlat` · `göster` · `panel` · `harita` · `sahne` · `fotoğraf` · `güç` · `çalıştır` · `araç` (PC'deki bütün araçlar)
- **Panel parçaları (v1.14):** `düğme` · `sürgü` · `anahtar` · `kutu` · `seçim` · `renk` · `sayaç` (dokunulur) — `gösterge` · `çubuk` · `sayı` · `grafik` · `yazı` · `liste` · `tablo` · `resim` · `ışık` (gösterir) — `yapılacaklar` · `notlar` · `bölüm`. İçinde bunlardan biri olan dal kendi penceresiyle açılır. Parçaların büyüklüğü `küçük`, `geniş`, `büyük` diye yazılır:

```
dal "Bilgisayarım"
sistem → gösterge "İşlemci" {işlemci} + gösterge "Bellek" {bellek} + grafik "İşlemci geçmişi" {işlemci}
bölüm "Ses ve ekran"
sürgü "Ses" 0-100 → ses {girdi}
anahtar "Karanlık mod" → pc "karanlık moda geç"
değilse → pc "aydınlık moda geç"
düğme "Film modu" → ses 40 + parlaklık 30 → aç Netflix
sayaç "Çay" 5 dk → söyle "Çay hazır efendim"
```

- **Ek veri ve hafıza (v1.14):** `döviz` · `getir` (web adresinden veri) · `çalan` · `değer` · `hafıza` · `sakla` · `artır` · `azalt` · `ekle` · `unut` · `yapılandır` (gövdenin malzemesi) · `pc` (bilgisayar sözleri).
- **Sözle:** “dallarım neler”, “film modunu göster”, “yeni dal”, “bunu akşam rutini diye kaydet”, “film modu dalını sil”. Siz başında değilken bilgisayarı kapatacak ya da komut çalıştıracak dal, kurulurken bir kez onay ister.

**Canlı Mod ipucu:** Kulaklık kullanırsanız en hızlı ve doğal sohbeti alırsınız (Ayarlar → Canlı Mod → Ses çıkışı: Kulaklık). Hoparlörde Jarvis kendi sesini duymasın diye konuşurken yüksek sesle araya girmeniz gerekir. “Canlı modu kapat” demeniz yeterli.

---

## 2. iPhone / iPad uygulaması (PC'ye bağlamadan kurulur)

Uygulama App Store'dan değil, **Safari'den** kurulur; kablo, Mac veya Xcode gerekmez.

**En kolay yol (QR ile, 20 saniye):**
1. PC'de Jarvis → sağ üstteki **📱** düğmesi büyük bir QR kod gösterir.
2. iPhone/iPad **kamerasını** QR'a tutun, çıkan bağlantıya dokunun. Safari'de Jarvis açılır ve ekranda adım adım gösterir: **Paylaş** → **Ana Ekrana Ekle** → **Ekle**.
3. Ana ekrandaki **Jarvis**'i açın, ücretsiz Gemini anahtarını **Yapıştır**'a basıp ekleyin ([buradan alınır](https://aistudio.google.com/apikey): Google ile giriş → *Create API key* → kopyala).

Artık PC olmadan sohbet, kod, Arduino projesi, web araması, Raspberry Pi ve **Canlı Mod** (sürekli sesli sohbet, isterseniz kamera ile) çalışır. PC yoksa uygulama adresini (`https://KULLANICI.github.io/Jarvis/`) Safari'ye yazmanız da yeterli.

### PC'yi telefondan yönetmek
- **Mobil veriyle / ev dışından (önerilen, bir kez yapılır, telefona uygulama gerekmez):** PC'de 📱 → **📶 Mobil veriyle / ev dışından bağlan**: PC'ye ücretsiz [Tailscale](https://tailscale.com/download) kurun ve giriş yapın → **Mobil veri bağlantısını aç** (Tailscale Funnel). İlk seferde Tailscale bir onay sayfası açarsa orada *Funnel*'ı açın ve düğmeye tekrar basın. Sonra telefondaki Jarvis'te ⇄ → **PC'DEKİ QR'I OKUT** ile QR'ı bir kez okutun. Artık Wi-Fi, mobil veri ya da başka bir ağ fark etmez. Adres herkese açıktır ama eşleştirme kodu olmadan hiçbir şey yapılamaz; yanlış kod denemeleri sınırlıdır.
- **Daha gizli seçenek:** Aynı bölümdeki *Daha gizli seçenek* ile adres yalnızca sizin cihazlarınıza açılır; bunun için telefona da Tailscale (aynı hesap) gerekir.
- **Kurulumsuz hızlı yol (aynı Wi-Fi):** PC'de 📱 → *Kurulumsuz hızlı yol* QR'ını telefon kamerasıyla okutun. Jarvis telefonun tarayıcısında açılır ve PC'ye kendiliğinden bağlanır. Bu yolda telefonun mikrofonu/kamerası ve PC'siz kullanım olmaz.

Bağlıyken mesajlar PC'deki Jarvis'e gider. **EKRAN** sekmesinde PC ekranı canlı görünür; dokunmak tıklar, basılı tutmak sağ tıklar, iki parmak kaydırır. **CANLI** düğmesi telefondan konuşurken PC'yi yönetmenizi sağlar. PC kapanırsa uygulama kendiliğinden telefonda çalışmaya devam eder.

> Neden Tailscale? Ana ekrandaki uygulama HTTPS ile açılır; tarayıcılar HTTPS sayfanın `http://192.168…` adreslerine erişmesine izin vermez. Tailscale, PC'ye ücretsiz bir `https://pc-adi.….ts.net` adresi verir.

### Konuşmalar ve veri aktarımı (PC ⇄ telefon)
- **PC'deki konuşmalar telefonda da durur:** Bağlıyken PC'de yazdıklarınız ve Jarvis'in hatırladıkları telefona da kaydedilir. PC kapalıyken bile sohbet ekranında görünür, Jarvis onları bağlamda kullanır ve “geçen hafta PC'de ne konuşmuştuk?” sorusuyla aranır. Telefonda konuşulanlar da PC'ye bağlanınca PC'nin hafızasına yazılır.
- **Kurulumda aktarma:** Telefonu PC ile ilk eşleştirdiğinizde PC'deki tüm sohbet, hafıza ve ev bilgileri telefona kendiliğinden gelir. Elle yapmak için: Ayarlar → **Verilerimi aktar / yedekle** → **PC'den al** / **PC'ye gönder**.
- **Yeni telefona geçmek:** Eski telefonda Ayarlar → *Verilerimi aktar* → **Yedek dosyası indir** (iPhone'da *Dosyalar'a kaydet* ya da AirDrop). Yeni telefonda karşılama ekranındaki **📂 Yedekten yükle** düğmesine basın. PC penceresinde de aynı bölümden PC'nin yedeği alınıp yüklenebilir.
- Aynı mesaj iki kez yazılmaz. Dolu ayarlar ve var olan API anahtarları ezilmez. **API anahtarları** yalnızca kutusunu işaretlerseniz aktarılır; telefon PC'den anahtar isterse onay **PC ekranında** verilmelidir. Anahtarlı yedek dosyasını kimseyle paylaşmayın.

### Yayınlama (uygulama adresi, depo sahibi bir kez yapar)
Uygulama dosyaları `desktop/jarvis/ui/static/` klasöründedir; `.github/workflows/static.yml` yalnızca bu klasörü GitHub Pages'e yükler. Jarvis.exe, QR'a kendi deposunun Pages adresini koyar (yayında değilse PC panelinde uyarır).
1. Depo **Settings → General → Danger Zone → Change visibility → Public** (ücretsiz planda Pages için gerekli; API anahtarları depoda değil, cihazda saklanır).
2. **Settings → Pages → Source: GitHub Actions**.
3. *Actions → Deploy static content to Pages → Run workflow* (ya da `main`'e yeni bir değişiklik).

> Depo özel kalacaksa GitHub Pro gerekir. Alternatif: `static` klasörünü Netlify / Cloudflare Pages'e sürükleyip bırakın ve adresi Ayarlar'daki `server.app_url`'e yazın.

---

## 3. Raspberry Pi

```bash
# Pi üzerinde:
curl -fsSL https://raw.githubusercontent.com/KULLANICI/jarvis/main/pi-agent/install.sh | bash
# veya depoyu kopyalayıp: bash pi-agent/install.sh
```
Kurulum sonunda adres ve **token** yazılır. Bunları Jarvis → Ayarlar → Raspberry Pi bölümüne girin. Telefon uygulaması HTTPS olduğu için telefondan doğrudan erişimde Pi'de de `tailscale serve 8770` kullanın; PC bağlıysa Pi'ye PC üzerinden erişilir.

## 4. Arduino
PC'ye [arduino-cli](https://arduino.github.io/arduino-cli/latest/installation/) kurun (veya Jarvis'e “arduino-cli'yi kur” deyin). “Arduino Uno ile park sensörü yap ve karta yükle” dediğinizde Jarvis kodu ve şemayı hazırlar, kartı bulur, derler ve yükler. Şemaları **⌬ Projeler**'den görüp ZIP olarak indirebilir, **▶ SİMÜLE ET** ile uygulamanın içinde kartsız çalıştırabilir ya da *WOKWI ↗* ile tarayıcıda açabilirsiniz.

**Simülatörün desteklediği parçalar:** dijital/analog pinler, PWM, buton/anahtar, potansiyometre, LDR, HC-SR04 mesafe, DHT11/22, PIR, servo, buzzer (`tone`), 16x2 LCD (I2C dahil), SSD1306 OLED, NeoPixel/FastLED, RGB LED, step motor, DC motor, 74HC595, seri port (okuma/yazma), `millis()`, kesmeler. Raspberry Pi'de gpiozero (LED, Button, Buzzer, Servo, Motor, DistanceSensor, MotionSensor, MCP3008 …) ve RPi.GPIO (PWM, olay algılama). Tanımadığı bir kütüphanede uyarı verir ve devam eder. İlk Raspberry Pi simülasyonu Python çalışma ortamını internetten bir kez indirir (~12 MB).

---

## Güvenlik
- Silme, kapatma, ödeme, mesaj gönderme ve tehlikeli sistem komutları gibi geri alınamaz adımlarda Jarvis onay ister (Ayarlar → Güvenlik).
- Yalnızca bu bilgisayardan açılan arayüz token'sız yetkilidir. Telefon/tablet eşleştirme token'ı kullanır. Tünel veya başka web siteleri üzerinden gelen istekler yerel sayılmaz.
- API anahtarları PC'de `%APPDATA%\Jarvis\config.yaml` dosyasında, telefonda yalnızca o cihazın tarayıcı deposunda tutulur. Eşleşmiş bir telefon PC'den anahtarları ancak PC ekranındaki onayla alabilir; o onay telefondan verilemez.
- Mobil veri bağlantısı (Tailscale Funnel) açıkken PC'nin adresi internetten görünür. Eşleştirme kodu 5 dakikada bir değişir ve yanlış kod denemeleri sınırlıdır. Eşleşmiş cihazları 📱 → *Eşleşmiş cihazlar* bölümünden kaldırabilir, bağlantıyı aynı yerdeki **KAPAT** ile kapatabilirsiniz.
- Ekrandaki veya web sayfalarındaki metinler Jarvis için talimat sayılmaz.
- Jarvis'in kendine eklediği özellikler (uzantılar) korumalı bir çerçevede çalışır: internete, ana sayfaya ve diğer verilere erişemez. Her kurulumdan önce testler geçmeli ve sizin onayınız gelmeli. Ayarlar → *Kendini geliştirme* bölümünden gizleyebilir, önceki sürüme dönebilir ya da silebilirsiniz.

## Bilinen sınırlar
- Canlı Mod model adları Google tarafından sık değişir. Bağlanamazsa Ayarlar → Canlı Mod → Model alanını [Live API belgelerindeki](https://ai.google.dev/gemini-api/docs/live-api) güncel adla değiştirin; Jarvis yedek modelleri kendisi dener.
- Telefon uygulamasında Abacus/FreeLLMAPI'ye doğrudan erişim, sağlayıcının tarayıcı isteklerine (CORS) izin vermesine bağlıdır. Gemini izin verir. Diğerleri PC bağlıyken PC üzerinden sorunsuz çalışır.
- iPhone'da uygulama tamamen kapatılırsa hatırlatmalar çalmaz; PC'ye kurdurmak daha güvenilirdir.
- **Oyunlar:** Hile korumalı (anti-cheat) çevrimiçi oyunlar yapay girişi engelleyebilir ve hesabınız için risklidir; tek oyunculu oyunlarda kullanın. Yönetici olarak çalışan oyunlara giriş göndermek için Jarvis'i de yönetici olarak başlatın. Tam ekran yerine *kenarlıksız pencere* modu en iyi sonucu verir. Hızlı aksiyon oyunlarında karar süresi (~0,5–2 sn) sınırlayıcıdır.
- **ChatGPT Live** aboneliğinizin sesli kullanım sınırlarına bağlıdır ve aynı anda tek oturum açılır. ChatGPT'nin ses modeli ekranı ve kamerayı sürekli izlemez; gerektiğinde Jarvis'e baktırır. Bağlanamazsa Jarvis nedenini söyler, Gemini'ye dönebilirsiniz. Bu kipte de konuşan Jarvis'tir: ses modeli kendini ChatGPT diye tanıtmaya kalkarsa sözü kesilir ve doğrusu söylenir (ardındaki teknolojiyi açıkça sorarsanız dürüstçe söyler). Süren işin hangi adımda olduğunu da bilir.
- **Cartesia ve Fish Audio** ücretli/kotalı servislerdir; Canlı Mod'da her cümle için kullanımınızdan düşer. Yalnızca kendi sesinizi ya da izin aldığınız sesleri klonlayın.
- **Atölye konuşması:** Ağırlık, gövdenin dolu hacminden ve malzemenin katalog değerinden hesaplanır; 3D yazıcıda doluluk oranına göre daha hafif çıkar. Dayanım da katalog değeridir, mühendislik hesabı değildir. Render ve boya ekranda ve dosyada yapılır, gerçek parçaya kaplama yapılmaz.
- **PC kontrolü:** Parlaklık, Wi-Fi, Bluetooth ve ses aygıtı komutları bilgisayarın donanımına ve sürücüsüne bağlıdır; desteklenmeyen iş için Jarvis nedenini söyler. Wi-Fi parolası sözle alınmaz. Yönetici olarak çalışan pencereler yönetilemeyebilir.
- **Proje motoru:** Denetim ve simülatör hataların çoğunu yakalar ama gerçek kartın yerini tutmaz. Montajdan önce beslemeyi ölçün, güvenlik notlarını okuyun. Repulsorun kodu gerçek kartta denenmemiştir.
- **Claude/ChatGPT hesap modu** resmî Claude Code / Codex araçlarını kullanır; her yanıt birkaç saniye gecikebilir ve aboneliğinizin kullanım sınırlarına tabidir. Canlı Mod ve oyun modu için Gemini daha hızlıdır.
- **Reklam stüdyosu:** Kamera için tarayıcı izni gerekir (telefonda uygulama https üzerinden açılmalı). PC'de seslendirme edge-tts ile, PC'siz modda Gemini ile yapılır; ikisi de yoksa film müzikle ama anlatımsız üretilir.
- **Simülatör** gerçek zamanlı bir yaklaşım yapar: zamanlama hassas protokoller (ör. bit bit WS2812 sürme, ham I2C kayıtları) ve ağ işlemleri (WiFi, HTTP) taklit edilir ya da atlanır. C++'ın şablon, işaretçi aritmetiği gibi ileri özellikleri desteklenmeyebilir. Sonucu gerçek kartla doğrulayın.
- **Harita:** Konum için tarayıcı/telefon konum izni gerekir; izin yoksa Ayarlar → *Ev konumu* ya da yaklaşık IP konumu kullanılır. Puan ve yorum bilgisi yalnızca Gemini (Google Haritalar) ile gelir. Harita görüntüsü anahtarsız OpenStreetMap karolarıyla çizilir (Ayarlar → *Harita görünümü*); karolar açılmazsa yedek sunucuya geçer.
- **Navigasyon:** Rotalar OpenStreetMap verisiyle (OSRM) hesaplanır; trafik bilgisi yoktur, süreler tahminidir. Toplu taşıma rotası için Google/Apple Haritalar'a aktarılır. iPhone'da uygulama arka plana atılırsa konum takibi durur; navigasyonda ekran açık kalır (destekleyen tarayıcılarda).
- **Canlı Mod sesinizi duymuyorsa ya da hayali ses duyuyorsa:** Konuşurken ortadaki yazı yeşil **CANLI · DUYUYORUM** olur; olmuyorsa Jarvis sizi duymuyordur. Ayarlar → Canlı Mod → *Mikrofon hassasiyeti*: kısık konuşuyorsanız ya da uzaktaysanız **Yüksek**, TV'den/gürültüden söz uyduruyorsa **Düşük**. *Konuşma kapısı* açık kalmalı (varsayılan). iPhone'da arama, Siri ya da kulaklık değişikliğinden sonra mikrofon kendiliğinden yeniden bağlanır; "ekrana dokunun" yazarsa bir kez dokunmanız yeter. Hoparlörden çıkan kendi sesi Jarvis'in sözünü keserse Jarvis bunu fark eder: o sözü sizin mesajınız saymaz ve yarım kalan cümlesini tamamlar. Kulaklık en iyi sonucu verir.
- **Web ajanı:** Tıklama/yazma PC'deki Jarvis tarayıcısında (Edge ya da Chrome, ayrı bir profil) yapılır; sitelere bir kez orada giriş yaparsanız oturum hatırlanır. iPhone/iPad, uygulamaların başka sitelere tıklamasına ve yazmasına izin vermez; bu yüzden PC'siz telefonda ajan yalnızca arar, okur ve bağlantı önerir. Robot doğrulaması (CAPTCHA) çıkan sitelerde sizden yardım ister. Ajan en çok 40 adım ve 15 dakika çalışır.
- **Kamera:** Tarayıcı/telefon kamera izni gerekir (telefonda uygulama https üzerinden açılmalı). Kendiliğinden yorum, sahne değişimine göre çalışır; çok hareketli ortamda daha sık, sabit sahnede hiç yorum yapmayabilir.
- **En yakın yer:** "En yakın Burger King'e götür" ya da "yakındaki eczane" gibi isteklerde Jarvis çevrenizdeki en yakın şubeyi seçer; şehir ve semt adları ("İstanbul'a kaç km") genel aramayla bulunur. Yürüyerek 25 km'den uzun bir rota istenirse araç rotası gösterilir; yine de yürümek isterseniz navigasyon ekranında 🚶 YÜRÜYÜŞ'e basın.
- **Dosya ve resim gönderme:** Yazı kutusunun solundaki **＋** ile fotoğraf ve resim, PDF (en çok 10 MB), Word (.docx) ya da metin ve kod dosyası (.ino, .py, .txt, .csv…) ekleyin. Tek mesajda en çok 4 ek gider. PC penceresinde dosyayı sürükleyip bırakabilir ya da yapıştırabilirsiniz. Canlı Mod açıkken gönderilen resim doğrudan Canlı Mod'a gider; PDF ise yazılı sohbette incelenir. PDF'i Gemini ve Claude hesabı okur; diğer sağlayıcılar okuyamadığını söyler. Açılamayan bir dosyada (ör. bazı HEIC fotoğrafları) Jarvis nedenini yazar.
- **Yanıt hızı:** Sıradan sohbet ve PC işleri hızlı modelle (Gemini Flash, az düşünerek) yapılır; kod, Arduino, yazılı sohbetteki 3D tasarım ve bilim gibi ağır işler güçlü modele gider ve birkaç saniye daha sürebilir; Canlı Mod'daki 3D tasarım beklememeniz için hızlı modelle hazırlanır. Canlı Mod yanıttan önce düşünmeden konuşur. Kamera açıkken, siz konuşmadığınız sürece kare 3 saniyede bir gider; konuşurken saniyede bir. Ücretsiz kota dolarsa Jarvis sıradaki modele geçer ve bu ilk denemede birkaç saniye ekleyebilir.
- **Kimya:** 3D molekül yapıları ve özellikler PubChem'den (internet gerekir) gelir; çok büyük moleküllerde (proteinler) yalnızca 2D yapı ya da hiç yapı olmayabilir. Ev bilgileri ve kişilik ayarları, her istekle birlikte seçtiğiniz yapay zekâ sağlayıcısına gönderilir: oraya şifre veya kart bilgisi yazmayın.
- **Kendini geliştirme:** Testler arayüzde çalışır, bu yüzden Jarvis penceresi (ya da bağlı telefon) açık olmalı. Telefonda PC'siz yapılan özellikler yalnızca o cihazda kurulu olur. Kaynak kodu modu yalnızca Jarvis kaynaktan (git deposu) çalışırken ve Claude Code kuruluyken kullanılabilir; değişiklikler yeniden başlatınca etkin olur.

## Geliştirme
```bash
cd desktop
pip install -r requirements-dev.txt
python -m pytest -q          # testler
node --test tests/js/*.test.mjs  # arayüz testleri: simülatör, navigasyon, 3D, yankı, kendini geliştirme (PYODIDE_DIR verilirse Raspberry Pi testleri de)
python -m jarvis --console   # terminal modu
pyinstaller packaging/jarvis.spec   # Jarvis.exe
```
Arayüz derleme gerektirmez (saf ES modülleri). Bilgisayarda Jarvis açıkken `http://127.0.0.1:8765` adresi aynı arayüzü PC modunda açar.
