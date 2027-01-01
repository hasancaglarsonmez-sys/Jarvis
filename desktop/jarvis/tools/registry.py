"""Araç kayıt sistemi: Python fonksiyonlarından otomatik JSON şema üretir, güvenlik onayı ve
iş parçacığı (thread) yönetimini yapar."""

from __future__ import annotations

import asyncio
import concurrent.futures
import contextvars
import inspect
import json
import logging
import sys
import traceback
import typing
from dataclasses import dataclass, field
from typing import Annotated, Any, Callable, Literal, Optional, Union, get_args, get_origin

from ..llm.types import ImagePart, ToolSpec

log = logging.getLogger("jarvis.tools")

MAX_RESULT_CHARS = 14000


@dataclass
class ToolResult:
    text: str = ""
    images: list[ImagePart] = field(default_factory=list)
    ok: bool = True
    data: Any = None

    @staticmethod
    def error(msg: str) -> "ToolResult":
        return ToolResult(text="HATA: " + msg, ok=False)


@dataclass
class ToolDef:
    name: str
    description: str
    func: Callable
    parameters: dict
    category: str = "general"
    danger: str = "safe"  # safe | confirm
    confirm_if: Optional[Callable[[dict], Optional[str]]] = None
    platforms: Optional[set[str]] = None
    thread: str = "pool"  # pool | computer | loop
    wants_ctx: bool = False

    def available(self) -> bool:
        return self.platforms is None or sys.platform in self.platforms

    def spec(self) -> ToolSpec:
        return ToolSpec(self.name, self.description, self.parameters)


_PY_TO_JSON = {str: "string", int: "integer", float: "number", bool: "boolean",
               dict: "object", list: "array"}


def _schema_for(tp: Any) -> tuple[dict, bool]:
    """Python tip ipucu -> (JSON şema, opsiyonel_mi)."""
    optional = False
    desc = None
    if get_origin(tp) is Annotated:
        args = get_args(tp)
        tp, desc = args[0], next((a for a in args[1:] if isinstance(a, str)), None)
    origin = get_origin(tp)
    if origin is Union or (sys.version_info >= (3, 10) and origin is getattr(
            __import__("types"), "UnionType", None)):
        args = [a for a in get_args(tp) if a is not type(None)]
        optional = len(args) != len(get_args(tp))
        tp = args[0] if args else str
        origin = get_origin(tp)
    schema: dict[str, Any]
    if origin is Literal:
        # "" = "verilmedi" (parametre zaten isteğe bağlı). Şemaya yazılmaz: Google boş seçeneği kabul etmez ve
        # tek bir boş seçenek yüzünden Canlı Mod hiç açılmıyordu.
        vals = [v for v in get_args(tp) if v != "" and v is not None]
        schema = {"type": _PY_TO_JSON.get(type(vals[0]), "string") if vals else "string"}
        if vals:
            schema["enum"] = vals
    elif origin in (list, typing.List):
        (item,) = get_args(tp) or (str,)
        item_schema, _ = _schema_for(item)
        schema = {"type": "array", "items": item_schema}
    elif origin in (dict, typing.Dict):
        schema = {"type": "object"}
    else:
        schema = {"type": _PY_TO_JSON.get(tp, "string")}
    if desc:
        schema["description"] = desc
    return schema, optional


def build_schema(func: Callable, overrides: dict | None = None) -> tuple[dict, bool]:
    sig = inspect.signature(func)
    hints = typing.get_type_hints(func, include_extras=True)
    props: dict[str, Any] = {}
    required: list[str] = []
    wants_ctx = False
    for pname, param in sig.parameters.items():
        if pname == "ctx":
            wants_ctx = True
            continue
        if param.kind in (param.VAR_POSITIONAL, param.VAR_KEYWORD):
            continue
        tp = hints.get(pname, str)
        schema, optional = _schema_for(tp)
        if overrides and pname in overrides:
            o = overrides[pname]
            schema = {**schema, **o} if isinstance(o, dict) else {**schema, "description": o}
        props[pname] = schema
        if param.default is inspect.Parameter.empty and not optional:
            required.append(pname)
    out: dict[str, Any] = {"type": "object", "properties": props}
    if required:
        out["required"] = required
    return out, wants_ctx


class Registry:
    def __init__(self):
        self.tools: dict[str, ToolDef] = {}
        self._computer_exec: Optional[concurrent.futures.ThreadPoolExecutor] = None

    # ---------------------------------------------------------------- register
    def tool(self, description: str, *, name: str | None = None, category: str = "general",
             danger: str = "safe", confirm_if: Callable | None = None,
             platforms: set[str] | None = None, thread: str = "pool",
             params: dict | None = None):
        def deco(func):
            schema, wants_ctx = build_schema(func, params)
            tname = name or func.__name__
            self.tools[tname] = ToolDef(
                name=tname, description=description.strip(), func=func, parameters=schema,
                category=category, danger=danger, confirm_if=confirm_if,
                platforms=platforms, thread=thread, wants_ctx=wants_ctx)
            return func
        return deco

    def categories(self) -> dict[str, list[str]]:
        out: dict[str, list[str]] = {}
        for t in self.tools.values():
            if t.available():
                out.setdefault(t.category, []).append(t.name)
        return out

    def specs(self, categories: set[str] | None = None) -> list[ToolSpec]:
        return [t.spec() for t in self.tools.values()
                if t.available() and (categories is None or t.category in categories)]

    # -------------------------------------------------------------------- call
    def _computer_executor(self):
        if self._computer_exec is None:
            def init():
                if sys.platform == "win32":
                    try:
                        import ctypes
                        ctypes.windll.ole32.CoInitializeEx(None, 0x2)  # APARTMENTTHREADED
                    except Exception:  # pragma: no cover
                        pass
            self._computer_exec = concurrent.futures.ThreadPoolExecutor(
                max_workers=1, thread_name_prefix="jarvis-computer", initializer=init)
        return self._computer_exec

    async def on_computer(self, fn: Callable, *args) -> Any:
        """İşlevi PC iş parçacığında çalıştırır (pencere, ses ve ekran arayüzleri tek iş parçacığı ister)."""
        return await asyncio.get_running_loop().run_in_executor(self._computer_executor(), lambda: fn(*args))

    async def call(self, name: str, args: dict, ctx: Any = None) -> ToolResult:
        tool = self.tools.get(name)
        if tool is None or not tool.available():
            return ToolResult.error(f"'{name}' adında bir araç yok. Mevcut araçları kullan.")
        if not isinstance(args, dict):
            args = {}
        args = {k: v for k, v in args.items() if k in tool.parameters.get("properties", {})}
        missing = [r for r in tool.parameters.get("required", []) if r not in args]
        if missing:
            return ToolResult.error(f"eksik parametre(ler): {', '.join(missing)}")
        # Güvenlik onayı
        reason = None
        if tool.danger == "confirm":
            reason = "Bu işlem onay gerektiriyor."
        if tool.confirm_if:
            try:
                reason = tool.confirm_if(args) or (reason if tool.danger == "confirm" else None)
            except Exception:
                reason = reason or "Onay gerekli."
        force = False
        if not reason and getattr(ctx, "step_mode", False) and tool.category in STEP_CATEGORIES \
                and name not in READ_ONLY_TOOLS:
            reason, force = "Adım onayı — bu eylemi yapayım mı?", True
        if reason and ctx is not None and getattr(ctx, "confirm", None):
            detail = json.dumps(args, ensure_ascii=False, indent=1)[:1500]
            ok = await (ctx.confirm(f"{name}: {reason}", detail, force=True) if force
                        else ctx.confirm(f"{name}: {reason}", detail))
            if not ok:
                return ToolResult(text="Kullanıcı bu işlemi ONAYLAMADI. Başka bir yol öner veya "
                                       "kullanıcıya sor.", ok=False)
        kwargs = dict(args)
        if tool.wants_ctx:
            kwargs["ctx"] = ctx
        try:
            if inspect.iscoroutinefunction(tool.func):
                res = await tool.func(**kwargs)
            elif tool.thread == "loop":
                res = tool.func(**kwargs)
            else:
                loop = asyncio.get_running_loop()
                executor = self._computer_executor() if tool.thread == "computer" else None
                # bağlam kopyalanır: iş parçacığındaki araç da ilerlemesini (jobs.progress) bildirebilsin
                env = contextvars.copy_context()
                res = await loop.run_in_executor(executor, lambda: env.run(lambda: tool.func(**kwargs)))
        except Exception as e:  # araç hataları modele geri bildirilir
            log.warning("Araç hatası %s: %s", name, e)
            tb = traceback.format_exc(limit=3)
            return ToolResult.error(f"{type(e).__name__}: {e}\n{tb[-800:]}")
        return normalize_result(res)


STEP_CATEGORIES = {"computer", "apps", "system", "browser", "files", "code", "arduino", "pi",
                   "game"}
READ_ONLY_TOOLS = {
    "look", "find_elements", "read_screen_text", "list_windows", "installed_apps", "system_info",
    "current_time", "clipboard_get", "browser_snapshot", "browser_read", "browser_tabs",
    "browser_screenshot", "read_file", "list_dir", "search_files", "arduino_boards",
    "serial_read", "pi_status", "pi_discover", "save_screenshot", "game_look", "game_control",
    "system_health", "pc_command",       # pc_command: içinde çağırdığı araç kendi onayını sorar
}


def normalize_result(res: Any) -> ToolResult:
    if isinstance(res, ToolResult):
        r = res
    elif res is None:
        r = ToolResult(text="Tamam.")
    elif isinstance(res, str):
        r = ToolResult(text=res)
    elif isinstance(res, ImagePart):
        r = ToolResult(text="(görsel)", images=[res])
    else:
        try:
            r = ToolResult(text=json.dumps(res, ensure_ascii=False, default=str), data=res)
        except Exception:
            r = ToolResult(text=str(res))
    if len(r.text) > MAX_RESULT_CHARS:
        r.text = r.text[:MAX_RESULT_CHARS] + f"\n…[{len(r.text) - MAX_RESULT_CHARS} karakter kırpıldı]"
    return r


# Uygulama genelinde tek kayıt defteri
registry = Registry()
tool = registry.tool
