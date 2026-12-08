"""Locally rendered teaching diagrams and plots for text-only hosts."""
from __future__ import annotations

import base64
import json
import math
import os
import re
import uuid
from pathlib import Path
from typing import Any

import storage


def _view_key(view_id: str) -> str:
    if not re.fullmatch(r"[A-Za-z0-9._:-]{1,128}", view_id):
        raise ValueError("无效的工作台会话标识")
    return f"dsh_study_visual:{view_id}"


def _font(size: int):
    from PIL import ImageFont

    windows = Path(os.environ.get("WINDIR", "C:/Windows")) / "Fonts"
    for candidate in (
        windows / "msyh.ttc",
        Path("/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc"),
        Path("/System/Library/Fonts/PingFang.ttc"),
    ):
        if candidate.is_file():
            return ImageFont.truetype(str(candidate), size)
    return ImageFont.load_default(size)


def _plot(path: Path, title: str, values: dict[str, Any]) -> None:
    from PIL import Image, ImageDraw

    raw = values.get("points")
    if not isinstance(raw, list) or not 2 <= len(raw) <= 500:
        raise ValueError("请提供 2 至 500 个数值点")
    points = []
    for pair in raw:
        if not isinstance(pair, list) or len(pair) != 2:
            raise ValueError("每个数据点需要一对 [x, y]")
        if any(type(value) not in (float, int) or not math.isfinite(value) or abs(value) > 1e100 for value in pair):
            raise ValueError("坐标必须是有限数字")
        points.append(pair)
    mode = values.get("style", "line")
    if mode not in ("line", "scatter"):
        raise ValueError("绘图类型须为 line 或 scatter")

    def extent(coordinates):
        start, end = min(coordinates), max(coordinates)
        padding = (end - start) * 0.06 or (abs(start) * 0.06 or 1)
        return start - padding, end + padding

    xmin, xmax = extent([p[0] for p in points])
    ymin, ymax = extent([p[1] for p in points])
    width, height = 900, 520
    left, top, right, bottom = 110, 74, 860, 430
    img = Image.new("RGB", (width, height), "#F9F7FF")
    draw = ImageDraw.Draw(img)
    heading, text, tick = _font(25), _font(18), _font(14)
    ink, muted, violet = "#25203B", "#615875", "#6046D4"
    draw.text((width // 2, 18), title, font=heading, fill=ink, anchor="mt")
    for i in range(6):
        t = i / 5
        px, py = left + t * (right - left), bottom - t * (bottom - top)
        draw.line((px, top, px, bottom), fill="#E6E0F4")
        draw.line((left, py, right, py), fill="#E6E0F4")
        draw.text((px, bottom + 12), f"{xmin + t * (xmax - xmin):.4g}", fill=muted, font=tick, anchor="mt")
        draw.text((left - 10, py), f"{ymin + t * (ymax - ymin):.4g}", fill=muted, font=tick, anchor="rm")
    draw.line([(left, top), (left, bottom), (right, bottom)], fill=muted, width=2)
    draw.text(((left + right) // 2, bottom + 45), str(values.get("x_label", "x"))[:60], fill=ink, font=text, anchor="mt")
    draw.text((left, top - 24), str(values.get("y_label", "y"))[:60], fill=ink, font=text, anchor="ls")
    pixels = [
        (left + (x - xmin) / (xmax - xmin) * (right - left), bottom - (y - ymin) / (ymax - ymin) * (bottom - top))
        for x, y in points
    ]
    if mode == "line":
        draw.line(pixels, fill=violet, width=3)
    for x, y in pixels:
        draw.ellipse((x - 3, y - 3, x + 3, y + 3), fill=violet)
    img.save(path)


def publish(view_id: str, title: str, kind: str, data: dict[str, Any]) -> dict[str, Any]:
    key = _view_key(view_id)
    title = title.strip()[:80] or "学习示意图"
    identifier = uuid.uuid4().hex
    result = {"id": identifier, "kind": kind, "title": title}
    if kind == "diagram":
        nodes, edges = data.get("nodes"), data.get("edges")
        if not isinstance(nodes, list) or not 1 <= len(nodes) <= 20 or not all(isinstance(n, str) and n.strip() for n in nodes):
            raise ValueError("nodes 需要 1 至 20 个非空的标签")
        if not isinstance(edges, list) or len(edges) > 40:
            raise ValueError("edges 需要不多于 40 条连接")
        for edge in edges:
            if not isinstance(edge, list) or len(edge) != 2 or not all(type(i) is int and 0 <= i < len(nodes) for i in edge):
                raise ValueError("连线须是两个有效的节点索引，从 0 开始")
        result.update(nodes=[n.strip()[:80] for n in nodes], edges=edges)
    elif kind == "plot":
        folder = storage.DATA_DIR / "visuals"
        folder.mkdir(parents=True, exist_ok=True)
        _plot(folder / f"{identifier}.png", title, data)
    else:
        raise ValueError("kind 须为 diagram 或 plot")
    storage.set_setting(key, json.dumps(result, ensure_ascii=False))
    return {"id": identifier, "title": title, "displayed": "右侧学习工作台"}


def latest(view_id: str, after_id: str) -> dict[str, Any]:
    visual = json.loads(storage.get_setting(_view_key(view_id), "null"))
    if not visual or visual["id"] == after_id:
        return {"visual": None}
    if visual["kind"] == "plot":
        path = storage.DATA_DIR / "visuals" / f'{visual["id"]}.png'
        visual["data_url"] = "data:image/png;base64," + base64.b64encode(path.read_bytes()).decode("ascii")
    return {"visual": visual}
