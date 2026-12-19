import json

from jarvis.tools import arduino, circuit, files


COMPONENTS = [
    {"id": "led1", "type": "wokwi-led", "attrs": {"color": "red"}},
    {"id": "r1", "type": "wokwi-resistor", "attrs": {"value": "220"}},
]
CONNECTIONS = [
    {"from": "board:13", "to": "r1:1"},
    {"from": "r1:2", "to": "led1:A"},
    {"from": "led1:C", "to": "board:GND.1"},
]


def test_wokwi_diagram_and_svg():
    d = circuit.wokwi_diagram("uno", COMPONENTS, CONNECTIONS)
    assert d["parts"][0]["type"] == "wokwi-arduino-uno"
    assert d["connections"][0][:2] == ["uno:13", "r1:1"]
    assert d["connections"][2][2] == "black"  # GND kablosu siyah
    svg = circuit.render_svg("uno", COMPONENTS, CONNECTIONS, "Blink")
    assert svg.startswith("<svg") and "GND.1" in svg and svg.count("<path") == 3
    rows = circuit.bom("uno", COMPONENTS)
    assert any("220" in r["part"] for r in rows)


def test_arduino_project_files(tmp_path, monkeypatch):
    monkeypatch.setattr(files, "_WORKSPACE", tmp_path)
    res = arduino.arduino_project("Blink LED", "uno", "void setup(){}\nvoid loop(){}",
                                  "LED yakıp söndürür", COMPONENTS, CONNECTIONS, ["Servo"],
                                  "LED'e mutlaka direnç bağlayın.")
    root = tmp_path / "arduino" / "Blink_LED"
    assert (root / "Blink_LED.ino").exists()
    assert json.loads((root / "diagram.json").read_text())["version"] == 1
    assert "build/Blink_LED.ino.hex" in (root / "wokwi.toml").read_text()
    assert (root / "libraries.txt").read_text().strip() == "Servo"
    readme = (root / "README.md").read_text()
    assert "Malzeme listesi" in readme and "| uno:13 | r1:1 |" in readme
    assert res.data["path"] == str(root)
