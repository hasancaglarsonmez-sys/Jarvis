"""Devre şeması üretimi: Wokwi diagram.json (simülasyon), SVG bağlantı şeması ve parça listesi.

Wokwi (wokwi.com veya VS Code eklentisi) ile devreyi gerçek donanım olmadan simüle edebilirsiniz.
"""

from __future__ import annotations

import html
import json
from dataclasses import dataclass
from typing import Any

BOARDS: dict[str, dict[str, Any]] = {
    "uno": {"fqbn": "arduino:avr:uno", "wokwi": "wokwi-arduino-uno", "name": "Arduino Uno",
            "core": "arduino:avr", "logic": "5V"},
    "nano": {"fqbn": "arduino:avr:nano", "wokwi": "wokwi-arduino-nano", "name": "Arduino Nano",
             "core": "arduino:avr", "logic": "5V"},
    "mega": {"fqbn": "arduino:avr:mega", "wokwi": "wokwi-arduino-mega",
             "name": "Arduino Mega 2560", "core": "arduino:avr", "logic": "5V"},
    "leonardo": {"fqbn": "arduino:avr:leonardo", "wokwi": "wokwi-arduino-uno",
                 "name": "Arduino Leonardo", "core": "arduino:avr", "logic": "5V"},
    "esp32": {"fqbn": "esp32:esp32:esp32", "wokwi": "board-esp32-devkit-c-v4",
              "name": "ESP32 DevKit", "core": "esp32:esp32", "logic": "3.3V",
              "url": "https://espressif.github.io/arduino-esp32/package_esp32_index.json"},
    "esp32s3": {"fqbn": "esp32:esp32:esp32s3", "wokwi": "board-esp32-s3-devkitc-1",
                "name": "ESP32-S3 DevKit", "core": "esp32:esp32", "logic": "3.3V",
                "url": "https://espressif.github.io/arduino-esp32/package_esp32_index.json"},
    "esp8266": {"fqbn": "esp8266:esp8266:nodemcuv2", "wokwi": "board-esp32-devkit-c-v4",
                "name": "NodeMCU ESP8266", "core": "esp8266:esp8266", "logic": "3.3V",
                "url": "https://arduino.esp8266.com/stable/package_esp8266com_index.json"},
    "pico": {"fqbn": "rp2040:rp2040:rpipico", "wokwi": "wokwi-pi-pico",
             "name": "Raspberry Pi Pico", "core": "rp2040:rp2040", "logic": "3.3V",
             "url": "https://github.com/earlephilhower/arduino-pico/releases/download/"
                    "global/package_rp2040_index.json"},
}

PART_NAMES = {
    "wokwi-led": "LED", "wokwi-resistor": "Direnç", "wokwi-pushbutton": "Buton",
    "wokwi-servo": "Servo motor (SG90)", "wokwi-hc-sr04": "HC-SR04 ultrasonik sensör",
    "wokwi-dht22": "DHT22 sıcaklık/nem sensörü", "wokwi-lcd1602": "16x2 LCD (I2C)",
    "board-ssd1306": "0.96\" OLED (SSD1306, I2C)", "wokwi-buzzer": "Buzzer",
    "wokwi-potentiometer": "Potansiyometre", "wokwi-relay-module": "Röle modülü",
    "wokwi-neopixel": "WS2812 NeoPixel", "wokwi-led-ring": "NeoPixel halka",
    "wokwi-photoresistor-sensor": "LDR ışık sensörü", "wokwi-pir-motion-sensor": "PIR hareket sensörü",
    "wokwi-ir-receiver": "IR alıcı", "wokwi-membrane-keypad": "4x4 tuş takımı",
    "wokwi-7segment": "7 segment gösterge", "wokwi-rgb-led": "RGB LED",
    "wokwi-slide-switch": "Kaydırmalı anahtar", "wokwi-stepper-motor": "Step motor",
    "wokwi-a4988": "A4988 step sürücü", "wokwi-microsd-card": "microSD kart modülü",
    "wokwi-ds1307": "DS1307 RTC", "wokwi-mpu6050": "MPU6050 ivmeölçer/jiroskop",
    "wokwi-hx711": "HX711 yük hücresi yükselteci", "wokwi-analog-joystick": "Analog joystick",
    "wokwi-ili9341": "ILI9341 TFT ekran", "wokwi-max7219-matrix": "MAX7219 LED matris",
    "wokwi-ky-040": "KY-040 döner enkoder", "wokwi-gas-sensor": "MQ gaz sensörü",
    "wokwi-ntc-temperature-sensor": "NTC sıcaklık sensörü", "wokwi-ds18b20": "DS18B20 sıcaklık sensörü",
    "wokwi-dc-motor": "DC motor", "wokwi-tm1637-7segment": "TM1637 4 hane gösterge",
    "wokwi-breadboard": "Breadboard", "wokwi-breadboard-half": "Yarım breadboard",
}

POWER_COLORS = {"gnd": "black", "5v": "red", "vcc": "red", "vin": "red", "3v3": "orange",
                "3.3v": "orange", "v+": "red", "v-": "black"}
WIRE_COLORS = ["green", "blue", "yellow", "purple", "cyan", "magenta", "orange", "gray",
               "white", "limegreen"]
SVG_COLORS = {"black": "#222", "red": "#e53935", "orange": "#fb8c00", "green": "#43a047",
              "blue": "#1e88e5", "yellow": "#fdd835", "purple": "#8e24aa", "cyan": "#00acc1",
              "magenta": "#d81b60", "gray": "#757575", "white": "#bdbdbd",
              "limegreen": "#7cb342", "brown": "#6d4c41", "violet": "#7e57c2"}


@dataclass
class Conn:
    a_part: str
    a_pin: str
    b_part: str
    b_pin: str
    color: str


def _split(ep: str) -> tuple[str, str]:
    part, _, pin = ep.partition(":")
    return part.strip(), pin.strip()


def wire_color(pin_a: str, pin_b: str, i: int, given: str | None) -> str:
    if given:
        return given
    for p in (pin_a, pin_b):
        c = POWER_COLORS.get(p.lower().split(".")[0])
        if c:
            return c
    return WIRE_COLORS[i % len(WIRE_COLORS)]


def normalize(board: str, components: list[dict], connections: list[dict]):
    b = BOARDS.get(board.lower(), BOARDS["uno"])
    board_id = {"uno": "uno", "nano": "nano", "mega": "mega"}.get(board.lower(), "mcu")
    conns: list[Conn] = []
    for i, c in enumerate(connections):
        a = c.get("from") or c.get("a") or ""
        z = c.get("to") or c.get("b") or ""
        ap, apin = _split(a)
        bp, bpin = _split(z)
        # 'board' / 'arduino' / 'mcu' takma adlarını kart id'sine eşle
        alias = {"board", "arduino", "mcu", "esp32", "esp", "pico", "uno", "nano", "mega", "kart"}
        if ap.lower() in alias:
            ap = board_id
        if bp.lower() in alias:
            bp = board_id
        conns.append(Conn(ap, apin, bp, bpin, wire_color(apin, bpin, i, c.get("color"))))
    return b, board_id, conns


def wokwi_diagram(board: str, components: list[dict], connections: list[dict]) -> dict:
    b, board_id, conns = normalize(board, components, connections)
    parts = [{"type": b["wokwi"], "id": board_id, "top": 0, "left": 0, "attrs": {}}]
    for i, comp in enumerate(components):
        cid = comp.get("id") or f"part{i + 1}"
        attrs = {str(k): str(v) for k, v in (comp.get("attrs") or {}).items()}
        if comp.get("value") and "value" not in attrs:
            attrs["value"] = str(comp["value"])
        col, row = i % 3, i // 3
        parts.append({"type": comp.get("type", "wokwi-led"), "id": cid,
                      "top": -180 + row * 140, "left": 330 + col * 150, "attrs": attrs})
    return {
        "version": 1, "author": "Jarvis", "editor": "wokwi", "parts": parts,
        "connections": [[f"{c.a_part}:{c.a_pin}", f"{c.b_part}:{c.b_pin}", c.color, []]
                        for c in conns],
        "dependencies": {},
    }


def bom(board: str, components: list[dict], extra: list[dict] | None = None) -> list[dict]:
    b = BOARDS.get(board.lower(), BOARDS["uno"])
    items: dict[str, dict] = {b["name"]: {"part": b["name"], "qty": 1, "note": ""}}
    for comp in components:
        t = comp.get("type", "")
        name = comp.get("label") or PART_NAMES.get(t, t.replace("wokwi-", ""))
        attrs = comp.get("attrs") or {}
        if t == "wokwi-resistor":
            name = f"Direnç {attrs.get('value', comp.get('value', ''))}Ω".replace("ΩΩ", "Ω")
        if t == "wokwi-led" and attrs.get("color"):
            name = f"LED ({attrs['color']})"
        it = items.setdefault(name, {"part": name, "qty": 0, "note": comp.get("note", "")})
        it["qty"] += 1
    items.setdefault("Jumper kablolar", {"part": "Jumper kablolar", "qty": 1,
                                          "note": "erkek-erkek / erkek-dişi set"})
    items.setdefault("Breadboard", {"part": "Breadboard", "qty": 1, "note": ""})
    for e in extra or []:
        items[e.get("part", "?")] = {"part": e.get("part", "?"), "qty": e.get("qty", 1),
                                     "note": e.get("note", "")}
    return list(items.values())


def render_svg(board: str, components: list[dict], connections: list[dict],
               title: str = "") -> str:
    """Okunabilir bir bağlantı şeması (blok diyagram) çizer."""
    b, board_id, conns = normalize(board, components, connections)
    labels = {board_id: b["name"]}
    for i, comp in enumerate(components):
        cid = comp.get("id") or f"part{i + 1}"
        t = comp.get("type", "")
        lab = comp.get("label") or PART_NAMES.get(t, t.replace("wokwi-", ""))
        attrs = comp.get("attrs") or {}
        if attrs.get("value"):
            lab += f" {attrs['value']}"
        if attrs.get("color"):
            lab += f" ({attrs['color']})"
        labels[cid] = lab
    pins: dict[str, list[str]] = {}
    for c in conns:
        for part, pin in ((c.a_part, c.a_pin), (c.b_part, c.b_pin)):
            lst = pins.setdefault(part, [])
            if pin not in lst:
                lst.append(pin)
    order = [board_id] + [p for p in pins if p != board_id]
    for p in labels:
        if p not in order:
            order.append(p)
            pins.setdefault(p, [])

    PIN_H, HEAD, BOX_W = 20, 34, 170
    boxes: dict[str, tuple[int, int, int, int]] = {}
    anchors: dict[tuple[str, str], tuple[int, int, str]] = {}
    # Kart solda, bileşenler sağda iki sütunda
    bh = HEAD + max(1, len(pins.get(board_id, []))) * PIN_H + 14
    boxes[board_id] = (40, 70, BOX_W + 20, bh)
    col_x = [420, 680]
    col_y = [70, 70]
    for i, p in enumerate(order[1:]):
        h = HEAD + max(1, len(pins[p])) * PIN_H + 14
        c = 0 if col_y[0] <= col_y[1] else 1
        boxes[p] = (col_x[c], col_y[c], BOX_W, h)
        col_y[c] += h + 30
    for p, (x, y, w, h) in boxes.items():
        for j, pin in enumerate(pins.get(p, [])):
            py = y + HEAD + j * PIN_H + 10
            if p == board_id:
                anchors[(p, pin)] = (x + w, py, "right")
            else:
                anchors[(p, pin)] = (x, py, "left")
    width = 900
    height = max(max(y + h for x, y, w, h in boxes.values()) + 40, 300)
    out = [f'<svg xmlns="http://www.w3.org/2000/svg" width="{width}" height="{height}" '
           f'viewBox="0 0 {width} {height}" font-family="Segoe UI, Arial, sans-serif">',
           '<rect width="100%" height="100%" fill="#0b1220"/>',
           f'<text x="40" y="38" fill="#7fdcff" font-size="20" font-weight="bold">'
           f'{html.escape(title or "Devre Şeması")}</text>',
           f'<text x="40" y="58" fill="#8aa" font-size="12">{html.escape(b["name"])} · '
           f'mantık seviyesi {b["logic"]} · Jarvis tarafından üretildi</text>']
    # Kablolar (kutuların altında kalsın)
    for i, c in enumerate(conns):
        a = anchors.get((c.a_part, c.a_pin))
        z = anchors.get((c.b_part, c.b_pin))
        if not a or not z:
            continue
        col = SVG_COLORS.get(c.color, c.color)
        (x1, y1, s1), (x2, y2, s2) = a, z
        d1 = 60 if s1 == "right" else -60
        d2 = 60 if s2 == "right" else -60
        out.append(f'<path d="M{x1},{y1} C{x1 + d1},{y1} {x2 + d2},{y2} {x2},{y2}" '
                   f'stroke="{col}" stroke-width="3" fill="none" opacity="0.9"/>')
    for p, (x, y, w, h) in boxes.items():
        is_board = p == board_id
        fill = "#12324a" if is_board else "#1b2433"
        stroke = "#29b6f6" if is_board else "#546e7a"
        out.append(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="10" fill="{fill}" '
                   f'stroke="{stroke}" stroke-width="2"/>')
        out.append(f'<text x="{x + 10}" y="{y + 22}" fill="#e0f7ff" font-size="13" '
                   f'font-weight="bold">{html.escape(labels.get(p, p))}</text>')
        out.append(f'<text x="{x + w - 8}" y="{y + 22}" fill="#78909c" font-size="10" '
                   f'text-anchor="end">{html.escape(p)}</text>')
        for j, pin in enumerate(pins.get(p, [])):
            ax, ay, side = anchors[(p, pin)]
            out.append(f'<circle cx="{ax}" cy="{ay}" r="4" fill="#ffd54f"/>')
            tx = ax - 10 if side == "right" else ax + 10
            anchor = "end" if side == "right" else "start"
            out.append(f'<text x="{tx}" y="{ay + 4}" fill="#cfd8dc" font-size="12" '
                       f'text-anchor="{anchor}">{html.escape(pin)}</text>')
    out.append("</svg>")
    return "\n".join(out)


def wiring_table(board: str, components: list[dict], connections: list[dict]) -> list[str]:
    _, _, conns = normalize(board, components, connections)
    return [f"| {c.a_part}:{c.a_pin} | {c.b_part}:{c.b_pin} | {c.color} |" for c in conns]


def readme(name: str, board: str, description: str, components: list[dict],
           connections: list[dict], libraries: list[str], notes: str,
           extra_bom: list[dict] | None = None) -> str:
    b = BOARDS.get(board.lower(), BOARDS["uno"])
    lines = [f"# {name}", "", description or "", "",
             f"**Kart:** {b['name']} (`{b['fqbn']}`) — mantık seviyesi {b['logic']}", "",
             "## Malzeme listesi (BOM)", "", "| Parça | Adet | Not |", "|---|---|---|"]
    for it in bom(board, components, extra_bom):
        lines.append(f"| {it['part']} | {it['qty']} | {it.get('note', '')} |")
    lines += ["", "## Bağlantılar", "", "| Nereden | Nereye | Kablo |", "|---|---|---|"]
    lines += wiring_table(board, components, connections)
    lines += ["", "![Bağlantı şeması](wiring.svg)", ""]
    if libraries:
        lines += ["## Kütüphaneler", ""] + [f"- {l}" for l in libraries] + [""]
    if notes:
        lines += ["## Notlar ve güvenlik", "", notes, ""]
    lines += [
        "## Simülasyon (Wokwi)", "",
        "1. https://wokwi.com adresinde yeni bir proje açın (aynı kart).",
        "2. `sketch.ino` sekmesine bu klasördeki `.ino` kodunu, `diagram.json` sekmesine "
        "`diagram.json` içeriğini yapıştırın.",
        "3. Kütüphaneler için `libraries.txt` içeriğini Wokwi'nin Library Manager'ına ekleyin.",
        "   (VS Code'da Wokwi eklentisi varsa: derledikten sonra `wokwi.toml` ile doğrudan "
        "çalışır.)", "",
        "## Yükleme", "",
        f"`arduino-cli compile --fqbn {b['fqbn']} --output-dir build .` ve "
        f"`arduino-cli upload -p <PORT> --fqbn {b['fqbn']} --input-dir build .` "
        "— ya da Jarvis'e \"karta yükle\" deyin.", ""]
    return "\n".join(lines)


def wokwi_toml(sketch_name: str, board: str) -> str:
    b = BOARDS.get(board.lower(), BOARDS["uno"])
    if b["core"].startswith("arduino:avr"):
        fw = f"build/{sketch_name}.ino.hex"
    elif b["core"].startswith("rp2040"):
        fw = f"build/{sketch_name}.ino.uf2"
    else:
        fw = f"build/{sketch_name}.ino.merged.bin"
    return (f"[wokwi]\nversion = 1\nfirmware = '{fw}'\nelf = 'build/{sketch_name}.ino.elf'\n")


def to_json(obj) -> str:
    return json.dumps(obj, ensure_ascii=False, indent=2)
