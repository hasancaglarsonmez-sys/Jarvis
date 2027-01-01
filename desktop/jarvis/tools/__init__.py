"""Tüm araç modüllerini yükler (kayıt yan etkisiyle) ve ayarları uygular."""

from __future__ import annotations

import logging

from .registry import Registry, ToolResult, registry, tool

log = logging.getLogger("jarvis.tools")


def load_all(cfg=None) -> Registry:
    from . import (agenda, arduino, browser, coding, dal, files, game, maker, maps, media_tools,  # noqa: F401
                   model3d, panels, proje_kayit, raspberry, science, settings_tools, simulator, system, upgrade_tools,
                   voice_tools, web, web_agent)
    from .computer import tools as computer_tools  # noqa: F401
    from .computer import workspace  # noqa: F401
    from .pc import araclar as pc_araclar, sistem as pc_sistem  # noqa: F401
    if cfg is not None:
        for mod in (files, arduino, raspberry, browser, computer_tools):
            try:
                mod.configure(cfg)
            except Exception as e:  # pragma: no cover
                log.warning("araç ayarı uygulanamadı (%s): %s", mod.__name__, e)
        if not cfg.computer.browser_automation:
            for name in [n for n, t in registry.tools.items() if t.category == "browser"]:
                registry.tools.pop(name)
    return registry


__all__ = ["Registry", "ToolResult", "load_all", "registry", "tool"]
