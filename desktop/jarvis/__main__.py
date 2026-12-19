import os
import sys
import tempfile
import traceback


def _crash_report(exc: BaseException) -> None:
    """Pencereli exe'de konsol yok: başlangıç hatalarını dosyaya yaz ve kullanıcıya göster."""
    text = "".join(traceback.format_exception(type(exc), exc, exc.__traceback__))
    paths = []
    try:
        from jarvis.config import data_dir
        paths.append(os.path.join(str(data_dir()), "crash.log"))
    except Exception:
        pass
    paths.append(os.path.join(tempfile.gettempdir(), "jarvis-crash.log"))
    for p in paths:
        try:
            with open(p, "w", encoding="utf-8") as f:
                f.write(text)
        except OSError:
            continue
    if sys.stderr is not None:
        sys.stderr.write(text)
    elif sys.platform == "win32" and not os.environ.get("CI"):
        try:
            import ctypes
            ctypes.windll.user32.MessageBoxW(
                None, f"Jarvis başlatılamadı:\n\n{exc}\n\nAyrıntı: {paths[0]}", "J.A.R.V.I.S.", 0x10)
        except Exception:
            pass


if __name__ == "__main__":
    try:
        from jarvis.app import main
        main()
    except SystemExit:
        raise
    except BaseException as e:  # noqa: BLE001
        _crash_report(e)
        sys.exit(1)
