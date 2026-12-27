"""Jarvis ayarları (YAML). Konum: %APPDATA%\\Jarvis\\config.yaml veya ~/.jarvis/config.yaml.

API anahtarları ortam değişkenleriyle de verilebilir:
GEMINI_API_KEY, ABACUS_API_KEY, FREELLMAPI_API_KEY, FREELLMAPI_BASE_URL, OPENROUTER_API_KEY,
CARTESIA_API_KEY, FISH_API_KEY
"""

from __future__ import annotations

import os
import secrets
import sys
import threading
from pathlib import Path
from typing import Any, Literal, Optional

import yaml
from pydantic import BaseModel, Field


_SAVE_LOCK = threading.Lock()


def data_dir() -> Path:
    env = os.environ.get("JARVIS_HOME")
    if env:
        p = Path(env)
    elif sys.platform == "win32":
        p = Path(os.environ.get("APPDATA", Path.home() / "AppData" / "Roaming")) / "Jarvis"
    else:
        p = Path.home() / ".jarvis"
    p.mkdir(parents=True, exist_ok=True)
    return p


class ProviderConfig(BaseModel):
    name: str
    type: Literal["gemini", "openai", "claude_cli", "codex_cli"] = "openai"
    enabled: bool = True
    api_key: str = ""
    base_url: str = ""
    models: dict[str, str] = Field(default_factory=dict)
    tools_mode: Literal["native", "prompt"] = "native"
    options: dict[str, Any] = Field(default_factory=dict)


def _default_providers() -> list[ProviderConfig]:
    return [
        ProviderConfig(name="gemini", type="gemini",
                       models={"fast": "gemini-flash-latest", "smart": "gemini-pro-latest",
                               "vision": "gemini-flash-latest"},
                       options={"thinking_fast": "low", "thinking_smart": "high",
                                "free_only": True, "auto_switch": True}),
        # Hesapla (abonelik) çalışan beyinler: resmi CLI + kullanıcının kendi girişi
        ProviderConfig(name="claude", type="claude_cli", enabled=False, tools_mode="prompt",
                       models={"fast": "haiku", "smart": "sonnet", "vision": "sonnet"}),
        ProviderConfig(name="chatgpt", type="codex_cli", enabled=False, tools_mode="prompt",
                       models={}),
        ProviderConfig(name="abacus", type="openai", base_url="https://routellm.abacus.ai/v1",
                       models={"fast": "route-llm", "smart": "route-llm"}),
        ProviderConfig(name="freellmapi", type="openai", base_url="http://localhost:3001/v1",
                       models={"fast": "auto:fast", "smart": "auto:smart"}),
        ProviderConfig(name="openrouter", type="openai", enabled=False,
                       base_url="https://openrouter.ai/api/v1",
                       models={"fast": "openrouter/auto", "smart": "openrouter/auto"}),
        ProviderConfig(name="ollama", type="openai", enabled=False,
                       base_url="http://localhost:11434/v1",
                       models={"fast": "qwen3:8b", "smart": "qwen3:14b"}),
    ]


class LLMConfig(BaseModel):
    providers: list[ProviderConfig] = Field(default_factory=_default_providers)
    order: list[str] = Field(default_factory=lambda: ["gemini", "claude", "chatgpt", "abacus",
                                                      "freellmapi", "openrouter", "ollama"])
    temperature: float = 0.4


class CartesiaVoiceConfig(BaseModel):
    """Cartesia Sonic: hesaptaki klon sesler dahil (play.cartesia.ai → API keys)."""
    api_key: str = ""
    voice_id: str = ""
    voice_name: str = ""
    model: str = "sonic-3.6"
    speed: float = 1.0          # 0.6–1.5
    volume: float = 1.0         # 0.5–2.0
    emotion: str = ""           # boş = sesin kendi hâli (calm, content, confident…)


class FishVoiceConfig(BaseModel):
    """Fish Audio: hesaptaki kendi sesler ve topluluk sesleri (fish.audio → API keys)."""
    api_key: str = ""
    voice_id: str = ""
    voice_name: str = ""
    model: str = "s3-pro"
    speed: float = 1.0          # 0.5–2.0
    latency: Literal["normal", "balanced", "low"] = "balanced"


class VoiceConfig(BaseModel):
    enabled: bool = True
    wake_engine: Literal["openwakeword", "none"] = "openwakeword"
    wake_threshold: float = 0.5
    stt_engine: Literal["auto", "whisper", "gemini"] = "auto"
    whisper_model: str = "small"
    language: str = "tr"
    tts_engine: Literal["edge", "sapi", "cartesia", "fish", "none"] = "edge"
    tts_voice: str = "tr-TR-AhmetNeural"   # Microsoft (Edge) sesi
    tts_rate: str = "+10%"
    sapi_voice: str = ""        # Windows sesi (boş = kurulu Türkçe ses)
    timbre: Literal["jarvis", "oda", "kapalı"] = "jarvis"   # sese eklenen hafif J.A.R.V.I.S. tınısı
    cartesia: CartesiaVoiceConfig = Field(default_factory=CartesiaVoiceConfig)
    fish: FishVoiceConfig = Field(default_factory=FishVoiceConfig)
    input_device: Optional[int] = None
    speak_mode: Literal["voice_only", "always", "never"] = "voice_only"
    follow_up_seconds: float = 6.0  # cevaptan sonra wake word'süz dinleme süresi
    silence_seconds: float = 0.8


class LiveConfig(BaseModel):
    """Canlı Mod: gerçek zamanlı ses + canlı ekran + araç çağırma."""
    # gemini: Gemini Live API (ücretsiz anahtar) · chatgpt: kullanıcının ChatGPT hesabı (Codex girişi, anahtar yok)
    provider: Literal["gemini", "chatgpt"] = "gemini"
    chatgpt_model: str = ""         # işleri yapan model (boş: hesabın varsayılanı)
    model: str = "gemini-live-1"
    fallback_models: list[str] = Field(default_factory=lambda: [
        "gemini-2.5-flash-native-audio-preview-12-2025", "gemini-live-2.5-flash-preview"])
    voice: str = "Charon"
    # Canlı Mod'da kim konuşsun: auto = Cartesia/Fish seçiliyse o, yoksa modelin kendi sesi
    voice_engine: Literal["auto", "model", "edge", "sapi", "cartesia", "fish"] = "auto"
    fps: float = 1.0
    frame_width: int = 1280
    send_screen: bool = True
    audio_mode: Literal["speaker", "headphones"] = "speaker"  # hoparlörde yankı kapısı açık
    barge_in_level: float = 1800.0  # hoparlör modunda konuşmayı kesmek için gereken ses seviyesi
    media_resolution: Literal["", "MEDIA_RESOLUTION_LOW", "MEDIA_RESOLUTION_MEDIUM",
                              "MEDIA_RESOLUTION_HIGH"] = ""
    silence_ms: int = 700
    speech_gate: bool = True        # kimse konuşmuyorken ortam sesi yerine sessizlik gönder
    min_speech: float = 380.0       # konuşma sayılacak en düşük mikrofon seviyesi (int16 RMS)
    sensitivity: str = "normal"     # mikrofon hassasiyeti: high (kısık ses) | normal | low (gürültülü ortam)
    auto_start: bool = False
    wake_opens: bool = False        # "Hey Jarvis" tek komut yerine Canlı Mod'u açar (kesintisiz konuşma)
    idle_minutes: float = 3.0       # "Hey Jarvis" ile açılan Canlı Mod bu kadar sessizlikte kapanır (0: kapanmaz)


class OverlayConfig(BaseModel):
    """Ekran üstü katman: Jarvis ekrana yazı/işaret çizer, ne yaptığını gösterir."""
    enabled: bool = True
    show_actions: bool = True      # tıklayacağı yeri önce işaretler
    captions: Literal["voice", "always", "never"] = "voice"  # sesli/canlı yanıtlar altyazı
    caption_seconds: float = 9.0
    status_orb: bool = True        # sağ altta dinliyorum/düşünüyorum küresi


class UpgradeConfig(BaseModel):
    """Kendini geliştirme: istenen özelliği yazar, test eder, onayla kurar."""
    enabled: bool = True
    engine: Literal["auto", "claude", "jarvis"] = "auto"  # auto: Claude Code varsa o


class GameConfig(BaseModel):
    """Otonom oyun modu: oyun penceresini görüp klavye/fareyle oynar."""
    provider: str = "gemini"     # boş = sıradaki ilk sağlayıcı
    model: str = ""              # boş = sağlayıcının hızlı modeli (Gemini: gemini-flash-latest)
    frame_width: int = 896
    jpeg_quality: int = 60
    motion_frames: bool = True   # hareketi görmek için ~0.2 sn arayla 2 kare
    motion_gap: float = 0.18
    max_minutes: float = 30.0
    history: int = 6
    temperature: float = 0.3
    max_tokens: int = 1500
    pause_when_unfocused: bool = True   # oyun penceresi önde değilse tuş gönderme
    pause_on_user_input: bool = True    # kullanıcı klavye/fareye dokunursa duraklat
    max_stuck: int = 4


class DeviceToken(BaseModel):
    name: str
    token: str
    created: float = 0.0


class ServerConfig(BaseModel):
    host: str = "0.0.0.0"
    port: int = 8765
    remote_enabled: bool = True
    devices: list[DeviceToken] = Field(default_factory=list)
    open_window: bool = True
    workshop: bool = False       # pencere tam ekran ATÖLYE arayüzüyle açılır
    app_url: str = ""   # telefon uygulaması adresi; boşsa GitHub Pages adresi kendiliğinden bulunur


class ComputerConfig(BaseModel):
    monitor: int = 1
    screenshot_max_width: int = 1366
    jpeg_quality: int = 70
    uia_max_elements: int = 250
    uia_time_budget: float = 1.2
    action_delay: float = 0.04
    browser_automation: bool = True
    browser_channel: str = "msedge"


class SafetyConfig(BaseModel):
    confirm_dangerous: bool = True
    shell_confirm: Literal["dangerous", "always", "never"] = "dangerous"
    confirm_timeout: float = 90.0


class HomeProfile(BaseModel):
    """Kullanıcının tanıttığı ev bilgileri (agent/persona.py HOME_FIELDS ile aynı anahtarlar)."""
    about: str = ""        # ev ve odalar
    people: str = ""       # evde yaşayanlar
    devices: str = ""      # cihazlar ve akıllı ev
    routines: str = ""     # rutinler
    preferences: str = ""  # tercihler
    notes: str = ""        # diğer


class AgentConfig(BaseModel):
    max_steps: int = 45
    language: str = "tr"
    user_name: str = ""
    home_location: str = ""     # harita aramaları için yedek konum (adres ya da "enlem,boylam")
    work_location: str = ""     # "işe yol tarifi" için
    history_turns: int = 40     # modele giden son mesaj sayısı (eskiler conversation_search ile)
    fast_intents: bool = True
    keep_screenshots: int = 2
    step_confirm: bool = False  # her PC eyleminden önce onay iste (adım adım mod)
    address: str = "efendim"    # Jarvis'in kullanıcıya hitabı
    wit: Literal["az", "orta", "çok"] = "orta"   # mizah dozu
    persona_note: str = ""      # kişilik hakkında ek istek
    home: HomeProfile = Field(default_factory=HomeProfile)


class PiConfig(BaseModel):
    host: str = "raspberrypi.local"
    port: int = 22
    username: str = "pi"
    password: str = ""
    key_file: str = ""
    agent_url: str = ""  # ör. http://raspberrypi.local:8770
    agent_token: str = ""


class ArduinoConfig(BaseModel):
    cli_path: str = "arduino-cli"
    default_fqbn: str = "arduino:avr:uno"


class Config(BaseModel):
    llm: LLMConfig = Field(default_factory=LLMConfig)
    voice: VoiceConfig = Field(default_factory=VoiceConfig)
    live: LiveConfig = Field(default_factory=LiveConfig)
    game: GameConfig = Field(default_factory=GameConfig)
    overlay: OverlayConfig = Field(default_factory=OverlayConfig)
    upgrade: UpgradeConfig = Field(default_factory=UpgradeConfig)
    server: ServerConfig = Field(default_factory=ServerConfig)
    computer: ComputerConfig = Field(default_factory=ComputerConfig)
    safety: SafetyConfig = Field(default_factory=SafetyConfig)
    agent: AgentConfig = Field(default_factory=AgentConfig)
    pi: PiConfig = Field(default_factory=PiConfig)
    arduino: ArduinoConfig = Field(default_factory=ArduinoConfig)
    workspace: str = ""

    _path: Optional[Path] = None
    _env_keys: dict = {}

    # ----------------------------------------------------------------- helpers
    @property
    def workspace_dir(self) -> Path:
        p = Path(self.workspace) if self.workspace else Path.home() / "JarvisProjects"
        p.mkdir(parents=True, exist_ok=True)
        return p

    def provider(self, name: str) -> Optional[ProviderConfig]:
        for p in self.llm.providers:
            if p.name == name:
                return p
        return None

    def apply_env(self) -> None:
        env_map = {
            "gemini": ("GEMINI_API_KEY", "GOOGLE_API_KEY"),
            "abacus": ("ABACUS_API_KEY", "ROUTELLM_API_KEY"),
            "freellmapi": ("FREELLMAPI_API_KEY",),
            "openrouter": ("OPENROUTER_API_KEY",),
        }
        env_keys: dict[str, str] = {}
        for name, keys in env_map.items():
            for k in keys:
                if os.environ.get(k):
                    env_keys[name] = os.environ[k]
                    break
        for name, keys in {"cartesia": ("CARTESIA_API_KEY",), "fish": ("FISH_API_KEY", "FISH_AUDIO_API_KEY")}.items():
            env_keys.update({name: os.environ[k] for k in keys if os.environ.get(k)})
        self._env_keys = env_keys
        if os.environ.get("FREELLMAPI_BASE_URL") and self.provider("freellmapi"):
            self.provider("freellmapi").base_url = os.environ["FREELLMAPI_BASE_URL"]

    def effective_key(self, p: ProviderConfig) -> str:
        """Ayar dosyasındaki anahtar; yoksa ortam değişkeni (diske yazılmaz)."""
        return p.api_key or self._env_keys.get(p.name, "")

    def voice_key(self, engine: str) -> str:
        """Ses motorunun (cartesia | fish) anahtarı: ayar dosyası, yoksa ortam değişkeni."""
        sec = getattr(self.voice, engine, None)
        return str(getattr(sec, "api_key", "") or self._env_keys.get(engine, "")).strip()

    def add_device(self, name: str) -> str:
        import time
        token = secrets.token_urlsafe(32)
        self.server.devices.append(DeviceToken(name=name, token=token, created=time.time()))
        self.save()
        return token

    def save(self, path: Path | None = None) -> None:
        path = path or self._path or (data_dir() / "config.yaml")
        with _SAVE_LOCK:
            data = self.model_dump(mode="json")
            tmp = path.with_suffix(".tmp")
            tmp.write_text(yaml.safe_dump(data, allow_unicode=True, sort_keys=False),
                           encoding="utf-8")
            tmp.replace(path)
        self._path = path

    def public_dict(self) -> dict:
        """API anahtarları maskelenmiş ayarlar (arayüz için)."""
        data = self.model_dump(mode="json")
        for p in data["llm"]["providers"]:
            key = p.get("api_key") or self._env_keys.get(p["name"], "")
            p["api_key_set"] = bool(key)
            p["api_key"] = mask_key(key)
        for eng in VOICE_KEYS:
            key = self.voice_key(eng)
            data["voice"][eng]["api_key_set"] = bool(key)
            data["voice"][eng]["api_key"] = mask_key(key)
        data["server"]["devices"] = [{"name": d["name"], "created": d["created"]}
                                     for d in data["server"]["devices"]]
        if data["pi"].get("password"):
            data["pi"]["password"] = "•••"
        if data["pi"].get("agent_token"):
            data["pi"]["agent_token"] = "•••"
        return data

    def update_from(self, patch: dict) -> None:
        """Arayüzden gelen kısmi ayarları uygular (maskeli anahtarları korur)."""
        current = self.model_dump(mode="json")
        providers_patch = (patch.get("llm") or {}).pop("providers", None)
        for eng in VOICE_KEYS:
            sec = (patch.get("voice") or {}).get(eng)
            if isinstance(sec, dict):
                sec.pop("api_key_set", None)
                if "api_key" in sec and masked(sec["api_key"]):
                    sec.pop("api_key")
                elif sec.get("api_key"):
                    sec["api_key"] = str(sec["api_key"]).strip()
        _deep_merge(current, patch)
        if providers_patch is not None:
            by_name = {p["name"]: p for p in current["llm"]["providers"]}
            for pp in providers_patch:
                name = pp.get("name")
                if not name:
                    continue
                target = by_name.get(name)
                if target is None:
                    target = ProviderConfig(name=name).model_dump(mode="json")
                    current["llm"]["providers"].append(target)
                    by_name[name] = target
                for k, v in pp.items():
                    if k == "api_key" and masked(v):
                        continue
                    if k == "api_key_set":
                        continue
                    target[k] = v
        for secret in ("password", "agent_token"):
            if current["pi"].get(secret) == "•••":
                current["pi"][secret] = getattr(self.pi, secret)
        current["server"]["devices"] = [d.model_dump() for d in self.server.devices]
        new = Config.model_validate(current)
        for field in Config.model_fields:
            setattr(self, field, getattr(new, field))
        self.save()


VOICE_KEYS = ("cartesia", "fish")


def mask_key(key: str) -> str:
    return (key[:4] + "…" + key[-4:]) if len(key) > 10 else ("•••" if key else "")


def masked(value: Any) -> bool:
    """Arayüzden geri gelen değer anahtarın kendisi değil, boş ya da maskeli hâli mi?"""
    return not value or "…" in str(value) or value == "•••"


def _deep_merge(base: dict, patch: dict) -> None:
    for k, v in patch.items():
        if isinstance(v, dict) and isinstance(base.get(k), dict):
            _deep_merge(base[k], v)
        else:
            base[k] = v


def load_config(path: Path | None = None) -> Config:
    path = path or (data_dir() / "config.yaml")
    if path.exists():
        raw = yaml.safe_load(path.read_text(encoding="utf-8")) or {}
        cfg = Config.model_validate(raw)
        # Yeni sürümlerde eklenen varsayılan sağlayıcıları ekle
        names = {p.name for p in cfg.llm.providers}
        for p in _default_providers():
            if p.name not in names:
                cfg.llm.providers.append(p)
                if p.name not in cfg.llm.order:
                    cfg.llm.order.append(p.name)
    else:
        cfg = Config()
    if cfg.agent.history_turns == 16:
        cfg.agent.history_turns = 40      # v1.5'e kadar 16 (8 soru-cevap): Jarvis çabuk unutuyordu
    if cfg.live.min_speech == 520.0:
        cfg.live.min_speech = 380.0   # v1.4.0'ın yüksek eşiği kısık sesi kaçırıyordu
    cfg._path = path
    cfg.apply_env()
    if not path.exists():
        cfg.save(path)
    return cfg
