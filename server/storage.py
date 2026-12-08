from __future__ import annotations

import base64
import datetime as dt
import hashlib
import json
import os
import re
import sqlite3
import uuid
import zipfile
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path, PurePosixPath
from typing import Any

DATA_DIR = Path(os.environ.get("AB_STUDY_DATA_DIR") or (Path.home() / ".ab-study-journey" / "data"))
DB_PATH = DATA_DIR / "study.db"
NOTES_DIR = DATA_DIR / "notes"
MISTAKES_DIR = DATA_DIR / "mistakes"
MISTAKE_IMAGES_DIR = MISTAKES_DIR / "images"
PAGE_CACHE_DIR = DATA_DIR / "page_cache"
BACKUPS_DIR = DATA_DIR / "backups"

SUPPORTED_EXTS = {".pdf", ".pptx", ".ppt", ".md", ".docx", ".doc"}
EBBINGHAUS_INTERVALS = [1, 2, 4, 7, 15, 30]
VALID_TEACHING_MODES = ("intuition", "story", "exam", "socratic")


def ensure_dirs() -> None:
    for d in (DATA_DIR, NOTES_DIR, MISTAKES_DIR, MISTAKE_IMAGES_DIR, PAGE_CACHE_DIR, BACKUPS_DIR):
        d.mkdir(parents=True, exist_ok=True)


@contextmanager
def _connect() -> Iterator[sqlite3.Connection]:
    ensure_dirs()
    conn = sqlite3.connect(str(DB_PATH), timeout=15)
    conn.row_factory = sqlite3.Row
    try:
        with conn:
            yield conn
    finally:
        conn.close()


def init_db() -> None:
    with _connect() as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS file_progress (
                rel_path TEXT PRIMARY KEY,
                course TEXT NOT NULL,
                status TEXT NOT NULL DEFAULT 'todo',
                last_page INTEGER NOT NULL DEFAULT 1,
                total_pages INTEGER NOT NULL DEFAULT 0,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS mistakes (
                id TEXT PRIMARY KEY,
                course TEXT NOT NULL,
                title TEXT NOT NULL,
                question_md TEXT NOT NULL,
                answer_md TEXT NOT NULL DEFAULT '',
                reason_tag TEXT NOT NULL DEFAULT '概念不清',
                source_file TEXT NOT NULL DEFAULT '',
                source_page INTEGER NOT NULL DEFAULT 0,
                image_rel TEXT NOT NULL DEFAULT '',
                stage INTEGER NOT NULL DEFAULT 0,
                next_review_date TEXT NOT NULL,
                review_count INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS notes (
                id TEXT PRIMARY KEY,
                course TEXT NOT NULL,
                title TEXT NOT NULL,
                source_file TEXT NOT NULL DEFAULT '',
                source_page INTEGER NOT NULL DEFAULT 0,
                content_md TEXT NOT NULL,
                file_rel TEXT NOT NULL,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS exams (
                id TEXT PRIMARY KEY,
                course TEXT NOT NULL,
                title TEXT NOT NULL,
                exam_date TEXT NOT NULL,
                note TEXT NOT NULL DEFAULT ''
            );

            CREATE TABLE IF NOT EXISTS pomodoro_logs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                course TEXT NOT NULL DEFAULT '',
                minutes INTEGER NOT NULL,
                completed_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS module_progress (
                rel_path TEXT NOT NULL,
                module_idx INTEGER NOT NULL,
                done INTEGER NOT NULL DEFAULT 0,
                updated_at TEXT NOT NULL,
                PRIMARY KEY (rel_path, module_idx)
            );

            CREATE TABLE IF NOT EXISTS ai_modules (
                rel_path TEXT PRIMARY KEY,
                modules_json TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS app_settings (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );
            """
        )


def get_setting(key: str, default: str = "") -> str:
    init_db()
    with _connect() as conn:
        row = conn.execute("SELECT value FROM app_settings WHERE key = ?", (key,)).fetchone()
    return str(row["value"]) if row else default


def set_setting(key: str, value: str) -> None:
    init_db()
    now = _now_iso()
    with _connect() as conn:
        conn.execute(
            """
            INSERT INTO app_settings (key, value, updated_at)
            VALUES (?, ?, ?)
            ON CONFLICT(key) DO UPDATE SET
                value = excluded.value,
                updated_at = excluded.updated_at
            """,
            (key, value, now),
        )


def get_courseware_root() -> Path | None:
    saved = get_setting("courseware_root", "").strip()
    if saved:
        p = Path(saved).expanduser()
        if p.exists() and p.is_dir():
            return p.resolve()
    env_dir = os.environ.get("AB_STUDY_COURSEWARE_DIR", "").strip()
    if env_dir:
        p = Path(env_dir).expanduser()
        if p.exists() and p.is_dir():
            return p.resolve()
    return None


def get_recent_roots() -> list[str]:
    raw = get_setting("recent_roots", "[]")
    try:
        items = json.loads(raw)
        if not isinstance(items, list):
            return []
        result: list[str] = []
        for item in items:
            s = str(item).strip()
            if s and s not in result and Path(s).exists():
                result.append(s)
        return result[:8]
    except Exception:
        return []


def set_courseware_root(folder_path: str) -> dict[str, Any]:
    raw = folder_path.strip().strip('"').strip("'")
    if not raw:
        raise ValueError("文件夹路径不能为空")
    target = Path(raw).expanduser().resolve()
    if not target.exists() or not target.is_dir():
        raise FileNotFoundError(f"文件夹不存在或无法访问: {target}")
    root_str = str(target)
    set_setting("courseware_root", root_str)
    recent = [root_str] + [r for r in get_recent_roots() if os.path.normcase(r) != os.path.normcase(root_str)]
    set_setting("recent_roots", json.dumps(recent[:8], ensure_ascii=False))
    return {
        "courseware_root": root_str,
        "recent_roots": recent[:8],
        "catalog": scan_course_catalog(),
    }


def get_teaching_mode() -> str:
    mode = get_setting("teaching_mode", "intuition").strip().lower()
    return mode if mode in VALID_TEACHING_MODES else "intuition"


def set_teaching_mode(mode: str) -> str:
    m = mode.strip().lower()
    if m not in VALID_TEACHING_MODES:
        raise ValueError(f"不支持的讲解模式: {mode}，可选: {', '.join(VALID_TEACHING_MODES)}")
    set_setting("teaching_mode", m)
    return m


def set_active_ui_context(
    rel_path: str = "",
    page: int = 1,
    total_pages: int = 0,
    view_mode: str = "reader",
    active_module_idx: int = 0,
    tab: str = "slides",
) -> dict[str, Any]:
    """Persist the user's live focus in the UI so any external AI client (DSH/Codex/Claude) knows what slide/module they are looking at."""
    root = get_courseware_root()
    payload = {
        "courseware_root": str(root) if root else "",
        "rel_path": rel_path.replace("\\", "/").strip(),
        "page": max(1, int(page or 1)),
        "total_pages": max(0, int(total_pages or 0)),
        "view_mode": view_mode if view_mode in ("reader", "modular") else "reader",
        "active_module_idx": max(0, int(active_module_idx or 0)),
        "tab": tab or "slides",
        "teaching_mode": get_teaching_mode(),
        "updated_at": _now_iso(),
    }
    set_setting("active_ui_context", json.dumps(payload, ensure_ascii=False))
    return payload


def get_active_ui_context() -> dict[str, Any]:
    """Return the user's live active file/page/module/teaching_mode from the workbench."""
    root = get_courseware_root()
    raw = get_setting("active_ui_context", "")
    ctx: dict[str, Any] = {}
    if raw:
        try:
            parsed = json.loads(raw)
            if isinstance(parsed, dict):
                ctx = parsed
        except Exception:
            ctx = {}
    rel_path = str(ctx.get("rel_path") or "").replace("\\", "/")
    page = max(1, int(ctx.get("page") or 1))
    total_pages = max(0, int(ctx.get("total_pages") or 0))
    view_mode = str(ctx.get("view_mode") or "reader")
    modules = get_saved_ai_modules(rel_path) if rel_path else []
    done_indices = get_module_done_indices(rel_path) if rel_path else []
    active_mod = None
    if modules:
        req_idx = int(ctx.get("active_module_idx") or 0)
        if req_idx > 0:
            active_mod = next((m for m in modules if m["index"] == req_idx), None)
        if active_mod is None:
            active_mod = next((m for m in modules if m["start_page"] <= page <= m["end_page"]), modules[0])
    return {
        "courseware_root": str(root) if root else str(ctx.get("courseware_root") or ""),
        "rel_path": rel_path,
        "page": page,
        "total_pages": total_pages,
        "view_mode": view_mode,
        "tab": str(ctx.get("tab") or "slides"),
        "teaching_mode": get_teaching_mode(),
        "has_modules": len(modules) > 0,
        "active_module": active_mod,
        "modules": modules,
        "done_module_indices": done_indices,
        "updated_at": str(ctx.get("updated_at") or ""),
    }


def emit_ui_sync_event(
    action: str,
    file_path: str = "",
    page: int = 0,
    tab: str = "",
    view_mode: str = "",
    message: str = "",
) -> dict[str, Any]:
    """Record a monotonic sync event in SQLite so browser/MCP-App workbenches auto-sync with DSH/Codex/Claude tool calls."""
    init_db()
    now = _now_iso()
    with _connect() as conn:
        row = conn.execute("SELECT value FROM app_settings WHERE key = 'ui_sync_seq'").fetchone()
        next_seq = (int(row["value"]) if row else 0) + 1
        event = {
            "seq": next_seq,
            "action": action,
            "file_path": file_path.replace("\\", "/"),
            "page": int(page or 0),
            "tab": tab,
            "view_mode": view_mode,
            "message": message,
            "ts": now,
        }
        conn.execute(
            """
            INSERT INTO app_settings (key, value, updated_at)
            VALUES ('ui_sync_seq', ?, ?)
            ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
            """,
            (str(next_seq), now),
        )
        conn.execute(
            """
            INSERT INTO app_settings (key, value, updated_at)
            VALUES ('ui_sync_event', ?, ?)
            ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
            """,
            (json.dumps(event, ensure_ascii=False), now),
        )
    return event


def get_ui_sync_event() -> dict[str, Any]:
    raw = get_setting("ui_sync_event", "")
    if not raw:
        return {"seq": 0}
    try:
        parsed = json.loads(raw)
        return parsed if isinstance(parsed, dict) else {"seq": 0}
    except Exception:
        return {"seq": 0}


def _root_scope_prefix(root: Path | None = None) -> str:
    r = root or get_courseware_root()
    if r is None:
        return "default"
    norm = os.path.normcase(str(r.resolve())).replace("\\", "/")
    return hashlib.sha1(norm.encode("utf-8")).hexdigest()[:10]


def _scoped_rel_key(rel_path: str, root: Path | None = None) -> str:
    rel_norm = rel_path.replace("\\", "/")
    return f"{_root_scope_prefix(root)}::{rel_norm}"


def _batch_draft_key(root: str) -> str:
    if not Path(root).is_absolute():
        raise ValueError("课件库路径必须是绝对路径")
    return f"batch_draft:{_root_scope_prefix(Path(root))}"


def get_batch_draft(root: str) -> dict[str, Any]:
    return json.loads(get_setting(_batch_draft_key(root), '{"revision":0,"draft":null}'))


def save_batch_draft(root: str, revision: int, draft: dict[str, Any] | None) -> dict[str, Any]:
    key = _batch_draft_key(root)
    if draft is not None:
        mode = draft["mode"]
        if mode not in VALID_TEACHING_MODES:
            raise ValueError("未知的讲解模式")
        paths = list(dict.fromkeys(draft["paths"]))
        for value in paths:
            path = PurePosixPath(value)
            if path.is_absolute() or not path.name or ".." in path.parts or "\\" in value:
                raise ValueError("课件清单必须使用课件库下的相对路径")
        draft = {"paths": paths, "request": draft["request"], "mode": mode}

    init_db()
    with _connect() as conn:
        conn.execute("BEGIN IMMEDIATE")
        row = conn.execute("SELECT value FROM app_settings WHERE key = ?", (key,)).fetchone()
        current = json.loads(row["value"]) if row else {"revision": 0, "draft": None}
        if current["revision"] != revision:
            return {"saved": False, **current}
        updated = {"revision": revision + 1, "draft": draft}
        conn.execute(
            """INSERT INTO app_settings(key, value, updated_at) VALUES (?, ?, ?)
               ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at""",
            (key, json.dumps(updated, ensure_ascii=False), _now_iso()),
        )
        return {"saved": True, **updated}


def _now_iso() -> str:
    return dt.datetime.now().strftime("%Y-%m-%d %H:%M:%S")


def _today_str() -> str:
    return dt.date.today().isoformat()


def _safe_filename(name: str, max_len: int = 64) -> str:
    cleaned = re.sub(r'[<>:"/\\|?*\r\n\t]+', "_", name.strip())
    cleaned = re.sub(r"_+", "_", cleaned).strip("._ ")
    return (cleaned or "untitled")[:max_len]


def resolve_courseware_path(path_or_rel: str) -> Path:
    """Resolve a courseware relative path or absolute path safely inside active courseware root."""
    root = get_courseware_root()
    if root is None:
        raise FileNotFoundError("尚未设置课件文件夹，请先在左侧点击「选择文件夹」或调用 set_courseware_directory。")
    p = Path(path_or_rel)
    if not p.is_absolute():
        p = (root / p).resolve()
    else:
        p = p.resolve()
    root_resolved = root.resolve()
    try:
        p.relative_to(root_resolved)
    except ValueError as exc:
        raise ValueError(f"路径不在当前课件目录 {root} 内: {path_or_rel}") from exc
    if not p.exists():
        raise FileNotFoundError(f"课件文件不存在（可能已移动或重命名）: {p}")
    return p


def _file_entry(f: Path, root: Path, base_dir: Path, prog_rows: dict[str, dict[str, Any]], scope_prefix: str) -> dict[str, Any]:
    rel = str(f.relative_to(root)).replace("\\", "/")
    sub_rel = str(f.parent.relative_to(base_dir)).replace("\\", "/")
    group = "" if sub_rel == "." else sub_rel
    prog = prog_rows.get(f"{scope_prefix}::{rel}") or prog_rows.get(rel) or {}
    return {
        "rel_path": rel,
        "abs_path": str(f),
        "name": f.name,
        "stem": f.stem,
        "ext": f.suffix.lower().lstrip("."),
        "group": group,
        "size_mb": round(f.stat().st_size / (1024 * 1024), 2),
        "status": prog.get("status", "todo"),
        "last_page": prog.get("last_page", 1),
        "total_pages": prog.get("total_pages", 0),
    }


def scan_course_catalog() -> dict[str, Any]:
    init_db()
    root = get_courseware_root()
    if root is None or not root.exists():
        return {"root": str(root) if root else "", "courses": [], "total_files": 0}

    scope_prefix = _root_scope_prefix(root)
    with _connect() as conn:
        prog_rows = {
            r["rel_path"]: dict(r)
            for r in conn.execute("SELECT * FROM file_progress").fetchall()
        }

    courses: list[dict[str, Any]] = []
    total_files = 0

    # Support flat root-level slides directly inside the chosen folder
    root_level_files: list[dict[str, Any]] = []
    for item in sorted(root.iterdir(), key=lambda x: x.name.lower()):
        if item.is_file() and not item.name.startswith(("~$", ".", "_")) and item.suffix.lower() in SUPPORTED_EXTS:
            root_level_files.append(_file_entry(item, root, root, prog_rows, scope_prefix))
            total_files += 1
    if root_level_files:
        mastered = sum(1 for item in root_level_files if item["status"] == "mastered")
        learning = sum(1 for item in root_level_files if item["status"] == "learning")
        courses.append(
            {
                "name": "__root__",
                "display_name": root.name or "根目录课件",
                "file_count": len(root_level_files),
                "mastered_count": mastered,
                "learning_count": learning,
                "files": root_level_files,
            }
        )

    for course_dir in sorted(root.iterdir(), key=lambda x: x.name):
        if not course_dir.is_dir() or course_dir.name.startswith((".", "_")):
            continue
        files: list[dict[str, Any]] = []
        for f in sorted(course_dir.rglob("*"), key=lambda x: str(x).lower()):
            if not f.is_file() or f.name.startswith(("~$", ".")):
                continue
            if f.suffix.lower() not in SUPPORTED_EXTS:
                continue
            files.append(_file_entry(f, root, course_dir, prog_rows, scope_prefix))
            total_files += 1
        if not files:
            continue
        mastered = sum(1 for item in files if item["status"] == "mastered")
        learning = sum(1 for item in files if item["status"] == "learning")
        courses.append(
            {
                "name": course_dir.name,
                "display_name": re.sub(r"^\d+_", "", course_dir.name),
                "file_count": len(files),
                "mastered_count": mastered,
                "learning_count": learning,
                "files": files,
            }
        )

    return {
        "root": str(root),
        "courses": courses,
        "total_files": total_files,
    }


def update_file_progress(
    rel_path: str,
    status: str | None = None,
    last_page: int | None = None,
    total_pages: int | None = None,
) -> dict[str, Any]:
    init_db()
    rel_norm = rel_path.replace("\\", "/")
    scoped = _scoped_rel_key(rel_norm)
    course = rel_norm.split("/")[0] if "/" in rel_norm else (get_courseware_root().name if get_courseware_root() else "未分类")
    now = _now_iso()
    with _connect() as conn:
        cur = conn.execute(
            "SELECT * FROM file_progress WHERE rel_path IN (?, ?) ORDER BY CASE WHEN rel_path = ? THEN 0 ELSE 1 END LIMIT 1",
            (scoped, rel_norm, scoped),
        ).fetchone()
        new_status = status if status in ("todo", "learning", "mastered") else (cur["status"] if cur else "learning")
        new_last = int(last_page) if last_page and last_page > 0 else (cur["last_page"] if cur else 1)
        new_total = int(total_pages) if total_pages and total_pages > 0 else (cur["total_pages"] if cur else 0)
        conn.execute(
            """
            INSERT INTO file_progress (rel_path, course, status, last_page, total_pages, updated_at)
            VALUES (?, ?, ?, ?, ?, ?)
            ON CONFLICT(rel_path) DO UPDATE SET
                status = excluded.status,
                last_page = excluded.last_page,
                total_pages = CASE WHEN excluded.total_pages > 0 THEN excluded.total_pages ELSE file_progress.total_pages END,
                updated_at = excluded.updated_at
            """,
            (scoped, course, new_status, new_last, new_total, now),
        )
        row = conn.execute(
            "SELECT * FROM file_progress WHERE rel_path = ?", (scoped,)
        ).fetchone()
    out = dict(row)
    out["rel_path"] = rel_norm
    return out


def _write_mistake_md(card: dict[str, Any]) -> None:
    course_dir = MISTAKES_DIR / _safe_filename(card["course"])
    course_dir.mkdir(parents=True, exist_ok=True)
    md_path = course_dir / f"{card['id']}_{_safe_filename(card['title'], 32)}.md"
    # Remove any old md for same id if title changed
    for old in course_dir.glob(f"{card['id']}_*.md"):
        if old != md_path:
            old.unlink(missing_ok=True)
    img_block = f"\n![错题截图](../../{card['image_rel']})\n" if card.get("image_rel") else ""
    src_line = f"{card['source_file']} (第 {card['source_page']} 页)" if card.get("source_file") else "手动录入"
    content = (
        f"---\n"
        f"id: {card['id']}\n"
        f"course: {card['course']}\n"
        f"reason_tag: {card['reason_tag']}\n"
        f"source: {src_line}\n"
        f"stage: {card['stage']}\n"
        f"next_review_date: {card['next_review_date']}\n"
        f"updated_at: {card['updated_at']}\n"
        f"---\n\n"
        f"# {card['title']}\n\n"
        f"## 题目 / 易错点\n\n{card['question_md']}\n{img_block}\n"
        f"## 解析与正确思路\n\n{card['answer_md'] or '（待补充解析）'}\n"
    )
    md_path.write_text(content, encoding="utf-8")


def save_mistake_card(
    course: str,
    title: str,
    question_md: str,
    answer_md: str = "",
    reason_tag: str = "概念不清",
    source_file: str = "",
    source_page: int = 0,
    image_data_url: str | None = None,
    card_id: str | None = None,
) -> dict[str, Any]:
    init_db()
    cid = card_id or uuid.uuid4().hex[:10]
    now = _now_iso()
    image_rel = ""

    with _connect() as conn:
        existing = conn.execute("SELECT * FROM mistakes WHERE id = ?", (cid,)).fetchone()
        if existing:
            image_rel = existing["image_rel"]

    if image_data_url:
        m = re.match(r"^data:image/(png|jpeg|jpg|webp);base64,(.+)$", image_data_url, re.S)
        if m:
            ext = "jpg" if m.group(1) in ("jpeg", "jpg") else m.group(1)
            raw = base64.b64decode(m.group(2))
            img_name = f"{cid}.{ext}"
            (MISTAKE_IMAGES_DIR / img_name).write_bytes(raw)
            image_rel = f"mistakes/images/{img_name}"

    next_rev = (dt.date.today() + dt.timedelta(days=EBBINGHAUS_INTERVALS[0])).isoformat()
    with _connect() as conn:
        if existing:
            conn.execute(
                """
                UPDATE mistakes SET course=?, title=?, question_md=?, answer_md=?,
                    reason_tag=?, source_file=?, source_page=?, image_rel=?, updated_at=?
                WHERE id=?
                """,
                (course, title, question_md, answer_md, reason_tag, source_file, int(source_page or 0), image_rel, now, cid),
            )
        else:
            conn.execute(
                """
                INSERT INTO mistakes (id, course, title, question_md, answer_md, reason_tag,
                    source_file, source_page, image_rel, stage, next_review_date, review_count, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 0, ?, ?)
                """,
                (cid, course, title, question_md, answer_md, reason_tag, source_file, int(source_page or 0), image_rel, next_rev, now, now),
            )
        row = dict(conn.execute("SELECT * FROM mistakes WHERE id = ?", (cid,)).fetchone())

    _write_mistake_md(row)
    return _attach_image_data_url(row)


def _attach_image_data_url(row: dict[str, Any]) -> dict[str, Any]:
    out = dict(row)
    img_rel = out.get("image_rel") or ""
    if img_rel:
        p = DATA_DIR / img_rel
        if p.exists():
            ext = p.suffix.lstrip(".").lower()
            mime = "jpeg" if ext in ("jpg", "jpeg") else ext
            b64 = base64.b64encode(p.read_bytes()).decode("ascii")
            out["image_data_url"] = f"data:image/{mime};base64,{b64}"
        else:
            out["image_data_url"] = ""
    else:
        out["image_data_url"] = ""
    return out


def list_mistakes(course: str | None = None, due_only: bool = False) -> list[dict[str, Any]]:
    init_db()
    sql = "SELECT * FROM mistakes WHERE 1=1"
    params: list[Any] = []
    if course and course != "全部":
        sql += " AND course = ?"
        params.append(course)
    if due_only:
        sql += " AND next_review_date <= ?"
        params.append(_today_str())
    sql += " ORDER BY next_review_date ASC, updated_at DESC"
    with _connect() as conn:
        rows = [dict(r) for r in conn.execute(sql, params).fetchall()]
    return [_attach_image_data_url(r) for r in rows]


def review_mistake(card_id: str, rating: str) -> dict[str, Any]:
    """rating in ('forgot', 'fuzzy', 'mastered')"""
    init_db()
    now = _now_iso()
    with _connect() as conn:
        cur = conn.execute("SELECT * FROM mistakes WHERE id = ?", (card_id,)).fetchone()
        if not cur:
            raise KeyError(f"错题卡不存在: {card_id}")
        stage = int(cur["stage"])
        if rating == "forgot":
            new_stage = 0
            delta_days = EBBINGHAUS_INTERVALS[0]
        elif rating == "fuzzy":
            new_stage = stage
            delta_days = max(1, EBBINGHAUS_INTERVALS[min(stage, len(EBBINGHAUS_INTERVALS) - 1)] // 2)
        else:  # mastered
            new_stage = min(stage + 1, len(EBBINGHAUS_INTERVALS) - 1)
            delta_days = EBBINGHAUS_INTERVALS[new_stage]

        next_date = (dt.date.today() + dt.timedelta(days=delta_days)).isoformat()
        conn.execute(
            """
            UPDATE mistakes
            SET stage = ?, next_review_date = ?, review_count = review_count + 1, updated_at = ?
            WHERE id = ?
            """,
            (new_stage, next_date, now, card_id),
        )
        row = dict(conn.execute("SELECT * FROM mistakes WHERE id = ?", (card_id,)).fetchone())
    _write_mistake_md(row)
    return _attach_image_data_url(row)


def delete_mistake(card_id: str) -> bool:
    init_db()
    with _connect() as conn:
        cur = conn.execute("SELECT * FROM mistakes WHERE id = ?", (card_id,)).fetchone()
        if not cur:
            return False
        if cur["image_rel"]:
            (DATA_DIR / cur["image_rel"]).unlink(missing_ok=True)
        course_dir = MISTAKES_DIR / _safe_filename(cur["course"])
        for old in course_dir.glob(f"{card_id}_*.md"):
            old.unlink(missing_ok=True)
        conn.execute("DELETE FROM mistakes WHERE id = ?", (card_id,))
    return True


def save_note(
    course: str,
    title: str,
    content_md: str,
    source_file: str = "",
    source_page: int = 0,
    note_id: str | None = None,
) -> dict[str, Any]:
    init_db()
    nid = note_id or uuid.uuid4().hex[:10]
    now = _now_iso()
    course_dir = NOTES_DIR / _safe_filename(course)
    course_dir.mkdir(parents=True, exist_ok=True)
    md_name = f"{nid}_{_safe_filename(title, 40)}.md"
    file_rel = f"notes/{_safe_filename(course)}/{md_name}"

    with _connect() as conn:
        existing = conn.execute("SELECT * FROM notes WHERE id = ?", (nid,)).fetchone()
        if existing and existing["file_rel"] != file_rel:
            (DATA_DIR / existing["file_rel"]).unlink(missing_ok=True)
        if existing:
            conn.execute(
                """
                UPDATE notes SET course=?, title=?, source_file=?, source_page=?,
                    content_md=?, file_rel=?, updated_at=? WHERE id=?
                """,
                (course, title, source_file, int(source_page or 0), content_md, file_rel, now, nid),
            )
        else:
            conn.execute(
                """
                INSERT INTO notes (id, course, title, source_file, source_page, content_md, file_rel, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (nid, course, title, source_file, int(source_page or 0), content_md, file_rel, now, now),
            )
        row = dict(conn.execute("SELECT * FROM notes WHERE id = ?", (nid,)).fetchone())

    header = (
        f"---\n"
        f"id: {nid}\ncourse: {course}\nsource_file: {source_file}\nsource_page: {source_page}\nupdated_at: {now}\n"
        f"---\n\n# {title}\n\n"
    )
    (DATA_DIR / file_rel).write_text(header + content_md, encoding="utf-8")
    return row


def list_notes(course: str | None = None) -> list[dict[str, Any]]:
    init_db()
    sql = "SELECT * FROM notes WHERE 1=1"
    params: list[Any] = []
    if course and course != "全部":
        sql += " AND course = ?"
        params.append(course)
    sql += " ORDER BY updated_at DESC"
    with _connect() as conn:
        return [dict(r) for r in conn.execute(sql, params).fetchall()]


def delete_note(note_id: str) -> bool:
    init_db()
    with _connect() as conn:
        cur = conn.execute("SELECT * FROM notes WHERE id = ?", (note_id,)).fetchone()
        if not cur:
            return False
        (DATA_DIR / cur["file_rel"]).unlink(missing_ok=True)
        conn.execute("DELETE FROM notes WHERE id = ?", (note_id,))
    return True


def list_exams() -> list[dict[str, Any]]:
    init_db()
    today = dt.date.today()
    with _connect() as conn:
        rows = [dict(r) for r in conn.execute("SELECT * FROM exams ORDER BY exam_date ASC").fetchall()]
    for r in rows:
        try:
            d = dt.date.fromisoformat(r["exam_date"])
            r["days_left"] = (d - today).days
        except ValueError:
            r["days_left"] = 0
    return rows


def upsert_exam(course: str, title: str, exam_date: str, note: str = "", exam_id: str | None = None) -> dict[str, Any]:
    init_db()
    eid = exam_id or uuid.uuid4().hex[:8]
    with _connect() as conn:
        conn.execute(
            """
            INSERT INTO exams (id, course, title, exam_date, note)
            VALUES (?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET course=excluded.course, title=excluded.title,
                exam_date=excluded.exam_date, note=excluded.note
            """,
            (eid, course, title, exam_date, note),
        )
        row = dict(conn.execute("SELECT * FROM exams WHERE id = ?", (eid,)).fetchone())
    try:
        row["days_left"] = (dt.date.fromisoformat(row["exam_date"]) - dt.date.today()).days
    except ValueError:
        row["days_left"] = 0
    return row


def delete_exam(exam_id: str) -> bool:
    init_db()
    with _connect() as conn:
        cur = conn.execute("DELETE FROM exams WHERE id = ?", (exam_id,))
    return cur.rowcount > 0


def log_pomodoro(course: str, minutes: int) -> dict[str, Any]:
    init_db()
    now = _now_iso()
    with _connect() as conn:
        conn.execute(
            "INSERT INTO pomodoro_logs (course, minutes, completed_at) VALUES (?, ?, ?)",
            (course, int(minutes), now),
        )
    return get_pomodoro_stats()


def get_pomodoro_stats() -> dict[str, Any]:
    init_db()
    today_prefix = _today_str()
    week_ago = (dt.date.today() - dt.timedelta(days=6)).isoformat()
    with _connect() as conn:
        today_mins = conn.execute(
            "SELECT COALESCE(SUM(minutes), 0) FROM pomodoro_logs WHERE completed_at LIKE ?",
            (f"{today_prefix}%",),
        ).fetchone()[0]
        week_mins = conn.execute(
            "SELECT COALESCE(SUM(minutes), 0) FROM pomodoro_logs WHERE substr(completed_at, 1, 10) >= ?",
            (week_ago,),
        ).fetchone()[0]
        total_sessions = conn.execute("SELECT COUNT(*) FROM pomodoro_logs").fetchone()[0]
    return {
        "today_minutes": int(today_mins),
        "week_minutes": int(week_mins),
        "total_sessions": int(total_sessions),
    }


def export_backup_zip() -> dict[str, Any]:
    init_db()
    ts = dt.datetime.now().strftime("%Y%m%d_%H%M%S")
    zip_path = BACKUPS_DIR / f"ab_study_backup_{ts}.zip"
    count = 0
    with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        if DB_PATH.exists():
            zf.write(DB_PATH, "study.db")
            count += 1
        for folder in (NOTES_DIR, MISTAKES_DIR):
            if folder.exists():
                for f in folder.rglob("*"):
                    if f.is_file():
                        zf.write(f, str(f.relative_to(DATA_DIR)))
                        count += 1
    return {
        "zip_path": str(zip_path),
        "file_count": count,
        "size_mb": round(zip_path.stat().st_size / (1024 * 1024), 2),
    }


def get_module_done_indices(rel_path: str) -> list[int]:
    init_db()
    rel_norm = rel_path.replace("\\", "/")
    scoped = _scoped_rel_key(rel_norm)
    with _connect() as conn:
        rows = conn.execute(
            "SELECT DISTINCT module_idx FROM module_progress WHERE rel_path IN (?, ?) AND done = 1 ORDER BY module_idx",
            (scoped, rel_norm),
        ).fetchall()
    return [int(r["module_idx"]) for r in rows]


def set_module_done(rel_path: str, module_idx: int, done: bool) -> list[int]:
    init_db()
    rel_norm = rel_path.replace("\\", "/")
    scoped = _scoped_rel_key(rel_norm)
    now = _now_iso()
    with _connect() as conn:
        conn.execute(
            """
            INSERT INTO module_progress (rel_path, module_idx, done, updated_at)
            VALUES (?, ?, ?, ?)
            ON CONFLICT(rel_path, module_idx) DO UPDATE SET
                done = excluded.done,
                updated_at = excluded.updated_at
            """,
            (scoped, int(module_idx), 1 if done else 0, now),
        )
        if not done:
            conn.execute(
                "UPDATE module_progress SET done = 0, updated_at = ? WHERE rel_path = ? AND module_idx = ?",
                (now, rel_norm, int(module_idx)),
            )
    return get_module_done_indices(rel_norm)


def get_saved_ai_modules(rel_path: str) -> list[dict[str, Any]]:
    init_db()
    rel_norm = rel_path.replace("\\", "/")
    scoped = _scoped_rel_key(rel_norm)
    with _connect() as conn:
        row = conn.execute(
            "SELECT modules_json FROM ai_modules WHERE rel_path IN (?, ?) ORDER BY CASE WHEN rel_path = ? THEN 0 ELSE 1 END LIMIT 1",
            (scoped, rel_norm, scoped),
        ).fetchone()
    if not row:
        return []
    try:
        parsed = json.loads(row["modules_json"])
        return parsed if isinstance(parsed, list) else []
    except Exception:
        return []


def save_ai_modules(rel_path: str, modules: list[dict[str, Any]]) -> list[dict[str, Any]]:
    init_db()
    rel_norm = rel_path.replace("\\", "/")
    scoped = _scoped_rel_key(rel_norm)
    now = _now_iso()
    normalized: list[dict[str, Any]] = []
    for i, raw in enumerate(modules, start=1):
        sp = max(1, int(raw.get("start_page", 1)))
        ep = max(sp, int(raw.get("end_page", sp)))
        kps = raw.get("key_points") or []
        if isinstance(kps, str):
            kps = [x.strip() for x in re.split(r"[,，、;；\n]+", kps) if x.strip()]
        normalized.append(
            {
                "index": i,
                "title": str(raw.get("title") or f"模块 {i}").strip(),
                "start_page": sp,
                "end_page": ep,
                "page_count": ep - sp + 1,
                "goal": str(raw.get("goal") or "").strip(),
                "summary": str(raw.get("summary") or raw.get("goal") or "").strip(),
                "key_points": [str(x).strip() for x in kps[:6] if str(x).strip()],
                "key_pages": list(range(sp, min(ep + 1, sp + 3))),
            }
        )
    with _connect() as conn:
        conn.execute(
            """
            INSERT INTO ai_modules (rel_path, modules_json, updated_at)
            VALUES (?, ?, ?)
            ON CONFLICT(rel_path) DO UPDATE SET
                modules_json = excluded.modules_json,
                updated_at = excluded.updated_at
            """,
            (scoped, json.dumps(normalized, ensure_ascii=False), now),
        )
    return normalized
