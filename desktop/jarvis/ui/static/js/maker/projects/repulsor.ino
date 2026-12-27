/*
  REPULSOR  ·  Jarvis projesi  ·  ESP32 DevKit
  ------------------------------------------------------------------
  Düğmeyi basılı tut : ŞARJ   (halka dolar, ses yükselir)
  Düğmeyi bırak      : ATEŞ!  (ışık patlaması + alev renginde buhar + ses + titreşim)
  Şarj ne kadar uzunsa atış o kadar uzun: 0,5 - 2,5 saniye.

  Buradaki "alev" GERÇEK ATEŞ DEĞİLDİR: temiz suyun ultrasonik buharı LED'lerle turuncu aydınlatılır, elde yakmaz.
  Hazneye yalnız temiz su koyun. Alkol, kolonya, çakmak gazı gibi yanıcı madde KOYMAYIN.
*/
#include <Adafruit_NeoPixel.h>
#include <WiFi.h>
#include <WebServer.h>
#include <ESPmDNS.h>
#if __has_include(<ESP_I2S.h>)
#include <ESP_I2S.h>            // ESP32 çekirdeği 3.x
#define YENI_I2S 1
#else
#include <driver/i2s.h>         // ESP32 çekirdeği 2.x
#define YENI_I2S 0
#endif

// ---------- Pinler (devre şemasıyla aynı) ----------
const int PIN_HALKA    = 27;    // LED halkası DIN (330 ohm üzerinden)
const int PIN_DUGME    = 33;    // düğme; öbür ucu GND
const int PIN_BUHAR    = 25;    // MOSFET modülü 1: ultrasonik buhar diski
const int PIN_FAN      = 26;    // MOSFET modülü 2: fan
const int PIN_TITRESIM = 32;    // titreşim motoru modülü
const int PIN_BCLK = 18, PIN_LRC = 19, PIN_DIN = 23;   // MAX98357A ses amfisi

// ---------- Ayarlar ----------
const int LED_SAYISI = 16;                  // halkanızdaki LED sayısı
const int PARLAKLIK = 160;                  // 0-255. Powerbank kapanıyorsa düşürün
const float SES = 0.7;                      // 0-1
const unsigned long SARJ_MS = 1600;         // tam şarj süresi
const unsigned long ATES_EN_AZ = 500;       // en kısa atış
const unsigned long ATES_EN_COK = 2500;     // en uzun atış
const unsigned long SOGUMA_MS = 1200;       // iki atış arası
const char* WIFI_AD = "";                   // boşsa Wi-Fi kapalıdır (atış için gerekmez)
const char* WIFI_SIFRE = "";

Adafruit_NeoPixel halka(LED_SAYISI, PIN_HALKA, NEO_GRB + NEO_KHZ800);
WebServer sunucu(80);

enum Durum { BEKLE, SARJ, ATES, SOGU };
Durum durum = BEKLE;
unsigned long durumBasi = 0;                // bu duruma girdiğimiz an
unsigned long atesSuresi = 0;
float guc = 0;                              // şarj: 0-1
float otoGuc = 0;                           // telefondan gelen atış: bu güce kadar kendisi şarj olur
float sicaklik[LED_SAYISI];                 // alevde her LED'in kendi "sıcaklığı"
bool agHazir = false;

// ==================== SES (gerçek zamanlı sentez) ====================
const int HIZ = 22050;                      // örnek / saniye
const int BLOK = 256;                       // bir seferde üretilen örnek (11,6 ms)
int16_t tampon[BLOK * 2];                   // sol + sağ
float faz1 = 0, faz2 = 0, sesZamani = 0, alcak = 0;
uint32_t rastgele = 22222;
bool sesVar = false;
#if YENI_I2S
I2SClass i2s;
#endif

void sesBaslat() {
#if YENI_I2S
  i2s.setPins(PIN_BCLK, PIN_LRC, PIN_DIN);
  sesVar = i2s.begin(I2S_MODE_STD, HIZ, I2S_DATA_BIT_WIDTH_16BIT, I2S_SLOT_MODE_STEREO);
#else
  i2s_config_t ayar = {};
  ayar.mode = (i2s_mode_t)(I2S_MODE_MASTER | I2S_MODE_TX);
  ayar.sample_rate = HIZ;
  ayar.bits_per_sample = I2S_BITS_PER_SAMPLE_16BIT;
  ayar.channel_format = I2S_CHANNEL_FMT_RIGHT_LEFT;
  ayar.communication_format = I2S_COMM_FORMAT_STAND_I2S;
  ayar.dma_buf_count = 6;
  ayar.dma_buf_len = 256;
  i2s_pin_config_t pinler = {};
  pinler.bck_io_num = PIN_BCLK;
  pinler.ws_io_num = PIN_LRC;
  pinler.data_out_num = PIN_DIN;
  pinler.data_in_num = I2S_PIN_NO_CHANGE;
  sesVar = i2s_driver_install(I2S_NUM_0, &ayar, 0, NULL) == ESP_OK && i2s_set_pin(I2S_NUM_0, &pinler) == ESP_OK;
#endif
  if (!sesVar) Serial.println("Ses baslatilamadi (MAX98357A baglantisini kontrol edin)");
}

float gurultu() {                           // -1 .. 1 beyaz gürültü
  rastgele = rastgele * 1664525UL + 1013904223UL;
  return (float)((rastgele >> 16) & 0xFFFF) / 32768.0 - 1.0;
}

float ornek() {                             // o anki duruma göre tek ses örneği (-1 .. 1)
  const float dt = 1.0 / HIZ;
  float t = sesZamani, v = 0;
  sesZamani += dt;
  if (durum == SARJ) {                      // yükselen iki sesli vınlama
    float f = 120 + 880 * guc * guc;
    faz1 += f * dt;
    faz2 += f * 1.5 * dt;
    v = (0.55 * sinf(TWO_PI * faz1) + 0.28 * sinf(TWO_PI * faz2)) * (0.12 + 0.5 * guc) * (0.85 + 0.15 * sinf(TWO_PI * 17 * t));
  } else if (durum == ATES) {               // vuruş + ışın + alev uğultusu
    float son = constrain((atesSuresi / 1000.0 - t) * 4.0, 0.0, 1.0);
    faz1 += (45 + 190 * expf(-9 * t)) * dt;
    faz2 += (240 + 1700 * expf(-14 * t)) * dt;
    alcak += (gurultu() - alcak) * (0.05 + 0.5 * expf(-5 * t));
    float dalga = 0.82 + 0.18 * sinf(TWO_PI * 7.3 * t) * sinf(TWO_PI * 2.1 * t);   // alev nefesi
    v = 1.2 * sinf(TWO_PI * faz1) * expf(-3.5 * t) + 0.4 * sinf(TWO_PI * faz2) * expf(-7 * t) + alcak * (3.8 + 0.6 * expf(-4 * t)) * dalga * son;
  } else if (durum == SOGU) {               // sönen uğultu
    faz1 += (90 + 210 * expf(-4 * t)) * dt;
    v = 0.3 * sinf(TWO_PI * faz1) * expf(-3 * t);
  }
  if (faz1 > 1) faz1 -= 1;
  if (faz2 > 1) faz2 -= 1;
  return v / (1 + fabsf(v)) * 1.5;          // yumuşak sınırlama: hoparlör patlamaz
}

void sesYaz() {                             // tampon dolana kadar bekler: loop() hızını da bu belirler (~86/sn)
  for (int i = 0; i < BLOK; i++) {
    int16_t s = (int16_t)(constrain(ornek() * SES, -1.0, 1.0) * 32000);
    tampon[2 * i] = s;
    tampon[2 * i + 1] = s;
  }
#if YENI_I2S
  i2s.write((uint8_t*)tampon, sizeof(tampon));
#else
  size_t yazilan = 0;
  i2s_write(I2S_NUM_0, tampon, sizeof(tampon), &yazilan, portMAX_DELAY);
#endif
}

// ==================== DURUM MAKİNESİ ====================
void gec(Durum yeni) {
  durum = yeni;
  durumBasi = millis();
  sesZamani = 0;
  if (yeni == BEKLE) Serial.println("HAZIR");
  if (yeni == SARJ) { guc = 0; Serial.println("SARJ"); }
  if (yeni == ATES) {
    atesSuresi = ATES_EN_AZ + (unsigned long)(guc * (ATES_EN_COK - ATES_EN_AZ));
    Serial.print("ATES guc=");
    Serial.println((int)(guc * 100));
  }
  if (yeni == SOGU) Serial.println("SOGUMA");
}

bool dugmeBasili() {                        // 25 ms değişmeyen seviye geçerlidir
  static bool kararli = false, sonOkuma = false;
  static unsigned long degisti = 0;
  bool simdi = digitalRead(PIN_DUGME) == LOW;
  if (simdi != sonOkuma) { sonOkuma = simdi; degisti = millis(); }
  if (millis() - degisti > 25) kararli = simdi;
  return kararli;
}

void durumGuncelle() {
  unsigned long gecen = millis() - durumBasi;
  bool basili = dugmeBasili();
  switch (durum) {
    case BEKLE:
      if (basili || otoGuc > 0) gec(SARJ);
      break;
    case SARJ:
      guc = gecen >= SARJ_MS ? 1.0 : gecen / (float)SARJ_MS;
      if (otoGuc > 0) {
        if (guc >= otoGuc) { otoGuc = 0; gec(ATES); }
      } else if (!basili) {
        if (guc > 0.12) gec(ATES); else gec(BEKLE);   // çok kısa dokunuş ateşlemez
      }
      break;
    case ATES:
      if (gecen >= atesSuresi) gec(SOGU);
      break;
    case SOGU:
      if (gecen >= SOGUMA_MS && !basili) gec(BEKLE);
      break;
  }
  gecen = millis() - durumBasi;
  bool duman = durum == SARJ && guc > 0.6 && gecen < 5000;          // ateşten önce ilk duman
  digitalWrite(PIN_BUHAR, (durum == ATES || duman) ? HIGH : LOW);
  digitalWrite(PIN_FAN, durum != BEKLE ? HIGH : LOW);
  digitalWrite(PIN_TITRESIM, durum == ATES ? HIGH : LOW);
}

// ==================== IŞIK ====================
void isik() {
  unsigned long t = millis(), gecen = t - durumBasi;
  for (int i = 0; i < LED_SAYISI; i++) {
    float r = 0, g = 0, b = 0;
    if (durum == BEKLE) {                   // nefes alan soluk mavi
      float n = 0.5 + 0.5 * sinf(t / 900.0);
      g = 5 + 15 * n;
      b = 12 + 34 * n;
    } else if (durum == SARJ) {             // halka sırayla dolar, dolan LED'ler titreşir
      float k = constrain(guc * LED_SAYISI - i, 0.0, 1.0);
      float p = 0.78 + 0.22 * sinf(t / 28.0 + i);
      r = 120 * k * guc * p;
      g = 185 * k * p;
      b = 255 * k * p;
    } else if (durum == ATES && gecen < 90) {   // ilk patlama: beyaz
      r = 255; g = 245; b = 220;
    } else if (durum == ATES) {             // alev: her LED kendi sıcaklığında oynar
      float son = constrain(((long)atesSuresi - (long)gecen) / 250.0, 0.0, 1.0);
      sicaklik[i] += (random(70, 256) / 255.0 - sicaklik[i]) * 0.35;
      float s = sicaklik[i] * son;
      r = 255 * s;
      g = 115 * s * s;
      b = 14 * s * s * s;
    } else {                                // soğuma: kor gibi söner
      float k = constrain(1.0 - gecen / (float)SOGUMA_MS, 0.0, 1.0);
      r = 130 * k * k;
      g = 18 * k * k;
      b = 26 * (1 - k);
    }
    halka.setPixelColor(i, halka.Color((int)r, (int)g, (int)b));
  }
  halka.show();
}

// ==================== TELEFONDAN ATEŞLEME (isteğe bağlı) ====================
const char SAYFA[] PROGMEM = R"HTML(<!doctype html><html lang="tr"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Repulsor</title>
<style>body{margin:0;min-height:100vh;display:grid;place-content:center;gap:28px;text-align:center;background:#05080d;color:#bfe9ff;font-family:system-ui}button{width:210px;height:210px;border-radius:50%;border:3px solid #ff9a3c;background:radial-gradient(#ffd9a0,#ff7a18 45%,#3a1200);color:#fff;font-size:26px;letter-spacing:3px}input{width:210px}</style>
<h1>REPULSOR</h1><button onclick="fetch('/ates?guc='+g.value)">ATEŞ</button><input id="g" type="range" min="15" max="100" value="100"></html>)HTML";

void sayfaIstegi() { sunucu.send(200, "text/html; charset=utf-8", SAYFA); }

void atesIstegi() {                         // http://repulsor.local/ates?guc=80
  int g = sunucu.hasArg("guc") ? sunucu.arg("guc").toInt() : 100;
  if (durum != BEKLE) { sunucu.send(409, "text/plain", "mesgul"); return; }
  otoGuc = constrain(g, 15, 100) / 100.0;
  sunucu.send(200, "text/plain", "ates");
}

void durumIstegi() {
  String j = "{\"durum\":" + String((int)durum) + ",\"guc\":" + String((int)(guc * 100)) + "}";
  sunucu.send(200, "application/json", j);
}

void ag() {                                 // bağlantı gelene kadar beklemez, atışı geciktirmez
  if (strlen(WIFI_AD) == 0 || WiFi.status() != WL_CONNECTED) return;
  if (!agHazir) {
    agHazir = true;
    MDNS.begin("repulsor");
    sunucu.begin();
    Serial.print("Telefondan ac: http://");
    Serial.println(WiFi.localIP());
  }
  sunucu.handleClient();
}

// ==================== ANA PROGRAM ====================
void setup() {
  Serial.begin(115200);
  pinMode(PIN_DUGME, INPUT_PULLUP);
  pinMode(PIN_BUHAR, OUTPUT);
  pinMode(PIN_FAN, OUTPUT);
  pinMode(PIN_TITRESIM, OUTPUT);
  halka.begin();
  halka.setBrightness(PARLAKLIK);
  halka.show();
  sesBaslat();
  if (strlen(WIFI_AD) > 0) {
    WiFi.mode(WIFI_STA);
    WiFi.begin(WIFI_AD, WIFI_SIFRE);
    sunucu.on("/", sayfaIstegi);
    sunucu.on("/ates", atesIstegi);
    sunucu.on("/durum", durumIstegi);
  }
  gec(BEKLE);
}

void loop() {
  durumGuncelle();
  isik();
  if (sesVar) sesYaz(); else delay(10);
  ag();
}
