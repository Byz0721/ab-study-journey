"""Standalone localhost Web Studio Bridge for non-MCP-App clients (Codex CLI, DeepSeek Harness, Claude Code, Cursor).

Serves the exact same single-file StudyJourney UI (`web/dist/index.html`) over localhost HTTP
and bridges `/api/tool` JSON calls directly to the Python backend in `server.py`.

Usage:
    python server/web_bridge.py [--host 127.0.0.1] [--port 8765] [--daemon] [--no-open]
"""
from __future__ import annotations

import argparse
import inspect
import json
import os
import platform
import subprocess
import sys
import time
import urllib.request
import webbrowser
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

SERVER_DIR = Path(__file__).resolve().parent
if str(SERVER_DIR) not in sys.path:
    sys.path.insert(0, str(SERVER_DIR))

import server as mcp_server  # noqa: E402
import storage  # noqa: E402

# Whitelist of app_* tool handlers exposed to the local browser studio
TOOL_HANDLERS: dict[str, Any] = {
    name: fn
    for name, fn in inspect.getmembers(mcp_server, inspect.isfunction)
    if name.startswith("app_")
}


def _check_health(host: str, port: int, timeout: float = 1.2) -> bool:
    try:
        with urllib.request.urlopen(f"http://{host}:{port}/api/health", timeout=timeout) as resp:
            return resp.status == 200
    except Exception:
        return False


class StudyWebHandler(BaseHTTPRequestHandler):
    server_version = "StudyJourneyWeb/2.1"

    def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
        pass

    def _send_json(self, status: int, payload: dict[str, Any]) -> None:
        raw = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self) -> None:
        if self.path in ("/", "/index.html"):
            html = mcp_server.app_html().encode("utf-8")
            self.send_response(HTTPStatus.OK)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(html)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(html)
            return
        if self.path == "/api/health":
            root = storage.get_courseware_root()
            self._send_json(
                HTTPStatus.OK,
                {
                    "ok": True,
                    "app": "StudyJourney",
                    "pid": os.getpid(),
                    "courseware_root": str(root) if root else "",
                    "tools": sorted(TOOL_HANDLERS.keys()),
                },
            )
            return
        self.send_error(HTTPStatus.NOT_FOUND)

    def do_POST(self) -> None:
        if self.path != "/api/tool":
            self.send_error(HTTPStatus.NOT_FOUND)
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
            body = self.rfile.read(length).decode("utf-8") if length > 0 else "{}"
            req = json.loads(body)
            name = str(req.get("name", "")).strip()
            args = req.get("arguments") or {}
            if not isinstance(args, dict):
                raise ValueError("arguments must be an object")
            fn = TOOL_HANDLERS.get(name)
            if fn is None:
                self._send_json(HTTPStatus.NOT_FOUND, {"error": f"Unknown tool: {name}"})
                return
            result = fn(**args)
            self._send_json(HTTPStatus.OK, {"result": result})
        except Exception as exc:
            self._send_json(HTTPStatus.BAD_REQUEST, {"error": str(exc)})


def _spawn_daemon(host: str, port: int, open_browser: bool) -> None:
    url = f"http://{host}:{port}/"
    if _check_health(host, port):
        print(f"[StudyJourney Web Studio] Already running at {url}", flush=True)
        if open_browser:
            try:
                webbrowser.open(url)
            except Exception:
                pass
        return

    logs_dir = storage.DATA_DIR / "logs"
    logs_dir.mkdir(parents=True, exist_ok=True)
    out_log = open(logs_dir / "web-stdout.log", "ab")
    err_log = open(logs_dir / "web-stderr.log", "ab")

    cmd = [sys.executable, str(Path(__file__).resolve()), "--host", host, "--port", str(port), "--no-open"]
    env = os.environ.copy()
    env["PYTHONUTF8"] = "1"
    env["PYTHONIOENCODING"] = "utf-8"

    kwargs: dict[str, Any] = {
        "stdin": subprocess.DEVNULL,
        "stdout": out_log,
        "stderr": err_log,
        "env": env,
        "close_fds": True,
    }
    if platform.system() == "Windows":
        kwargs["creationflags"] = (
            getattr(subprocess, "DETACHED_PROCESS", 0x00000008)
            | getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0x00000200)
            | getattr(subprocess, "CREATE_NO_WINDOW", 0x08000000)
        )
    else:
        kwargs["start_new_session"] = True

    proc = subprocess.Popen(cmd, **kwargs)
    out_log.close()
    err_log.close()

    pid_file = storage.DATA_DIR / "web.pid"
    pid_file.write_text(str(proc.pid), encoding="utf-8")

    # Wait briefly until HTTP server is accepting requests
    ready = False
    for _ in range(30):
        if _check_health(host, port, timeout=0.4):
            ready = True
            break
        time.sleep(0.15)

    if ready:
        print(f"[StudyJourney Web Studio] Detached background server started (PID {proc.pid}) at {url}", flush=True)
        if open_browser:
            try:
                webbrowser.open(url)
            except Exception:
                pass
    else:
        print(f"[StudyJourney Web Studio] Warning: server PID {proc.pid} did not answer /api/health yet; check {logs_dir / 'web-stderr.log'}", file=sys.stderr, flush=True)


def main() -> None:
    parser = argparse.ArgumentParser(description="StudyJourney / 阿B的学习之旅 Standalone Web Studio")
    parser.add_argument("--host", default="127.0.0.1", help="Bind host (default: 127.0.0.1)")
    parser.add_argument("--port", type=int, default=8765, help="Bind port (default: 8765)")
    parser.add_argument("--daemon", action="store_true", help="Launch detached background server that survives terminal/agent exit")
    parser.add_argument("--no-open", action="store_true", help="Do not auto-open the browser")
    args = parser.parse_args()

    storage.init_db()
    if args.daemon:
        _spawn_daemon(args.host, args.port, open_browser=not args.no_open)
        return

    url = f"http://{args.host}:{args.port}/"
    if _check_health(args.host, args.port):
        print(f"[StudyJourney Web Studio] Already running at {url}", flush=True)
        if not args.no_open:
            try:
                webbrowser.open(url)
            except Exception:
                pass
        return

    httpd = ThreadingHTTPServer((args.host, args.port), StudyWebHandler)
    print(f"[StudyJourney Web Studio] Running at {url}", flush=True)
    if not args.no_open:
        try:
            webbrowser.open(url)
        except Exception:
            pass
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\n[StudyJourney Web Studio] Stopped.", flush=True)


if __name__ == "__main__":
    main()
