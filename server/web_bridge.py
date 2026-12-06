"""Standalone localhost Web Studio Bridge for non-MCP-App clients (Codex CLI, DeepSeek Harness, Claude Code, Cursor).

Serves the exact same single-file StudyJourney UI (`web/dist/index.html`) over localhost HTTP
and bridges `/api/tool` JSON calls directly to the Python backend in `server.py`.

Usage:
    python server/web_bridge.py [--host 127.0.0.1] [--port 8765] [--no-open]
"""
from __future__ import annotations

import argparse
import inspect
import json
import sys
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


class StudyWebHandler(BaseHTTPRequestHandler):
    server_version = "StudyJourneyWeb/1.0"

    def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
        # Keep stdout clean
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


def main() -> None:
    parser = argparse.ArgumentParser(description="StudyJourney / 阿B的学习之旅 Standalone Web Studio")
    parser.add_argument("--host", default="127.0.0.1", help="Bind host (default: 127.0.0.1)")
    parser.add_argument("--port", type=int, default=8765, help="Bind port (default: 8765)")
    parser.add_argument("--no-open", action="store_true", help="Do not auto-open the browser")
    args = parser.parse_args()

    storage.init_db()
    httpd = ThreadingHTTPServer((args.host, args.port), StudyWebHandler)
    url = f"http://{args.host}:{args.port}/"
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
