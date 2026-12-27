"""Ajanda: Türkçe zaman sözleri (telefonla aynı), kalıcılık, kaçan ve tekrarlayan hatırlatmalar, araçlar."""
import asyncio
import datetime as dt
import json
from pathlib import Path

import pytest

from jarvis.agent import agenda as A

CASES = json.loads((Path(__file__).parent / "fixtures" / "when_cases.json").read_text(encoding="utf-8"))


def ts(s: str) -> float:
    return dt.datetime.strptime(s, "%Y-%m-%d %H:%M").timestamp()


def hm(t: float) -> str:
    return dt.datetime.fromtimestamp(t).strftime("%Y-%m-%d %H:%M")


NOW = ts(CASES["now"])


@pytest.mark.parametrize("case", CASES["when"], ids=lambda c: c[0])
def test_when_same_as_phone(case):
    text, want, *more = case
    w = A.parse_when(text, NOW)
    assert (hm(w["at"]) if w else None) == want
    if w:
        assert [w["repeat"], w["rest"]] == more


def test_reminder_sentences_same_as_phone():
    for said, want in CASES["reminder"]:
        r = A.parse_reminder(said, NOW)
        assert (r and {**r, "at": hm(r["at"])}) == want, said
    for text, want in CASES["due"]:
        assert A.due_text({"text": text, "at": ts("2026-12-28 07:05")}, "patron") == want
    for at, rep, now, want in CASES["next"]:
        n = A.next_time(ts(at), rep, ts(now))
        assert (hm(n) if n else None) == want, (at, rep)
    for at, rep, want in CASES["text"]:
        assert A.when_text(ts(at), NOW, rep) == want
    def item(x):
        return {"text": x[0], "at": ts(x[1]), "repeat": x[2], "kind": x[4] if len(x) > 4 else ""}
    for c in CASES["noted"]:
        assert A.noted_text(item(c), "efendim", ts(c[3]) if c[3] else NOW) == c[5]
    for text, want in CASES["label"]:
        assert A.label_text(text) == want
    for said, want in CASES["ask"]:
        assert A.parse_ask(said) == want, said
    for rows, want in CASES["lists"]:
        assert A.list_text([item(x) for x in rows], "patron", NOW) == want


def test_agenda_survives_restart_and_reports_missed(tmp_path):
    f = tmp_path / "agenda.json"
    a = A.Agenda(f)
    a.add("Diş hekimi", NOW + 3600)
    a.add("İlaç", NOW + 60, "daily")
    assert a.add("Diş hekimi", NOW + 3600)["id"] == a.items[1]["id"] and len(a.items) == 2      # aynısı iki kez girmez
    b = A.Agenda(f)                                       # Jarvis yeniden açıldı
    assert [x["text"] for x in b.items] == ["İlaç", "Diş hekimi"]
    assert [x["text"] for x in b.tick(NOW + 61)] == ["İlaç"] and b.items[1]["at"] == NOW + 86460      # ertesi güne kuruldu
    assert b.tick(NOW + 7200) == [] and b.missed[0]["text"] == "Diş hekimi"      # kapalıyken kaçtı: söylenmez, listeye girer
    c = A.Agenda(f)
    assert [x["text"] for x in c.take_missed()] == ["Diş hekimi"] and c.take_missed() == [] and A.Agenda(f).missed == []
    f.write_text("bozuk", encoding="utf-8")
    assert A.Agenda(f).items == []


def test_cancel(tmp_path):
    a = A.Agenda(tmp_path / "a.json")
    for i, t in enumerate(["Diş hekimi", "Toplantı", "İlaç"]):
        a.add(t, NOW + i)
    assert [x["text"] for x in a.cancel("diş")] == ["Diş hekimi"] and a.cancel("yok") == [] and a.cancel("") == []
    assert [x["text"] for x in a.cancel("2")] == ["İlaç"] and [x["text"] for x in a.cancel("hepsini")] == ["Toplantı"] and not a.items


async def test_reminder_fires_on_time(tmp_path):
    from jarvis.agent.events import EventBus
    bus, got = EventBus(), []
    bus.bind_loop(asyncio.get_running_loop())
    bus.subscribe(lambda ev: got.append(ev) if ev["type"] == "reminder" else None)
    a = A.Agenda(tmp_path / "a.json", bus)
    a.start()
    a.add("uzak", dt.datetime.now().timestamp() + 3000)
    a.items[0]["at"] = dt.datetime.now().timestamp() + .15      # yakına çek
    a.add("çayı kapatmamı", dt.datetime.now().timestamp() + 4000)
    for _ in range(40):
        await asyncio.sleep(.05)
        if got:
            break
    a._task.cancel()
    assert got and got[0]["text"] == "uzak" and got[0]["at"] <= dt.datetime.now().timestamp() and [x["text"] for x in a.items] == ["çayı kapatmamı"]


def test_direct_words_need_no_ai(tmp_path):
    a = A.Agenda(tmp_path / "a.json")
    r = a.direct("Yarın 9'da dişçiyi hatırlat", now=NOW)
    assert r["name"] == "set_reminder" and r["say"] == "Yarın 09:00 için not aldım, efendim: dişçi." and len(a.items) == 1
    a.direct("sabah 7'de beni uyandır", now=NOW)
    assert "2 hatırlatmanız var" in a.direct("hatırlatmalarım neler", now=NOW)["say"]
    assert a.direct("alarmı kapat", now=NOW)["result"] == "Silindi: Uyanma vakti" and [x["text"] for x in a.items] == ["dişçiyi"]
    assert a.direct("toplantı hatırlatmasını sil", now=NOW) is None and a.direct("müzik aç", now=NOW) is None      # emin değil: yapay zekâ
    assert a.direct("bütün hatırlatmaları sil", now=NOW)["say"] == "Silindi, efendim: dişçi."
    assert "yok" in a.direct("hatırlatmaları sil", now=NOW)["say"]


def test_sync_with_phone(tmp_path):
    a, now = A.Agenda(tmp_path / "a.json"), __import__("time").time()
    keep, drop = a.add("Diş hekimi", now + 3600), a.add("İlaç", now + 7200)
    st = a.sync([{"text": "Toplantı", "at": now + 1800, "repeat": "weekly"}, {"text": "geçmiş", "at": now - 5}, {"text": "x"}, "bozuk",
                 {"text": "Diş hekimi", "at": now + 3600, "id": "tel"}, {"text": "Brif", "at": now + 60, "kind": "başka"}], [drop["id"], "yok"])
    assert [x["text"] for x in st["items"]] == ["Brif", "Toplantı", "Diş hekimi"] and st["items"][2]["id"] == keep["id"] and "kind" not in st["items"][0]
    assert a.sync(None, "bozuk") == {"items": a.items, "missed": []}
