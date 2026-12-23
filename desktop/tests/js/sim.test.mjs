// Kartsız simülatör testleri (desktop klasöründe): node --test tests/js/*.test.mjs
// Raspberry Pi testleri yerel bir Pyodide paketi ister: PYODIDE_DIR=/yol/pyodide/ (yoksa atlanır).
import { test } from "node:test";
import assert from "node:assert/strict";
import { transpile } from "../../jarvis/ui/static/js/sim/arduino.js";
import { runArduino } from "../../jarvis/ui/static/js/sim/runtime.js";
import { formatSummary } from "../../jarvis/ui/static/js/sim/state.js";
import { detectKind, pickSimFile } from "../../jarvis/ui/static/js/sim/index.js";

const run = (code, inputs = [], seconds = 3, board = "uno") => runArduino({ code, fast: true, seconds, inputs, board });

test("blink: D13 her 500 ms'de değişir, seri çıktı ve F() makrosu", async () => {
  const s = await run(`#define LED_PIN 13
void setup() { pinMode(LED_PIN, OUTPUT); Serial.begin(9600); Serial.println(F("Basladi")); }
void loop() { digitalWrite(LED_PIN, HIGH); delay(500); digitalWrite(LED_PIN, LOW); delay(500); }`, [], 3);
  assert.equal(s.error, null);
  assert.equal(s.serial, "Basladi\r\n");
  assert.equal(s.pins.D13.mode, "OUTPUT");
  assert.equal(s.pins.D13.changes, 6);
  assert.deepEqual(s.pins.D13.samples.slice(0, 3), [[0, 1], [500, 0], [1000, 1]]);
});

test("buton (INPUT_PULLUP) zamanlanmış basmalarla sayar", async () => {
  const s = await run(`const int buttonPin = 2; const int ledPin = 13; int count = 0;
void setup() { pinMode(ledPin, OUTPUT); pinMode(buttonPin, INPUT_PULLUP); Serial.begin(9600); }
void loop() {
  if (digitalRead(buttonPin) == LOW) { digitalWrite(ledPin, HIGH); count++; Serial.print("Basildi: "); Serial.println(count);
    while (digitalRead(buttonPin) == LOW) { delay(10); } }
  else { digitalWrite(ledPin, LOW); }
}`, [{ at: 1000, pin: 2, value: 0 }, { at: 1300, pin: 2, value: 1 }, { at: 2000, pin: 2, value: 0 }, { at: 2100, pin: 2, value: 1 }]);
  assert.equal(s.serial, "Basildi: 1\r\nBasildi: 2\r\n");
  assert.equal(s.pins.D2.final, 1);
});

test("park sensörü: HC-SR04 mesafesi, LCD ve buzzer", async () => {
  const s = await run(`#include <Wire.h>
#include <LiquidCrystal_I2C.h>
LiquidCrystal_I2C lcd(0x27, 16, 2);
const int trigPin = 9; const int echoPin = 10; const int buzzer = 8;
long duration; int distance;
void setup() { pinMode(trigPin, OUTPUT); pinMode(echoPin, INPUT); lcd.init(); lcd.backlight(); Serial.begin(9600); }
void loop() {
  digitalWrite(trigPin, LOW); delayMicroseconds(2); digitalWrite(trigPin, HIGH); delayMicroseconds(10); digitalWrite(trigPin, LOW);
  duration = pulseIn(echoPin, HIGH);
  distance = duration * 0.034 / 2;
  lcd.clear(); lcd.setCursor(0, 0); lcd.print("Mesafe: "); lcd.print(distance); lcd.print(" cm");
  if (distance < 20) { tone(buzzer, 1000, 100); lcd.setCursor(0,1); lcd.print("DIKKAT!"); }
  Serial.print("Mesafe: "); Serial.println(distance);
  delay(300);
}`, [{ at: 0, distance_cm: 50 }, { at: 1500, distance_cm: 12 }]);
  assert.match(s.serial, /^Mesafe: 50\r\n/);
  assert.match(s.serial, /Mesafe: 12\r\n$/);
  const lcd = Object.values(s.comps).find((c) => c.kind === "lcd");
  assert.deepEqual(lcd.rows.map((l) => l.trimEnd()), ["Mesafe: 12 cm", "DIKKAT!"]);
  const tone = Object.values(s.comps).find((c) => c.kind === "tone");
  assert.ok(tone.events.some(([, f]) => f === 1000));
});

test("servo, DHT22, tamsayı bölme, enum, static, millis", async () => {
  const servo = await run(`#include <Servo.h>
Servo myservo; int pos = 0;
void setup() { myservo.attach(9); Serial.begin(9600); Serial.println(7 / 2); }
void loop() { for (pos = 0; pos <= 180; pos += 90) { myservo.write(pos); delay(100); } }`, [], 1);
  assert.equal(servo.serial.split("\r\n")[0], "3");
  const angles = servo.comps["servo:D9"].moves.map((m) => m[1]);
  assert.deepEqual(angles.slice(angles.indexOf(0), angles.indexOf(0) + 3), [0, 90, 180]);

  const dht = await run(`#include "DHT.h"
#define DHTPIN 2
DHT dht(DHTPIN, DHT22);
void setup() { Serial.begin(115200); dht.begin(); }
void loop() { delay(2000); float t = dht.readTemperature(); Serial.print(t, 1); Serial.println(" C"); }`, [{ at: 0, temp: 27.5, hum: 61 }], 2.5);
  assert.equal(dht.serial, "27.5 C\r\n");

  const nb = await run(`unsigned long prev = 0; const long interval = 250; int state = LOW;
enum Mode { IDLE, RUN = 5, STOP };
Mode m = IDLE;
void setup() { pinMode(13, OUTPUT); Serial.begin(9600); }
void loop() { static int ticks = 0; unsigned long now = millis();
  if (now - prev >= interval) { prev = now; state = !state; digitalWrite(13, state); ticks++;
    if (ticks == 4) { Serial.println(String("t=") + ticks + " m=" + m + " s=" + STOP); m = RUN; } } }`, [], 1.2);
  assert.equal(nb.serial, "t=4 m=0 s=6\r\n");
  assert.ok(nb.pins.D13.changes >= 4);
});

test("seri komutlar ve analog giriş (potansiyometre)", async () => {
  const s = await run(`String cmd;
void setup(){ Serial.begin(9600); pinMode(13, OUTPUT); }
void loop(){ if (Serial.available() > 0) { cmd = Serial.readStringUntil('\\n'); cmd.trim();
  if (cmd == "on") { digitalWrite(13, HIGH); Serial.println("LED ACIK"); } else { Serial.print("?"); Serial.println(cmd); } } }`,
  [{ at: 500, serial: "on\n" }, { at: 1500, serial: "xyz\n" }], 2);
  assert.equal(s.serial, "LED ACIK\r\n?xyz\r\n");
  assert.equal(s.pins.D13.final, 1);
  const p = await run(`void setup(){ Serial.begin(9600); }
void loop(){ int v = analogRead(A0); analogWrite(9, v / 4); Serial.println(v / 4); delay(500); }`, [{ at: 0, pin: "A0", value: 800, analog: true }], 0.6);
  assert.equal(p.serial.split("\r\n")[0], "200");
});

test("NeoPixel, OLED ve kesme (attachInterrupt)", async () => {
  const neo = await run(`#include <Adafruit_NeoPixel.h>
Adafruit_NeoPixel px(4, 6, NEO_GRB + NEO_KHZ800);
void setup() { px.begin(); for (int i = 0; i < 4; i++) px.setPixelColor(i, px.Color(0, 150, 0)); px.show(); }
void loop() {}`, [], 0.3);
  const strip = Object.values(neo.comps).find((c) => c.kind === "pixels");
  assert.equal(strip.colors.length, 4);
  const isr = await run(`volatile int n = 0;
void say() { n++; }
void setup() { Serial.begin(9600); pinMode(2, INPUT_PULLUP); attachInterrupt(digitalPinToInterrupt(2), say, FALLING); }
void loop() { delay(500); Serial.print("Kesme: "); Serial.println(n); }`, [{ at: 200, pin: 2, value: 0 }, { at: 300, pin: 2, value: 1 }, { at: 700, pin: 2, value: 0 }], 1.1);
  assert.equal(isr.serial, "Kesme: 1\r\nKesme: 2\r\n");
});

test("çevirici: yorumlar, dizeler ve tür adları bozulmaz; sonsuz döngü zaman aşımına uğramaz", async () => {
  const t = transpile(`// int x = 5;
int interval = 10; /* "yorum" */ char msg[] = "a // b";
void setup() { Serial.begin(9600); Serial.println(msg); }
void loop() { while (true) { } }`);
  assert.match(t.code, /let interval = 10/);
  assert.ok(!t.code.includes("let erval"));
  const s = await run(t.source ?? `int interval = 10; char msg[] = "a // b";
void setup() { Serial.begin(9600); Serial.println(msg); }
void loop() { while (true) { } }`, [], 0.5);
  assert.equal(s.serial, "a // b\r\n");
  assert.equal(s.error, null);
});

test("hatalı kod anlaşılır Türkçe hata verir; özet metni", async () => {
  const s = await run(`void setup() { pinMode(13, OUTPUT); }
void loop() { digitalWrite(13, HIGH); bilinmeyen(); }`, [], 0.5);
  assert.match(String(s.error), /bilinmeyen/);
  const txt = formatSummary(await run(`void setup(){pinMode(13,OUTPUT);} void loop(){digitalWrite(13,!digitalRead(13));delay(100);}`, [], 0.5), { name: "blink", kind: "arduino" });
  assert.match(txt, /blink/);
  assert.match(txt, /D13/);
});

test("dosya seçimi ve tür algılama", () => {
  assert.deepEqual(pickSimFile([{ name: "README.md" }, { name: "a.ino" }]).kind, "arduino");
  assert.equal(pickSimFile([{ name: "test_x.py" }, { name: "lib.py" }, { name: "main.py" }]).file.name, "main.py");
  assert.equal(pickSimFile([{ name: "notes.txt" }]), null);
  assert.equal(detectKind({ code: "from gpiozero import LED" }), "pi");
  assert.equal(detectKind({ code: "void setup(){}\nvoid loop(){}" }), "arduino");
});

const PYO = process.env.PYODIDE_DIR;
test("Raspberry Pi: gpiozero buton geri çağrısı, servo, mesafe; RPi.GPIO PWM", { skip: !PYO && "PYODIDE_DIR yok" }, async () => {
  const { runPi } = await import("../../jarvis/ui/static/js/sim/pi.js");
  const base = PYO.endsWith("/") ? PYO : PYO + "/";
  const s = await runPi({ code: `from gpiozero import LED, Button, Servo, DistanceSensor
from time import sleep
from signal import pause
led = LED(17)
btn = Button(2)
def pressed():
    print("Basildi")
    led.toggle()
btn.when_pressed = pressed
servo = Servo(18)
sensor = DistanceSensor(echo=24, trigger=23)
servo.max()
print("mesafe %.2f m" % sensor.distance)
pause()
`, fast: true, seconds: 1, inputs: [{ at: 300, pin: "GPIO2", value: 0 }, { at: 500, pin: "GPIO2", value: 1 }, { at: 0, distance_cm: 42 }], pyodideUrl: "file://" + base, indexURL: base });
  assert.equal(s.error, null);
  assert.match(s.serial, /mesafe 0\.42 m/);
  assert.match(s.serial, /Basildi/);
  assert.equal(s.pins.GPIO17.final, 1);
  const r = await runPi({ code: `import RPi.GPIO as GPIO
import time
GPIO.setmode(GPIO.BCM)
GPIO.setup(18, GPIO.OUT)
p = GPIO.PWM(12, 50)
p.start(7.5)
for i in range(4):
    GPIO.output(18, i % 2)
    time.sleep(0.25)
print("bitti")
`, fast: true, seconds: 2, pyodideUrl: "file://" + base, indexURL: base });
  assert.equal(r.error, null);
  assert.match(r.serial, /bitti/);
  assert.equal(r.pins.GPIO18.changes >= 3, true);
  const servo = Object.values(r.comps).find((c) => c.kind === "servo");
  assert.equal(Math.round(servo.angle), 90);
});
