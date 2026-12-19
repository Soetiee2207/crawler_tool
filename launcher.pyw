"""Silent launcher cho Threads Studio: khởi động server ẩn (không CMD) và mở cửa sổ App."""

from __future__ import annotations

import ctypes
import os
import shutil
import subprocess
import sys
import time
import urllib.error
import urllib.request
import webbrowser
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parent
URL = "http://127.0.0.1:8000"
HEALTH_URL = f"{URL}/api/config"
LOG_PATH = PROJECT_ROOT / ".cache" / "app.log"
MAX_LOG_BYTES = 2 * 1024 * 1024


def _is_running() -> bool:
    try:
        with urllib.request.urlopen(HEALTH_URL, timeout=0.8) as resp:
            return resp.status == 200
    except Exception:
        return False


def _rotate_log() -> None:
    LOG_PATH.parent.mkdir(parents=True, exist_ok=True)
    if LOG_PATH.exists() and LOG_PATH.stat().st_size > MAX_LOG_BYTES:
        bak = LOG_PATH.with_suffix(".log.1")
        if bak.exists():
            bak.unlink(missing_ok=True)
        LOG_PATH.replace(bak)


def _find_python_exe() -> str:
    venv_pyw = PROJECT_ROOT / ".venv" / "Scripts" / "pythonw.exe"
    if venv_pyw.exists():
        return str(venv_pyw)
    venv_py = PROJECT_ROOT / ".venv" / "Scripts" / "python.exe"
    if venv_py.exists():
        return str(venv_py)
    return sys.executable


def _start_server() -> None:
    _rotate_log()
    py = _find_python_exe()
    flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
    env = os.environ.copy()
    env["PYTHONUTF8"] = "1"
    env["PYTHONIOENCODING"] = "utf-8"
    with open(LOG_PATH, "a", encoding="utf-8") as log_file:
        subprocess.Popen(
            [py, "-m", "threads_crawler.cli", "web"],
            cwd=str(PROJECT_ROOT),
            env=env,
            stdout=log_file,
            stderr=log_file,
            stdin=subprocess.DEVNULL,
            creationflags=flags,
            close_fds=True,
        )


def _find_app_browser() -> str | None:
    candidates = [
        shutil.which("msedge"),
        r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
        r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
        shutil.which("chrome"),
        r"C:\Program Files\Google\Chrome\Application\chrome.exe",
        r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
        str(Path(os.environ.get("LOCALAPPDATA", "")) / r"Google\Chrome\Application\chrome.exe"),
    ]
    for c in candidates:
        if c and Path(c).exists():
            return str(c)
    return None


def _open_app_window() -> None:
    browser = _find_app_browser()
    if browser:
        subprocess.Popen(
            [browser, f"--app={URL}", "--new-window", "--window-size=1320,860"],
            cwd=str(PROJECT_ROOT),
            close_fds=True,
        )
    else:
        webbrowser.open(URL)


def _alert(msg: str) -> None:
    if sys.platform == "win32":
        ctypes.windll.user32.MessageBoxW(0, msg, "Threads Studio", 0x10)


def main() -> None:
    if not _is_running():
        _start_server()
        deadline = time.monotonic() + 25.0
        while time.monotonic() < deadline:
            if _is_running():
                break
            time.sleep(0.25)
        else:
            _alert(f"Không khởi động được server tại {URL}.\nKiểm tra log: {LOG_PATH}")
            return
    _open_app_window()


if __name__ == "__main__":
    main()
