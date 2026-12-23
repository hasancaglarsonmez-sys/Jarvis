// Raspberry Pi simülasyonu: Python kodu Pyodide (tarayıcıda Python) ile çalışır. gpiozero ve RPi.GPIO
// taklit edilir; pinler, servo, buzzer, mesafe sensörü vb. aynı simülatör panelinde görünür. Kod, sayfa
// donmasın diye async'e çevrilir (time.sleep → bekleme, döngülere nefes noktası).
import { SimState } from "./state.js";

export const PYODIDE_VERSION = "314.0.8";
export const PYODIDE_URL = `https://cdn.jsdelivr.net/npm/pyodide@${PYODIDE_VERSION}/`;

const BOARD_TO_BCM = { 3: 2, 5: 3, 7: 4, 8: 14, 10: 15, 11: 17, 12: 18, 13: 27, 15: 22, 16: 23, 18: 24, 19: 10, 21: 9, 22: 25, 23: 11, 24: 8, 26: 7, 27: 0, 28: 1, 29: 5, 31: 6, 32: 12, 33: 13, 35: 19, 36: 16, 37: 26, 38: 20, 40: 21 };

const PY_CORE = String.raw`
import ast, asyncio, inspect, sys, json, time as _rt
import simhost as _h

class _Stop(KeyboardInterrupt):
    pass

class _TaskStop(Exception):
    pass

_main = None

_n = 0
_last = 0.0
_watch = []          # girdi aygıtları (geri çağrılar için)

def _now():
    return _h.now()

def _check():
    if _h.check():
        # ana programda Ctrl+C gibi davranır; arka plan görevlerinde sessizce biter
        # (asyncio KeyboardInterrupt'ı olay döngüsüne fırlatır, o yüzden görevlerde ayrı tür)
        if asyncio.current_task() is _main:
            raise _Stop()
        raise _TaskStop()

def _poll():
    for d in list(_watch):
        try:
            d._poll()
        except (_Stop, _TaskStop):
            raise
        except Exception as e:
            _h.warn("Geri çağrı hatası: " + repr(e))

def _call(cb, *a):
    if cb is None:
        return
    try:
        n = cb.__code__.co_argcount - (1 if inspect.ismethod(cb) else 0)
    except AttributeError:
        n = 0
    r = cb(*a[:n])
    if inspect.isawaitable(r):
        spawn(r)

def spawn(coro):
    async def _w():
        try:
            await coro
        except (_TaskStop, _Stop, asyncio.CancelledError):
            pass
        except Exception as e:
            _h.warn("Arka plan görevi hatası: " + repr(e))
    return asyncio.ensure_future(_w())

async def _sim_y():
    global _n, _last
    _n += 1
    if _h.fast:
        _h.advance(0.00002)
    _check()
    _poll()
    if _h.fast:
        if _n % 300 == 0:
            await asyncio.sleep(0)
    else:
        t = _rt.monotonic()
        if t - _last > 0.012:
            _last = t
            await asyncio.sleep(0)

_wakes = []

async def _sim_sleep(s=0):
    global _n
    s = max(0.0, float(s or 0))
    if _h.fast:
        # sanal saat: birden çok görev uyuyorsa saat en erken uyanacak olana ilerler
        wake = _h.now() + s
        _wakes.append(wake)
        try:
            while True:
                _check()
                _poll()
                t = _h.now()
                if t >= wake - 1e-7:
                    break
                if len(asyncio.all_tasks()) <= 1 or wake <= min(_wakes):
                    # bekleme sırasında planlanmış bir girdi (buton vb.) varsa önce oraya ilerle
                    target = min(wake, _h.nextEvent())
                    _h.advance(max(0.0, target - t))
                    _check()
                    _poll()
                    if target >= wake - 1e-7:
                        break
                    await asyncio.sleep(0)
                    continue
                await asyncio.sleep(0)
        finally:
            _wakes.remove(wake)
        _n += 1
        if _n % 40 == 0 or len(asyncio.all_tasks()) > 1:
            await asyncio.sleep(0)
        return
    end = _rt.monotonic() + s
    while True:
        _check()
        _poll()
        left = end - _rt.monotonic()
        if left <= 0:
            break
        await asyncio.sleep(min(left, 0.03))
    _h.flush()

async def _sim_pause():
    while True:
        await _sim_sleep(0.05)

async def _sim_m(v):
    if inspect.isawaitable(v):
        return await v
    return v

SKIP = {"print", "range", "len", "int", "float", "str", "bool", "list", "dict", "set", "tuple", "abs", "min", "max", "round",
        "sum", "sorted", "enumerate", "zip", "map", "filter", "isinstance", "hasattr", "getattr", "setattr", "type", "format",
        "repr", "chr", "ord", "hex", "bin", "divmod", "pow", "any", "all", "iter", "next", "super", "open", "reversed", "id",
        "hash", "callable", "vars", "globals", "locals", "Exception", "ValueError", "KeyError", "RuntimeError", "object"}
SKIP_ATTR = {"append", "format", "join", "split", "strip", "get", "items", "keys", "values", "pop", "extend", "insert", "remove",
             "replace", "lower", "upper", "startswith", "endswith", "encode", "decode", "copy", "update", "count", "index",
             "rstrip", "lstrip", "zfill", "ljust", "rjust", "center", "add", "discard", "clear", "sort", "reverse"}

class _Async(ast.NodeTransformer):
    def _sync(self, node):
        if node.name.startswith("__") and node.name.endswith("__"):
            return True
        for d in node.decorator_list:
            n = d.id if isinstance(d, ast.Name) else d.attr if isinstance(d, ast.Attribute) else ""
            if n in ("property", "setter", "getter", "deleter", "contextmanager"):
                return True
        return any(isinstance(n, (ast.Yield, ast.YieldFrom)) for n in ast.walk(node))

    def visit_FunctionDef(self, node):
        if self._sync(node):
            return node
        node.body = [self.visit(b) for b in node.body]
        fields = {f: getattr(node, f, None) for f in node._fields}
        return ast.copy_location(ast.AsyncFunctionDef(**fields), node)

    def visit_AsyncFunctionDef(self, node):
        node.body = [self.visit(b) for b in node.body]
        return node

    def visit_ClassDef(self, node):
        node.body = [self.visit(n) if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef)) else n for n in node.body]
        return node

    def visit_Lambda(self, node):
        return node

    def visit_GeneratorExp(self, node):
        return node

    def visit_Import(self, node):
        for a in node.names:
            if a.name in ("time", "utime"):
                a.asname = a.asname or a.name
                a.name = "_simtime"
        return node

    def visit_ImportFrom(self, node):
        if node.module in ("time", "utime"):
            node.module = "_simtime"
        if node.module == "signal":
            node.names = [a for a in node.names if a.name != "pause"]
            if not node.names:
                return ast.Pass()
        return node

    def visit_Await(self, node):
        if isinstance(node.value, ast.Call):
            c = node.value
            c.func = self.visit(c.func)
            c.args = [self.visit(a) for a in c.args]
            c.keywords = [self.visit(k) for k in c.keywords]
            return node
        self.generic_visit(node)
        return node

    def visit_Call(self, node):
        self.generic_visit(node)
        f = node.func
        name = f.id if isinstance(f, ast.Name) else None
        attr = f.attr if isinstance(f, ast.Attribute) else None
        base = f.value.id if attr and isinstance(f.value, ast.Name) else None
        if name in SKIP or attr in SKIP_ATTR:
            return node
        if (attr == "sleep" and base in ("time", "utime", "asyncio", "_simtime")) or name == "sleep":
            return ast.Await(ast.Call(ast.Name("_sim_sleep", ast.Load()), node.args, node.keywords))
        if (attr in ("sleep_ms", "sleep_us") and base in ("time", "utime")) or name in ("sleep_ms", "sleep_us"):
            k = 1000.0 if (attr or name) == "sleep_ms" else 1000000.0
            arg = ast.BinOp(node.args[0], ast.Div(), ast.Constant(k)) if node.args else ast.Constant(0)
            return ast.Await(ast.Call(ast.Name("_sim_sleep", ast.Load()), [arg], []))
        if name == "pause" or (attr == "pause" and base == "signal"):
            return ast.Await(ast.Call(ast.Name("_sim_pause", ast.Load()), [], []))
        if attr == "run" and base == "asyncio" and node.args:
            return ast.Await(ast.Call(ast.Name("_sim_m", ast.Load()), [node.args[0]], []))
        return ast.Await(ast.Call(ast.Name("_sim_m", ast.Load()), [node], []))

    def _loop(self, node):
        self.generic_visit(node)
        node.body.insert(0, ast.Expr(ast.Await(ast.Call(ast.Name("_sim_y", ast.Load()), [], []))))
        return node

    visit_While = _loop
    visit_For = _loop

def transform(src):
    tree = ast.parse(src, "main.py")
    tree = _Async().visit(tree)
    ast.fix_missing_locations(tree)
    return compile(tree, "main.py", "exec", flags=ast.PyCF_ALLOW_TOP_LEVEL_AWAIT)

async def run(src):
    global _main
    _main = asyncio.current_task()
    asyncio.get_event_loop().set_exception_handler(lambda loop, ctx: None if isinstance(ctx.get("exception"), (_TaskStop, _Stop)) else loop.default_exception_handler(ctx))
    code = transform(src)
    g = {"__name__": "__main__", "_sim_y": _sim_y, "_sim_sleep": _sim_sleep, "_sim_pause": _sim_pause, "_sim_m": _sim_m}
    try:
        r = eval(code, g)
        if inspect.isawaitable(r):
            await r
        # arka plan görevleri (blink, geri çağrılar) süre dolana kadar çalışsın
        while [t for t in asyncio.all_tasks() if t is not asyncio.current_task() and not t.done()]:
            await _sim_sleep(0.05)
    except (_Stop, KeyboardInterrupt, SystemExit):
        pass
    finally:
        for t in asyncio.all_tasks():
            if t is not asyncio.current_task():
                t.cancel()

asleep = _sim_sleep
`;

const PY_TIME = String.raw`
import time as _rt
import simhost as _h
_start = _rt.time()
def time(): return _start + _h.now()
def monotonic(): return _h.now()
def perf_counter(): return _h.now()
def time_ns(): return int(time() * 1e9)
def monotonic_ns(): return int(_h.now() * 1e9)
def ticks_ms(): return int(_h.now() * 1000)
def ticks_us(): return int(_h.now() * 1e6)
def ticks_diff(a, b): return a - b
def sleep(s): _h.advance(float(s))
def sleep_ms(ms): _h.advance(ms / 1000)
def sleep_us(us): _h.advance(us / 1e6)
def localtime(t=None): return _rt.localtime(time() if t is None else t)
def gmtime(t=None): return _rt.gmtime(time() if t is None else t)
def strftime(f, t=None): return _rt.strftime(f, localtime() if t is None else t)
def ctime(t=None): return _rt.ctime(time() if t is None else t)
asctime = _rt.asctime
struct_time = _rt.struct_time
`;

const PY_GPIOZERO = String.raw`
import asyncio, math
import simhost as _h
import _jsim

def _key(pin):
    if isinstance(pin, int):
        return "GPIO%d" % pin
    s = str(pin).upper().replace("J8:", "BOARD")
    if s.startswith("BOARD"):
        return "GPIO%d" % _h.boardToBcm(int(s[5:]))
    if s.startswith("GPIO"):
        return s
    if s.startswith("BCM"):
        return "GPIO" + s[3:]
    return "GPIO" + s if s.isdigit() else s

class GPIOZeroError(Exception): pass
class BadPinFactory(GPIOZeroError): pass

class Device:
    def __init__(self, pin=None, *a, **k):
        self.pin = _key(pin) if pin is not None else None
        self.closed = False
    def close(self): self.closed = True
    def __enter__(self): return self
    def __exit__(self, *a): self.close()
    def __repr__(self): return "<gpiozero.%s pin=%s>" % (type(self).__name__, self.pin)

class OutputDevice(Device):
    def __init__(self, pin=None, active_high=True, initial_value=False, pin_factory=None, **k):
        super().__init__(pin)
        self.active_high = active_high
        self._v = 0
        self._task = None
        _h.setMode(self.pin, "OUTPUT")
        self._set(1 if initial_value else 0)
    def _set(self, v):
        self._v = v
        level = (1 if v else 0) if self.active_high else (0 if v else 1)
        _h.write(self.pin, level, None)
    def _cancel(self):
        if self._task and not self._task.done():
            self._task.cancel()
        self._task = None
    def on(self): self._cancel(); self._set(1)
    def off(self): self._cancel(); self._set(0)
    def toggle(self): self._cancel(); self._set(0 if self._v else 1)
    @property
    def value(self): return self._v
    @value.setter
    def value(self, v): self._cancel(); self._set(1 if v else 0)
    @property
    def is_active(self): return bool(self._v)
    is_lit = is_active
    def blink(self, on_time=1, off_time=1, n=None, background=True, **k):
        self._cancel()
        async def run():
            i = 0
            while n is None or i < n:
                self._set(1); await _jsim.asleep(on_time)
                self._set(0); await _jsim.asleep(off_time)
                i += 1
        self._task = _jsim.spawn(run())
        return None if background else self._task
    def beep(self, on_time=1, off_time=1, n=None, background=True):
        return self.blink(on_time, off_time, n, background)
    def close(self): self._cancel(); super().close()

DigitalOutputDevice = OutputDevice
class LED(OutputDevice): pass
class Buzzer(OutputDevice):
    def _set(self, v):
        OutputDevice._set(self, v)
        _h.comp("tone:" + self.pin, "tone", '{"pin": "%s", "freq": %d}' % (self.pin, 2000 if v else 0))

class PWMOutputDevice(OutputDevice):
    def __init__(self, pin=None, active_high=True, initial_value=0, frequency=100, **k):
        Device.__init__(self, pin)
        self.active_high = active_high
        self._v = 0
        self._task = None
        self.frequency = frequency
        _h.setMode(self.pin, "PWM")
        self._set(initial_value)
    def _set(self, v):
        v = max(0.0, min(1.0, float(v)))
        self._v = v
        d = v if self.active_high else 1 - v
        _h.write(self.pin, 1 if d > 0 else 0, int(round(d * 255)))
    def on(self): self._cancel(); self._set(1)
    def off(self): self._cancel(); self._set(0)
    def toggle(self): self._cancel(); self._set(1 - self._v)
    @property
    def value(self): return self._v
    @value.setter
    def value(self, v): self._cancel(); self._set(v)
    def pulse(self, fade_in_time=1, fade_out_time=1, n=None, background=True):
        self._cancel()
        async def run():
            i = 0
            while n is None or i < n:
                for k in range(26):
                    self._set(k / 25); await _jsim.asleep(fade_in_time / 25)
                for k in range(26):
                    self._set(1 - k / 25); await _jsim.asleep(fade_out_time / 25)
                i += 1
        self._task = _jsim.spawn(run())

class PWMLED(PWMOutputDevice): pass

class RGBLED(Device):
    def __init__(self, red=None, green=None, blue=None, active_high=True, initial_value=(0, 0, 0), pwm=True, **k):
        super().__init__(red)
        self.leds = [PWMLED(p, active_high) for p in (red, green, blue)]
        self.id = "rgb:" + _key(red)
        self._c = (0, 0, 0)
        self.color = initial_value
    @property
    def color(self): return self._c
    @color.setter
    def color(self, c):
        c = tuple(float(x) for x in c)
        if any(x > 1 for x in c):
            c = tuple(x / 255 for x in c)
        self._c = c
        for l, x in zip(self.leds, c): l.value = x
        _h.comp(self.id, "rgb", '{"color": [%d, %d, %d]}' % tuple(int(x * 255) for x in c))
    value = color
    def on(self): self.color = (1, 1, 1)
    def off(self): self.color = (0, 0, 0)
    def toggle(self): self.color = tuple(1 - x for x in self._c)
    @property
    def red(self): return self._c[0]
    @red.setter
    def red(self, v): self.color = (v, self._c[1], self._c[2])
    @property
    def green(self): return self._c[1]
    @green.setter
    def green(self, v): self.color = (self._c[0], v, self._c[2])
    @property
    def blue(self): return self._c[2]
    @blue.setter
    def blue(self, v): self.color = (self._c[0], self._c[1], v)
    def blink(self, on_time=1, off_time=1, on_color=(1, 1, 1), off_color=(0, 0, 0), n=None, background=True, **k):
        async def run():
            i = 0
            while n is None or i < n:
                self.color = on_color; await _jsim.asleep(on_time)
                self.color = off_color; await _jsim.asleep(off_time)
                i += 1
        _jsim.spawn(run())

class Motor(Device):
    def __init__(self, forward=None, backward=None, enable=None, pwm=True, **k):
        super().__init__(forward)
        self.id = "motor:" + _key(forward)
        self.f = PWMOutputDevice(forward)
        self.b = PWMOutputDevice(backward) if backward is not None else None
        self._s = 0
        self._emit()
    def _emit(self): _h.comp(self.id, "motor", '{"speed": %.2f}' % self._s)
    def forward(self, speed=1): self._s = speed; self.f.value = speed; self.b and setattr(self.b, "value", 0); self._emit()
    def backward(self, speed=1): self._s = -speed; self.f.value = 0; self.b and setattr(self.b, "value", speed); self._emit()
    def stop(self): self._s = 0; self.f.value = 0; self.b and setattr(self.b, "value", 0); self._emit()
    def reverse(self): self.backward(self._s) if self._s > 0 else self.forward(-self._s)
    @property
    def value(self): return self._s
    @value.setter
    def value(self, v): self.forward(v) if v >= 0 else self.backward(-v)
    @property
    def is_active(self): return self._s != 0

class PhaseEnableMotor(Motor): pass

class Robot(Device):
    def __init__(self, left=None, right=None, **k):
        super().__init__(left[0] if isinstance(left, (tuple, list)) else left)
        self.left_motor = Motor(*left) if isinstance(left, (tuple, list)) else left
        self.right_motor = Motor(*right) if isinstance(right, (tuple, list)) else right
    def forward(self, speed=1, **k): self.left_motor.forward(speed); self.right_motor.forward(speed)
    def backward(self, speed=1, **k): self.left_motor.backward(speed); self.right_motor.backward(speed)
    def left(self, speed=1): self.left_motor.backward(speed); self.right_motor.forward(speed)
    def right(self, speed=1): self.left_motor.forward(speed); self.right_motor.backward(speed)
    def stop(self): self.left_motor.stop(); self.right_motor.stop()

class Servo(Device):
    def __init__(self, pin=None, initial_value=0.0, min_pulse_width=1/1000, max_pulse_width=2/1000, frame_width=20/1000, **k):
        super().__init__(pin)
        _h.setMode(self.pin, "SERVO")
        self._v = None
        self.value = initial_value
    def _emit(self, angle): _h.comp("servo:" + self.pin, "servo", '{"pin": "%s", "angle": %d}' % (self.pin, int(round(angle))))
    @property
    def value(self): return self._v
    @value.setter
    def value(self, v):
        self._v = v
        if v is not None:
            v = max(-1.0, min(1.0, float(v)))
            self._emit((v + 1) * 90)
    def min(self): self.value = -1
    def mid(self): self.value = 0
    def max(self): self.value = 1
    def detach(self): self._v = None

class AngularServo(Servo):
    def __init__(self, pin=None, initial_angle=0.0, min_angle=-90, max_angle=90, **k):
        self.min_angle, self.max_angle = min_angle, max_angle
        Device.__init__(self, pin)
        _h.setMode(self.pin, "SERVO")
        self._v = None
        self.angle = initial_angle
    @property
    def angle(self): return self._a
    @angle.setter
    def angle(self, a):
        self._a = a
        if a is None: return
        a = max(min(self.min_angle, self.max_angle), min(max(self.min_angle, self.max_angle), float(a)))
        frac = (a - self.min_angle) / ((self.max_angle - self.min_angle) or 1)
        self._v = frac * 2 - 1
        self._emit(frac * 180)
    @property
    def value(self): return self._v
    @value.setter
    def value(self, v):
        if v is None: self._v = None; return
        self.angle = self.min_angle + (float(v) + 1) / 2 * (self.max_angle - self.min_angle)

class Tone(float):
    def __new__(cls, v=440.0, **k):
        if isinstance(v, str):
            notes = {"C": -9, "D": -7, "E": -5, "F": -4, "G": -2, "A": 0, "B": 2}
            n = notes.get(v[0].upper(), 0) + (1 if "#" in v else -1 if (len(v) > 2 and v[1] == "b") else 0)
            octv = int(v[-1]) if v[-1].isdigit() else 4
            v = 440.0 * 2 ** ((n + (octv - 4) * 12) / 12)
        elif "midi" in k:
            v = 440.0 * 2 ** ((k["midi"] - 69) / 12)
        return float.__new__(cls, v)
    @property
    def frequency(self): return float(self)

class TonalBuzzer(Device):
    def __init__(self, pin=None, initial_value=None, mid_tone=Tone("A4"), octaves=1, **k):
        super().__init__(pin)
        self._f = 0
        self.stop()
    def play(self, tone):
        self._f = float(Tone(tone) if isinstance(tone, str) else tone)
        _h.comp("tone:" + self.pin, "tone", '{"pin": "%s", "freq": %d}' % (self.pin, int(self._f)))
    def stop(self):
        self._f = 0
        _h.comp("tone:" + self.pin, "tone", '{"pin": "%s", "freq": 0}' % self.pin)
    @property
    def is_active(self): return self._f > 0

class InputDevice(Device):
    def __init__(self, pin=None, pull_up=False, active_state=None, bounce_time=None, pin_factory=None, **k):
        super().__init__(pin)
        self.pull_up = pull_up
        self.active_state = active_state if active_state is not None else (not pull_up if pull_up is not None else True)
        _h.setMode(self.pin, "INPUT_PULLUP" if pull_up else "INPUT")
        self.when_activated = None
        self.when_deactivated = None
        self._last = self.is_active
        self._t = _h.now()
        _jsim._watch.append(self)
    @property
    def is_active(self):
        return bool(_h.readDigital(self.pin)) == bool(self.active_state)
    @property
    def value(self): return 1 if self.is_active else 0
    @property
    def active_time(self): return _h.now() - self._t if self._last else None
    @property
    def inactive_time(self): return _h.now() - self._t if not self._last else None
    def _poll(self):
        a = self.is_active
        if a != self._last:
            self._last = a
            self._t = _h.now()
            _jsim._call(self.when_activated if a else self.when_deactivated, self)
    async def wait_for_active(self, timeout=None):
        end = None if timeout is None else _h.now() + timeout
        while not self.is_active:
            if end is not None and _h.now() >= end: return False
            await _jsim.asleep(0.01)
        return True
    async def wait_for_inactive(self, timeout=None):
        end = None if timeout is None else _h.now() + timeout
        while self.is_active:
            if end is not None and _h.now() >= end: return False
            await _jsim.asleep(0.01)
        return True
    def close(self):
        if self in _jsim._watch: _jsim._watch.remove(self)
        super().close()

DigitalInputDevice = InputDevice

class Button(InputDevice):
    def __init__(self, pin=None, pull_up=True, active_state=None, bounce_time=None, hold_time=1, hold_repeat=False, **k):
        super().__init__(pin, pull_up, active_state)
        self.hold_time = hold_time
        self.when_held = None
    is_pressed = InputDevice.is_active
    is_held = property(lambda self: self.is_active and (_h.now() - self._t) >= self.hold_time)
    when_pressed = property(lambda s: s.when_activated, lambda s, v: setattr(s, "when_activated", v))
    when_released = property(lambda s: s.when_deactivated, lambda s, v: setattr(s, "when_deactivated", v))
    async def wait_for_press(self, timeout=None): return await self.wait_for_active(timeout)
    async def wait_for_release(self, timeout=None): return await self.wait_for_inactive(timeout)

class LineSensor(InputDevice):
    when_line = property(lambda s: s.when_activated, lambda s, v: setattr(s, "when_activated", v))
    when_no_line = property(lambda s: s.when_deactivated, lambda s, v: setattr(s, "when_deactivated", v))
    line_detected = InputDevice.is_active

class MotionSensor(InputDevice):
    def __init__(self, pin=None, pull_up=False, **k):
        super().__init__(pin, pull_up)
        _h.comp("pir:" + self.pin, "pir", '{"pin": "%s"}' % self.pin)
    motion_detected = InputDevice.is_active
    when_motion = property(lambda s: s.when_activated, lambda s, v: setattr(s, "when_activated", v))
    when_no_motion = property(lambda s: s.when_deactivated, lambda s, v: setattr(s, "when_deactivated", v))
    async def wait_for_motion(self, timeout=None): return await self.wait_for_active(timeout)
    async def wait_for_no_motion(self, timeout=None): return await self.wait_for_inactive(timeout)

class LightSensor(InputDevice):
    def __init__(self, pin=None, threshold=0.1, **k):
        Device.__init__(self, pin)
        self.threshold = threshold
        self.when_light = None
        self.when_dark = None
        _h.setMode(self.pin, "INPUT")
        _h.comp("analog:" + self.pin, "analog", '{"pin": "%s", "label": "LDR"}' % self.pin)
        self._last = self.light_detected
        self._t = _h.now()
        _jsim._watch.append(self)
    @property
    def value(self): return _h.readAnalog(self.pin)
    @property
    def light_detected(self): return self.value > self.threshold
    is_active = light_detected
    def _poll(self):
        a = self.light_detected
        if a != self._last:
            self._last = a
            _jsim._call(self.when_light if a else self.when_dark, self)
    async def wait_for_light(self, timeout=None):
        while not self.light_detected: await _jsim.asleep(0.01)
    async def wait_for_dark(self, timeout=None):
        while self.light_detected: await _jsim.asleep(0.01)

class DistanceSensor(Device):
    def __init__(self, echo=None, trigger=None, queue_len=9, max_distance=1, threshold_distance=0.3, partial=True, **k):
        super().__init__(echo)
        self.max_distance = max_distance
        self.threshold_distance = threshold_distance
        self.when_in_range = None
        self.when_out_of_range = None
        _h.setMode(self.pin, "INPUT")
        if trigger is not None: _h.setMode(_key(trigger), "OUTPUT")
        _h.comp("sonar:" + self.pin, "sonar", '{"pin": "%s"}' % self.pin)
        self._last = self.in_range
        _jsim._watch.append(self)
    @property
    def distance(self): return min(self.max_distance, max(0.0, _h.distance(self.pin) / 100.0))
    @property
    def value(self): return self.distance / self.max_distance
    @property
    def in_range(self): return self.distance < self.threshold_distance
    def _poll(self):
        a = self.in_range
        if a != self._last:
            self._last = a
            _jsim._call(self.when_in_range if a else self.when_out_of_range, self)
    async def wait_for_in_range(self, timeout=None):
        while not self.in_range: await _jsim.asleep(0.02)
    async def wait_for_out_of_range(self, timeout=None):
        while self.in_range: await _jsim.asleep(0.02)

class MCP3008(Device):
    def __init__(self, channel=0, differential=False, max_voltage=3.3, **k):
        self.pin = "CH%d" % channel
        self.max_voltage = max_voltage
        _h.comp("analog:" + self.pin, "analog", '{"pin": "%s", "label": "MCP3008"}' % self.pin)
    @property
    def value(self): return _h.readAnalog(self.pin)
    @property
    def raw_value(self): return int(self.value * 1023)
    @property
    def voltage(self): return self.value * self.max_voltage
MCP3004 = MCP3208 = MCP3002 = MCP3008

class CPUTemperature(Device):
    def __init__(self, *a, **k): self.pin = None
    temperature = property(lambda s: 48.3)
    value = property(lambda s: 0.48)
class LoadAverage(CPUTemperature): load_average = property(lambda s: 0.12)
class DiskUsage(CPUTemperature): usage = property(lambda s: 41.0)
class PingServer(CPUTemperature): is_active = property(lambda s: True)

class LEDBoard(Device):
    def __init__(self, *pins, pwm=False, **k):
        super().__init__(pins[0] if pins else None)
        self.leds = [(PWMLED(p) if pwm else LED(p)) for p in pins]
    def on(self, *i): [l.on() for l in (self.leds if not i else [self.leds[x] for x in i])]
    def off(self, *i): [l.off() for l in (self.leds if not i else [self.leds[x] for x in i])]
    def toggle(self, *i): [l.toggle() for l in (self.leds if not i else [self.leds[x] for x in i])]
    @property
    def value(self): return tuple(l.value for l in self.leds)
    @value.setter
    def value(self, v): [setattr(l, "value", x) for l, x in zip(self.leds, v)]
    def __getitem__(self, i): return self.leds[i]
    def __len__(self): return len(self.leds)
    def __iter__(self): return iter(self.leds)
LEDBarGraph = LEDBoard
class TrafficLights(LEDBoard):
    def __init__(self, red=None, amber=None, green=None, pwm=False, **k):
        super().__init__(red, amber, green, pwm=pwm)
        self.red, self.amber, self.green = self.leds
        self.yellow = self.amber

class Device_pin_factory: pass
`;

const PY_RPI = String.raw`
import simhost as _h
import _jsim
BCM, BOARD = 11, 10
OUT, IN = 0, 1
HIGH, LOW = 1, 0
PUD_OFF, PUD_DOWN, PUD_UP = 20, 21, 22
RISING, FALLING, BOTH = 31, 32, 33
VERSION = "0.7.1-sim"
RPI_INFO = {"P1_REVISION": 3, "TYPE": "Pi 4 Model B (sim)"}
_mode = None
_events = {}
def setwarnings(f): pass
def setmode(m):
    global _mode
    _mode = m
def getmode(): return _mode
def _k(p):
    p = int(p)
    return "GPIO%d" % (_h.boardToBcm(p) if _mode == BOARD else p)
def setup(ch, direction, pull_up_down=PUD_OFF, initial=None):
    if isinstance(ch, (list, tuple)):
        for c in ch: setup(c, direction, pull_up_down, initial)
        return
    if _mode is None:
        raise RuntimeError("Please set pin numbering mode using GPIO.setmode(GPIO.BOARD) or GPIO.setmode(GPIO.BCM)")
    if direction == OUT:
        _h.setMode(_k(ch), "OUTPUT")
        if initial is not None: output(ch, initial)
    else:
        _h.setMode(_k(ch), "INPUT_PULLUP" if pull_up_down == PUD_UP else "INPUT")
def output(ch, v):
    if isinstance(ch, (list, tuple)):
        vs = v if isinstance(v, (list, tuple)) else [v] * len(ch)
        for c, x in zip(ch, vs): output(c, x)
        return
    _h.write(_k(ch), 1 if v else 0, None)
def input(ch): return _h.readDigital(_k(ch))
def cleanup(ch=None): _events.clear()
def gpio_function(ch): return OUT

class _Ev:
    def __init__(self, ch, edge, cb, bt):
        self.ch, self.edge, self.cbs, self.last, self.hit = ch, edge, ([cb] if cb else []), input(ch), False
        _jsim._watch.append(self)
    def _poll(self):
        v = input(self.ch)
        if v == self.last: return
        self.last = v
        if self.edge == BOTH or (self.edge == RISING and v) or (self.edge == FALLING and not v):
            self.hit = True
            for cb in self.cbs: _jsim._call(cb, self.ch)
def add_event_detect(ch, edge, callback=None, bouncetime=None):
    _events[ch] = _Ev(ch, edge, callback, bouncetime)
def add_event_callback(ch, callback):
    if ch in _events: _events[ch].cbs.append(callback)
def remove_event_detect(ch):
    e = _events.pop(ch, None)
    if e in _jsim._watch: _jsim._watch.remove(e)
def event_detected(ch):
    e = _events.get(ch)
    if e and e.hit:
        e.hit = False
        return True
    return False
async def wait_for_edge(ch, edge, bouncetime=None, timeout=None):
    last = input(ch)
    end = None if timeout is None else _h.now() + timeout / 1000
    while True:
        await _jsim.asleep(0.002)
        v = input(ch)
        if v != last and (edge == BOTH or (edge == RISING and v) or (edge == FALLING and not v)):
            return ch
        last = v
        if end is not None and _h.now() >= end:
            return None

class PWM:
    def __init__(self, ch, freq):
        self.k, self.f, self.dc = _k(ch), float(freq), 0
        _h.setMode(self.k, "PWM")
    def _emit(self):
        _h.write(self.k, 1 if self.dc > 0 else 0, int(round(self.dc * 2.55)))
        if 40 <= self.f <= 60 and self.dc > 0:
            ang = max(0, min(180, (self.dc - 2.5) / 10 * 180))
            _h.comp("servo:" + self.k, "servo", '{"pin": "%s", "angle": %d}' % (self.k, int(round(ang))))
    def start(self, dc): self.dc = float(dc); self._emit()
    def ChangeDutyCycle(self, dc): self.dc = float(dc); self._emit()
    def ChangeFrequency(self, f): self.f = float(f)
    def stop(self): self.dc = 0; self._emit()
`;

const PY_EXTRA = {
  "Adafruit_DHT.py": String.raw`
import simhost as _h
DHT11, DHT22, AM2302 = 11, 22, 22
def read_retry(sensor, pin, *a, **k):
    _h.comp("dht:GPIO%s" % pin, "dht", '{"pin": "GPIO%s"}' % pin)
    t, h = _h.dht()
    return (h, t)
read = read_retry
`,
  "adafruit_dht.py": String.raw`
import simhost as _h
class _D:
    def __init__(self, pin, use_pulseio=True):
        self.pin = "GPIO%s" % getattr(pin, "id", pin)
        _h.comp("dht:" + self.pin, "dht", '{"pin": "%s"}' % self.pin)
    @property
    def temperature(self): return _h.dht()[0]
    @property
    def humidity(self): return _h.dht()[1]
    def exit(self): pass
class DHT22(_D): pass
class DHT11(_D): pass
class DHT21(_D): pass
`,
  "board.py": "class _P(int):\n    @property\n    def id(self): return int(self)\n" + Array.from({ length: 28 }, (_, i) => `D${i} = _P(${i})`).join("\n") + "\nSCL = _P(3)\nSDA = _P(2)\nSCK = _P(11)\nMOSI = _P(10)\nMISO = _P(9)\n",
  "digitalio.py": String.raw`
import simhost as _h
class Direction: INPUT, OUTPUT = 0, 1
class Pull: UP, DOWN = 1, 2
class DigitalInOut:
    def __init__(self, pin):
        self.k = "GPIO%d" % int(pin)
        self._d = 0
        self._pull = None
    @property
    def direction(self): return self._d
    @direction.setter
    def direction(self, d):
        self._d = d
        _h.setMode(self.k, "OUTPUT" if d == 1 else ("INPUT_PULLUP" if self._pull == 1 else "INPUT"))
    @property
    def pull(self): return self._pull
    @pull.setter
    def pull(self, p):
        self._pull = p
        if self._d == 0: _h.setMode(self.k, "INPUT_PULLUP" if p == 1 else "INPUT")
    @property
    def value(self): return bool(_h.readDigital(self.k))
    @value.setter
    def value(self, v): _h.write(self.k, 1 if v else 0, None)
    def switch_to_output(self, value=False): self.direction = 1; self.value = value
    def switch_to_input(self, pull=None): self._pull = pull; self.direction = 0
    def deinit(self): pass
`,
};
const STUB_MODULES = ["smbus", "smbus2", "spidev", "picamera", "picamera2", "RPLCD", "RPLCD.i2c", "Adafruit_CharLCD", "neopixel", "pigpio",
  "w1thermsensor", "mfrc522", "Adafruit_SSD1306", "luma", "luma.core", "luma.oled", "serial", "busio", "adafruit_ssd1306", "sense_hat", "cv2", "lgpio"];

const PY_STUBS = String.raw`
import sys, types
import simhost as _h
class _Stub:
    def __init__(self, *a, **k): pass
    def __call__(self, *a, **k): return _Stub()
    def __getattr__(self, n):
        if n.startswith("__"): raise AttributeError(n)
        return _Stub()
    def __int__(self): return 0
    def __float__(self): return 0.0
    def __bool__(self): return False
    def __iter__(self): return iter(())
    def __repr__(self): return "<sim stub>"
class _Mod(types.ModuleType):
    def __getattr__(self, n):
        if n.startswith("__"): raise AttributeError(n)
        _h.warn("'%s.%s' simülasyonda taklit ediliyor (gerçek donanım yok)." % (self.__name__, n))
        return _Stub
for m in STUBS:
    if m not in sys.modules:
        sys.modules[m] = _Mod(m)
`;

let pyPromise = null;

async function loadPy(url, indexURL, emit) {
  if (!pyPromise) {
    pyPromise = (async () => {
      emit({ type: "status", text: "Python (Pyodide) yükleniyor… ilk seferde ~10 MB indirilir." });
      const mod = await import(/* @vite-ignore */ url + "pyodide.mjs");
      const py = await mod.loadPyodide({ indexURL: indexURL || url });
      const FS = py.FS;
      FS.mkdirTree("/sim/RPi");
      FS.writeFile("/sim/_jsim.py", PY_CORE);
      FS.writeFile("/sim/_simtime.py", PY_TIME);
      FS.writeFile("/sim/gpiozero.py", PY_GPIOZERO);
      FS.writeFile("/sim/RPi/__init__.py", "");
      FS.writeFile("/sim/RPi/GPIO.py", PY_RPI);
      for (const [n, src] of Object.entries(PY_EXTRA)) FS.writeFile("/sim/" + n, src);
      py.runPython("import sys, importlib\nif '/sim' not in sys.path: sys.path.insert(0, '/sim')\nimportlib.invalidate_caches()");
      return py;
    })();
    pyPromise.catch(() => { pyPromise = null; });
  }
  return pyPromise;
}

/** Python kodunu simüle eder. Dönüş: SimState özeti. */
export async function runPi({ code, fast = false, seconds = 5, inputs = [], emit = () => {}, onState, pyodideUrl = PYODIDE_URL, indexURL }) {
  const st = new SimState({ emit, fast, durationMs: Math.max(100, Math.min(120000, seconds * 1000)), inputs, maxRealMs: 20000 });
  onState?.(st);
  let py;
  try { py = await loadPy(pyodideUrl, indexURL, emit); }
  catch (e) {
    st.error = "Python motoru yüklenemedi (internet gerekli): " + (e?.message || e);
    emit({ type: "error", text: st.error });
    return st.summary();
  }
  // yükleme süresi sanal zamana sayılmasın
  st.t0 = performance.now(); st.lastYield = st.t0;
  if (st.fast) st.applyScript();  // t=0 girdileri (ör. başlangıç mesafesi) ilk okumadan önce
  const host = {
    get fast() { return st.fast; },
    now: () => st.nowUs() / 1e6,
    advance: (s) => { if (st.fast) st.vt += Math.max(0, s) * 1e6; },
    check: () => {
      if (st.stopped) return true;
      if (st.fast) {
        if (st.vt >= st.durationUs) return true;
        if (performance.now() - st.t0 > st.maxRealMs) { st.warn("Simülasyon gerçek zamanda çok uzun sürdü; erken durduruldu."); return true; }
        st.applyScript();
      } else if (performance.now() - st.lastFlush > 33) st.flush();
      return false;
    },
    flush: () => st.flush(),
    nextEvent: () => (st.script.length ? (st.script[0].at ?? st.script[0].t ?? 0) / 1000 : 1e12),
    setMode: (p, m) => st.setMode(String(p), m),
    write: (p, v, pwm) => st.write(String(p), v, pwm == null ? null : Number(pwm)),
    readDigital: (p) => st.readDigital(String(p)),
    readAnalog: (p) => st.readAnalog(String(p), 1023) / 1023,
    distance: (p) => st.distance(String(p)),
    dht: () => [st.inputs.dht.temp, st.inputs.dht.hum],
    comp: (id, kind, json) => st.comp(String(id), String(kind), json ? JSON.parse(json) : {}),
    print: (s) => st.print(s),
    warn: (s) => st.warn(String(s)),
    boardToBcm: (n) => BOARD_TO_BCM[n] ?? n,
  };
  py.registerJsModule("simhost", host);
  py.setStdout({ batched: (s) => st.print(s + "\n") });
  py.setStderr({ batched: (s) => { if (!/Task exception was never retrieved|_Stop/.test(s)) st.print(s + "\n"); } });
  py.setStdin({ stdin: () => { const s = st.inputs.serial; const i = s.indexOf("\n"); if (i < 0) return ""; st.inputs.serial = s.slice(i + 1); return s.slice(0, i + 1); } });
  emit({ type: "started", board: "pi", warnings: [], libs: [] });
  try {
    py.globals.set("STUBS", py.toPy(STUB_MODULES));
    await py.runPythonAsync(PY_STUBS);
    // önceki çalıştırmanın modüllerini sıfırla (aygıt listeleri temiz başlasın)
    await py.runPythonAsync("import sys\nfor _m in ['simhost','gpiozero','RPi','RPi.GPIO','_jsim','_simtime','Adafruit_DHT','adafruit_dht','board','digitalio']:\n    sys.modules.pop(_m, None)\nimport _jsim");
    py.globals.set("__user_src", String(code || ""));
    await py.runPythonAsync("await _jsim.run(__user_src)");
  } catch (e) {
    const msg = String(e?.message || e);
    const lines = msg.trim().split("\n");
    const where = [...msg.matchAll(/File "main\.py", line (\d+)/g)].pop();
    st.error = (lines.at(-1) || msg) + (where ? ` (satır ${where[1]})` : "");
    emit({ type: "error", text: st.error });
  }
  st.flush();
  const sum = st.summary();
  emit({ type: "done", summary: sum });
  return sum;
}
