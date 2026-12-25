"""3D tasarım: Jarvis parçalı 3D modeller tasarlar (JSON tarif) ve arayüzdeki holografik
görüntüleyicide gösterir (film atölyesi tarzı: hologram / altın tel kafes / katı / spektrum, patlatma,
etiketler). Arayüz modeli çizer; 4 görünümlü önizleme (PNG) ve STL geri gelir; kayıt yeri
<çalışma klasörü>/3d/<ad>/. Tarif biçimi arayüzdeki js/model3d/spec.js ile aynıdır."""

from __future__ import annotations

import asyncio
import base64
import copy
import functools
import json
import re
import time
import unicodedata
from pathlib import Path
from typing import Any, Literal

from ..llm.types import ImagePart, LLMError, Message, maybe_await
from . import files
from .registry import ToolResult, tool

SHAPES = {
    "box": "size [x,y,z], radius (köşe yuvarlatma)",
    "cylinder": "r, h, r2 (üst yarıçap)",
    "cone": "r (taban), r2 (tepe, 0), h",
    "sphere": "r, scale [x,y,z] (elipsoit)",
    "capsule": "r, h (toplam boy)",
    "torus": "r (halka), tube (kalınlık), arc (derece)",
    "tube": "path [[x,y,z],…], r, smooth (false=düz parçalar), closed",
    "extrude": "points [[x,y],…] profil, holes [[[x,y],…] ya da {circle:[x,y,r]}], depth, bevel",
    "lathe": "profile [[yarıçap,y],…] (eksen etrafında döndürülmüş gövde)",
    "gear": "teeth, module (varsayılan 2), thickness, bore (mil deliği çapı)",
    "spring": "r (yay yarıçapı), wire (tel yarıçapı), turns, h",
    "prism": "r, h, sides (altıgen somun = 6)",
}
MATERIALS = ("gold", "steel", "aluminum", "titanium", "chrome", "copper", "brass", "red", "carbon",
             "plastic", "rubber", "glass", "pcb", "wood", "led", "energy")
MAX_PARTS = 400

SPEC_HELP = (
    "Tarif JSON: {\"name\":…, \"description\":…, \"style\":\"holo|gold|solid|spectrum\", "
    "\"parts\":[{\"id\":…, \"name\":…, \"shape\":…, <şekil alanları>, \"pos\":[x,y,z], \"rot\":[x,y,z], "
    "\"material\":…, \"color\":\"#hex\", \"label\":\"ekranda etiket\", \"parent\":\"başka id\", "
    "\"axis\":\"x|y|z\", \"array\":{\"count\":4,\"radial\":\"y\",\"start\":45} ya da {\"count\":5,\"step\":[x,y,z]}, "
    "\"mirror\":\"x\"}], \"dims\":[{\"from\":[…],\"to\":[…],\"text\":\"120 mm\"}]}. Birim mm, açı derece, "
    "Y yukarı (zemin y=0 civarı). Şekiller: " + "; ".join(f"{k} ({v})" for k, v in SHAPES.items()) +
    ". Malzemeler: " + ", ".join(MATERIALS) + ". axis: silindir/koni/yay/dişli/halka/lathe ekseni "
    "(varsayılan y); extrude'da kalınlık yönü (varsayılan z; 'y' ise profil yere yatar: x→x, y→z). "
    "parent verilen parçanın pos/rot'u ebeveynine göredir; array/mirror alt parçalarıyla birlikte çoğaltır.")


def slug(name: str) -> str:
    s = (name or "model").lower().translate(str.maketrans("çğıöşüâîû", "cgiosuaiu"))
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", "_", s).strip("_")[:48] or "model"


def parse_spec(spec: Any) -> tuple[dict, list[str]]:
    """Tarifi okur ve temel denetimleri yapar (asıl normalleştirme arayüzde, spec.js'te).
    Hatalıysa ValueError (mesajı yapay zekâya geri verilir)."""
    data = spec
    if isinstance(data, str):
        t = data.strip()
        t = re.sub(r"^```(?:json)?\s*|\s*```$", "", t)
        try:
            data = json.loads(t)
        except json.JSONDecodeError as e:
            raise ValueError(f"Model tarifi geçerli JSON değil: {e}") from e
    if isinstance(data, list):
        data = {"parts": data}
    if not isinstance(data, dict):
        raise ValueError("Model tarifi bir nesne olmalı: {name, parts:[…]}")
    parts = data.get("parts")
    if not isinstance(parts, list) or not parts:
        raise ValueError("parts boş: en az bir parça gerekli (ör. {\"shape\":\"box\",\"size\":[40,10,40]}).")
    warnings: list[str] = []
    if len(parts) > MAX_PARTS:
        warnings.append(f"Çok fazla parça ({len(parts)}); ilk {MAX_PARTS} alındı.")
        parts = parts[:MAX_PARTS]
    good = []
    for i, p in enumerate(parts):
        if not isinstance(p, dict):
            continue
        shape = str(p.get("shape") or p.get("type") or "").lower()
        pid = p.get("id") or f"{shape}{i + 1}"
        if shape not in SHAPES:
            warnings.append(f"Parça {pid}: bilinmeyen şekil \"{shape}\" — atlandı.")
            continue
        need = {"tube": ("path", 2), "extrude": ("points", 3), "lathe": ("profile", 2)}.get(shape)
        if need:
            pts = p.get(need[0]) or p.get("points") or p.get("profile")
            if not isinstance(pts, list) or len(pts) < need[1]:
                raise ValueError(f"Parça {pid}: {shape} için {need[0]} en az {need[1]} nokta olmalı.")
        mat = str(p.get("material") or "").lower()
        if mat and mat not in MATERIALS:
            warnings.append(f"Parça {pid}: bilinmeyen malzeme \"{mat}\", steel kullanılacak.")
        good.append(p)
    if not good:
        raise ValueError("Geçerli parça kalmadı. " + " ".join(warnings))
    data = {**data, "parts": good}
    return data, warnings


def _prefer(ctx) -> str:
    return "remote" if getattr(ctx, "source", "") == "ios" else "host"


def _hub(ctx):
    return getattr(getattr(ctx, "agent", None), "media", None)


def _fmt(v: float) -> str:
    return str(round(v)) if abs(v) >= 100 else str(round(v, 1))


def summary(name: str, rel: str, res: dict | None, warnings: list[str], saved: list[str]) -> str:
    lines = [f"3D model \"{name}\" kaydedildi: {rel}/ ({', '.join(saved)})."]
    if res:
        st = res.get("stats") or {}
        size = st.get("size") or []
        if size:
            lines.append(f"Ölçü: {' × '.join(_fmt(v) for v in size)} mm · {st.get('instances', '?')} parça örneği · "
                         f"{st.get('triangles', '?')} üçgen.")
        parts = res.get("parts") or []
        if parts:
            lines.append("Parçalar: " + "; ".join(
                f"{p.get('name')} ({p.get('shape')}{' ×' + str(p['count']) if p.get('count', 1) > 1 else ''}"
                f"{', ' + ' × '.join(_fmt(v) for v in p['dims']) + ' mm' if p.get('dims') else ''})"
                for p in parts[:40]))
        lines.append("Önizleme ekte (izometrik, ön, üst, patlatılmış). Parçalar doğru yerde ve birbirine "
                     "bağlı mı, oranlar doğru mu bak; yanlışsa tarifi düzeltip design_3d'yi AYNI adla tekrar "
                     "çağır. Kullanıcıya görüntüleyicide döndürüp patlatabileceğini, STL/GLB indirebileceğini söyle.")
    else:
        lines.append("Önizleme yapılamadı (arayüz açık değil); model arayüz açılınca Projeler → 3D ile görülebilir.")
    if warnings:
        lines.append("Uyarılar: " + " ".join(warnings[:12]))
    return "\n".join(lines)


@tool("""3D TASARIM / MODEL yapar: mekanik parça, cihaz kasası, drone, robot kol, dişli kutusu, motor, araç,
mimari maket, takı, konsept tasarım… Parçalı 3D modeli JSON tarif olarak yazarsın; Jarvis film atölyesindeki
gibi holografik görüntüleyicide gösterir (döndürme, patlatma, parça listesi, etiket çizgileri) ve STL (3D
yazıcı) / GLB olarak kaydeder. Sonuçta 4 görünümlü önizleme resmi gelir: ona bakıp tasarımı düzelt.
"3D model yap", "tasarla", "3D yazıcı için kasa", "hologramını göster", "dişli tasarla" gibi isteklerde kullan.
Gerçekçi ölçüler (mm) ver, parçaları birbirine oturt, önemli parçalara label koy. Telif/marka karakterlerini
(film zırhları, kahraman kostümleri vb.) kopyalama; özgün tasarım yap.""", category="design", thread="loop",
      params={"spec": {"type": "string", "description": SPEC_HELP}})
async def design_3d(name: str, spec: str, description: str = "", show: bool = True,
                    mode: Literal["holo", "gold", "solid", "spectrum"] = "holo", ctx=None) -> ToolResult:
    try:
        data, warnings = parse_spec(spec)
    except ValueError as e:
        return ToolResult.error(f"{e}\n{SPEC_HELP}")
    data["name"] = name or data.get("name") or "Model"
    if description:
        data["description"] = description
    folder = files.workspace() / "3d" / slug(name)
    folder.mkdir(parents=True, exist_ok=True)
    rel = folder.relative_to(files.workspace()).as_posix()
    hub = _hub(ctx)
    res: dict | None = None
    note = ""
    if hub is not None:
        try:
            res = await hub.request("model3d_render", 120, prefer=_prefer(ctx), spec=data, name=data["name"],
                                    path=rel, show=show, mode=mode)
        except Exception as e:  # arayüz yok / yanıt yok: tarifi yine de kaydet
            note = str(e)
    if res and res.get("error"):
        return ToolResult.error(f"Model çizilemedi: {res['error']}\n{SPEC_HELP}")
    saved = ["model.json"]
    images = []
    if res:
        data = res.get("spec") or data
        warnings = list(dict.fromkeys(warnings + list(res.get("warnings") or [])))
        png = str(res.get("png") or "")
        if png.startswith("data:image/png;base64,"):
            raw = base64.b64decode(png.split(",", 1)[1])
            (folder / "preview.png").write_bytes(raw)
            images.append(ImagePart(raw, "image/png"))
            saved.append("preview.png")
        if res.get("stl"):
            (folder / "model.stl").write_bytes(base64.b64decode(res["stl"]))
            saved.append("model.stl")
    (folder / "model.json").write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    (folder / "project.json").write_text(json.dumps(
        {"name": data["name"], "kind": "3d", "description": data.get("description", "")},
        ensure_ascii=False, indent=2), encoding="utf-8")
    text = summary(data["name"], rel, res, warnings, saved)
    if note and not res:
        text += f"\n({note})"
    return ToolResult(text=text, images=images, data={"path": rel})


DESIGN_SYS = """Sen J.A.R.V.I.S.'in 3D tasarım motorusun. İstenen nesnenin parçalı 3D modelini aşağıdaki JSON tarif biçiminde yaz.
YALNIZCA geçerli JSON döndür: açıklama, markdown ya da kod çiti yok.
Kurallar: gerçekçi mm ölçüler; 12-40 parça; parçaları parent+pos ile birbirine oturt (havada ya da iç içe parça olmasın); tekrarları array/mirror ile çoğalt; önemli parçalara label koy; name ve kısa description ver.
Telifli karakter, film zırhı ya da marka tasarımı kopyalama; özgün tasarım yap."""

# Canlı Mod'da kullanıcı beklerken: hızlı model + az düşünme + akış (uzun yanıt bağlantı zaman aşımına düşmez).
# Eskiden güçlü model "yüksek düşünme" ile akışsız çağrılıyordu: 120 sn'yi aşınca "bağlantı hatası" oluyordu.
DESIGN_TIER = "fast"
DESIGN_TIMEOUT = 80.0    # tek deneme üst sınırı (sn)
DESIGN_BUDGET = 150.0    # tüm denemeler toplamı (sn)
DESIGN_TOKENS = 8192


def _reason(err: Exception | str) -> str:
    """Sağlayıcı hatasını kullanıcıya söylenecek kısa nedene çevirir."""
    msg = re.sub(r"^Tüm sağlayıcılar başarısız oldu:\s*-\s*", "", str(err).strip())
    low = msg.lower()
    if any(k in low for k in ("kota", "quota", "resource_exhausted", " 429")):
        return msg[:240]
    if any(k in low for k in ("bağlantı hatası", "akış hatası", "connect", "timeout", "timed out")):
        return "yapay zekâ sunucusuna bağlanılamadı ya da yanıt yarıda kesildi (internet bağlantısını kontrol edin)"
    return msg[:240] or "bilinmeyen hata"


def _quota(err: Exception | str) -> bool:
    low = str(err).lower()
    return any(k in low for k in ("kota", "quota", "resource_exhausted", "anahtar", "api key", " 401", " 403"))


async def design_spec(router, request: str, tries: int = 3, on_progress=None) -> tuple[str | None, str]:
    """Metin modeline tarif yazdırır. Bozuk tarifte hatayı söyleyip düzelttirir; yarıda kesilen (çok uzun)
    tarifte daha az parça ister; zaman aşımı/bağlantı hatasında kısa bir aradan sonra bir kez daha dener;
    kota dolu ya da anahtar geçersizse beklemeden döner. on_progress(parça_sayısı) akış sırasında çağrılır.
    Dönen: (json, hata nedeni)."""
    msgs = [Message.system(DESIGN_SYS + "\n\n" + SPEC_HELP), Message.user("Tasarla: " + request)]
    last = ""
    until = time.monotonic() + DESIGN_BUDGET
    retried = False
    for _ in range(tries):
        left = until - time.monotonic()
        if left < 12:
            break
        acc: list[str] = []
        seen = {"n": 0}

        async def on_text(t: str) -> None:
            acc.append(t)
            n = "".join(acc).count('"shape"')
            if on_progress and n != seen["n"]:
                seen["n"] = n
                await maybe_await(on_progress(n))

        try:
            resp = await asyncio.wait_for(router.chat(msgs, tier=DESIGN_TIER, max_tokens=DESIGN_TOKENS, on_text=on_text),
                                          min(DESIGN_TIMEOUT, left))
        except asyncio.TimeoutError:
            last = f"yapay zekâ {int(min(DESIGN_TIMEOUT, left))} saniyede tarifi bitiremedi"
            if retried:
                break
            retried = True
            msgs[-1] = Message.user("Tasarla (sade tut: en fazla 18 parça, kısa alanlar): " + request)
            continue
        except LLMError as e:
            last = _reason(e)
            if _quota(e) or retried:
                break
            retried = True
            await asyncio.sleep(1.5)
            continue
        text = resp.text or ""
        raw = text[text.find("{"):text.rfind("}") + 1]
        try:
            parse_spec(raw)
            return raw, ""
        except ValueError as e:
            last = str(e)
            if len(text) > 2000 and text.count("{") > text.count("}"):  # uzun yanıt sınıra takılıp yarıda kesildi
                msgs[-1] = Message.user("Tasarla (önceki tarif çok uzun olduğu için yarıda kesildi: en fazla 20 parça, "
                                        "kısa alanlar, YALNIZCA JSON): " + request)
            else:
                msgs += [Message(role="assistant", content=text),
                         Message.user(f"Bu tarif geçersiz: {last}. Düzeltilmiş tarifi YALNIZCA JSON olarak tekrar yaz.")]
    return None, last or "yapay zekâ tarif yazamadı"


# ---------------------------------------------------------------- hazır şablonlar (yedek)
TEMPLATES_FILE = Path(__file__).resolve().parent.parent / "ui" / "static" / "js" / "model3d" / "templates.json"


def fold(text: str) -> str:
    """Şablon araması için: küçük harf, Türkçe harfler sade, yalnızca harf/rakam; başı ve sonu boşluklu."""
    s = (text or "").lower().translate(str.maketrans("çğıöşüâîû", "cgiosuaiu"))
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode()
    return " " + re.sub(r"[^a-z0-9]+", " ", s).strip() + " "


@functools.lru_cache(maxsize=1)
def templates() -> tuple[dict, ...]:
    """Arayüzle ortak şablon listesi (ui/static/js/model3d/templates.json)."""
    try:
        return tuple(json.loads(TEMPLATES_FILE.read_text(encoding="utf-8")).get("templates") or [])
    except (OSError, ValueError):
        return ()


def match_template(request: str) -> dict | None:
    """İstekteki nesneye uyan hazır şablonun tarifi (kopya) ya da None. Birden çok nesne geçerse en sondaki
    seçilir ("masa lambası" → lamba, "robot kollu araba" → araba); aynı yerde uzun anahtar önce gelir."""
    text = fold(request)
    best, key = None, (-1, 0)
    for t in templates():
        for k in t.get("keys") or []:
            needle = " " + k.rstrip("$") + (" " if k.endswith("$") else "")
            i = text.rfind(needle)
            if i >= 0 and (i, len(needle)) > key:
                best, key = t, (i, len(needle))
    return copy.deepcopy(best["spec"]) if best else None


def _progress(ctx, name: str):
    """Tasarım sürerken arayüze "3D tasarım · N parça" bildirir (en çok 0,5 sn'de bir)."""
    bus = getattr(ctx, "bus", None)
    last = {"t": 0.0}

    async def cb(parts: int) -> None:
        now = time.monotonic()
        if bus is None or now - last["t"] < 0.5:
            return
        last["t"] = now
        await bus.emit("model3d_progress", name=name, parts=parts, prefer=_prefer(ctx))
    return cb


@tool("""3D MODEL / TASARIM yapar ve holografik görüntüleyicide açar (uzay mekiği, drone, robot kol, kasa, araç,
bina maketi…). Canlı Mod için: yalnızca ne istendiğini ve ayrıntılarını yaz, tarifi Jarvis'in tasarım motoru
hazırlar (genelde 10-30 sn; bu sırada kısaca "hazırlıyorum" de, ilerleme ekranda görünür). JSON tarif YAZMA.""",
      category="live3d", thread="loop")
async def make_3d_model(request: str, name: str = "", ctx=None) -> ToolResult:
    request = (request or name or "").strip()
    if not request:
        return ToolResult.error("Ne tasarlanacağı belirtilmedi.")
    router = getattr(getattr(ctx, "agent", None), "router", None)
    spec, err = None, "yapay zekâ sağlayıcısı ayarlı değil (Ayarlar → Gemini anahtarı)"
    if router is not None:
        try:
            spec, err = await design_spec(router, request, on_progress=_progress(ctx, name or request[:40]))
        except Exception as e:  # beklenmeyen sağlayıcı hatası: şablona düş
            spec, err = None, _reason(e)
    if spec is not None:
        return await design_3d(name=name or json.loads(spec).get("name") or "3D model", spec=spec, ctx=ctx)
    tpl = match_template(request + " " + name)
    if tpl is None:
        return ToolResult.error(f"Tasarım motoru modeli çıkaramadı: {err}. Kullanıcıya nedenini kısaca söyle; "
                                "biraz sonra yeniden denenebilir.")
    if name:
        tpl["name"] = name
    res = await design_3d(name=tpl["name"], spec=json.dumps(tpl, ensure_ascii=False), ctx=ctx)
    if res.ok:
        res.text = (f"(Tasarım motoru şu an yanıt vermedi: {err}. Bu yüzden hazır şablondan özgün, sade bir "
                    f"\"{tpl['name']}\" modeli açıldı; kullanıcıya böyle söyle, ayrıntılı tasarımı biraz sonra yeniden "
                    "isteyebilir.)\n" + res.text)
    return res


@tool("""Kayıtlı bir 3D modeli holografik görüntüleyicide açar (Projeler/3d altında). "Drone modelini göster",
"tasarımı altın görünümde aç" gibi isteklerde. Modeli değiştirmek için önce read_file ile 3d/<ad>/model.json'u
oku, sonra design_3d'yi aynı adla düzeltilmiş tarifle çağır.""", category="design", thread="loop")
async def open_3d(name: str, mode: Literal["holo", "gold", "solid", "spectrum"] = "holo",
                  ctx=None) -> ToolResult:
    ws = files.workspace()
    cands = [ws / "3d" / slug(name), ws / "3d" / name, files.resolve(name)]
    if (ws / "3d").is_dir():
        cands += [d for d in (ws / "3d").iterdir() if d.is_dir() and slug(name) in d.name]
    for d in cands:
        f = d / "model.json" if d.is_dir() else d
        if f.is_file() and f.suffix == ".json":
            try:
                data = json.loads(f.read_text(encoding="utf-8"))
            except json.JSONDecodeError as e:
                return ToolResult.error(f"{f.name} okunamadı: {e}")
            rel = f.parent.relative_to(ws).as_posix() if ws in f.parents else str(f.parent)
            await ctx.bus.emit("model3d_show", spec=data, name=data.get("name") or name, path=rel,
                               mode=mode, prefer=_prefer(ctx))
            return ToolResult(text=f"\"{data.get('name') or name}\" 3D görüntüleyicide açıldı ({rel}).")
    have = sorted(d.name for d in (ws / "3d").iterdir() if d.is_dir()) if (ws / "3d").is_dir() else []
    return ToolResult.error(f"3D model bulunamadı: {name}." + (f" Kayıtlı modeller: {', '.join(have)}" if have else ""))
