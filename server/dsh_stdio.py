"""Serve workbench actions over the desktop plugin's private child-process pipe."""
from __future__ import annotations

import json
import sys
from concurrent.futures import ThreadPoolExecutor
from threading import Lock

from web_bridge import TOOL_HANDLERS


def main() -> None:
    wire = sys.stdout
    sys.stdout = sys.stderr
    lock = Lock()

    def handle(message: dict) -> None:
        reply = {"id": message["id"]}
        try:
            handler = TOOL_HANDLERS.get(message["name"])
            if handler is None or message["name"] == "app_html":
                raise ValueError("该操作不属于学习工作台")
            reply["result"] = handler(**message["arguments"])
        except Exception as exc:
            reply["error"] = str(exc)
        with lock:
            wire.write(json.dumps(reply, ensure_ascii=False) + "\n")
            wire.flush()

    with ThreadPoolExecutor(max_workers=4) as pool:
        for line in sys.stdin:
            pool.submit(handle, json.loads(line))


if __name__ == "__main__":
    main()
