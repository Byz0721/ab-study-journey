from __future__ import annotations

import base64
import json
import os
import platform
import subprocess
import sys
from pathlib import Path
from typing import Any

# Ensure sibling imports work regardless of CWD
SERVER_DIR = Path(__file__).resolve().parent
if str(SERVER_DIR) not in sys.path:
    sys.path.insert(0, str(SERVER_DIR))

from mcp.server.mcpserver import MCPServer  # type: ignore
from mcp.types import Icon

import renderer
import storage
import study_visual

APP_URI = "ui://ab-study/app-v2.2.html"
DEFAULT_HTML_PATH = SERVER_DIR.parent / "web" / "dist" / "index.html"

logo_data = base64.b64encode((SERVER_DIR.parent / "assets/logo.svg").read_bytes()).decode("ascii")
APP_ICONS = [Icon(src=f"data:image/svg+xml;base64,{logo_data}", mimeType="image/svg+xml", sizes=["any"])]
mcp = MCPServer("ab-study-journey", title="阿B的学习之旅", icons=APP_ICONS)

PANE_META = {
    "ui": {"resourceUri": APP_URI},
    "openai/ui": {"entrypoints": [{"type": "thread"}]},
    "com.google.antigravity/ui": {
        "entrypoints": [
            {"type": "aux_pane", "title": "阿B的学习之旅"},
            {"type": "global", "title": "阿B的学习之旅"},
        ]
    },
}

APP_ONLY_META = {"ui": {"visibility": ["app"]}}
APP_RESOURCE_META = {
    "ui": {"prefersBorder": False},
    "openai/ui": {"availableDisplayModes": ["inline", "fullscreen"], "preferredDisplayMode": "fullscreen"},
}


@mcp.resource("ui://ab-study/app.html", mime_type="text/html;profile=mcp-app", meta=APP_RESOURCE_META)
@mcp.resource(APP_URI, name="阿B的学习之旅", mime_type="text/html;profile=mcp-app", meta=APP_RESOURCE_META)
def app_html() -> str:
    html_path = Path(os.environ.get("AB_STUDY_APP_HTML", str(DEFAULT_HTML_PATH)))
    if not html_path.exists():
        return (
            "<!doctype html><html><body style='font-family:system-ui;padding:24px'>"
            "<h2>阿B的学习之旅前端尚未构建</h2>"
            f"<p>找不到构建产物：{html_path}</p>"
            "</body></html>"
        )
    return html_path.read_text(encoding="utf-8")


def _pick_folder_via_tk_subprocess(initial_dir: str = "") -> str | None:
    """Run tkinter folder dialog in an isolated child Python main thread so worker threads (e.g. ThreadingHTTPServer) NEVER crash."""
    init_path = initial_dir if initial_dir and Path(initial_dir).exists() else str(Path.home())
    helper = (
        "import sys, tkinter as tk; from tkinter import filedialog; "
        "r = tk.Tk(); r.withdraw(); "
        "r.attributes('-topmost', True) if hasattr(r, 'attributes') else None; "
        "p = filedialog.askdirectory(title='选择课件根目录 · 阿B的学习之旅', initialdir=sys.argv[1], mustexist=True); "
        "r.destroy(); print(p or '', end='')"
    )
    env = os.environ.copy()
    env["PYTHONUTF8"] = "1"
    env["PYTHONIOENCODING"] = "utf-8"
    creationflags = getattr(subprocess, "CREATE_NO_WINDOW", 0) if platform.system() == "Windows" else 0
    try:
        proc = subprocess.run(
            [sys.executable, "-c", helper, init_path],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            env=env,
            timeout=180,
            creationflags=creationflags,
        )
        if proc.returncode == 0:
            chosen = proc.stdout.strip()
            return str(Path(chosen).resolve()) if chosen else ""
    except Exception:
        pass
    return None


def _pick_folder_native(initial_dir: str = "") -> str:
    """Open an OS-native folder selection dialog in an isolated subprocess (thread-safe across MCP & Web Bridge)."""
    sys_name = platform.system()
    if sys_name == "Windows":
        tk_res = _pick_folder_via_tk_subprocess(initial_dir)
        if tk_res is not None:
            return tk_res
        # PowerShell STA fallback (always runs in an isolated subprocess with proper COM STA apartment)
        ps_init = initial_dir.replace("'", "''") if initial_dir and Path(initial_dir).exists() else ""
        ps_script = (
            "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; "
            "Add-Type -AssemblyName System.Windows.Forms; "
            "$f = New-Object System.Windows.Forms.Form; $f.TopMost = $true; "
            "$d = New-Object System.Windows.Forms.FolderBrowserDialog; "
            "$d.Description = '选择课件根目录 · 阿B的学习之旅'; "
            + (f"$d.SelectedPath = '{ps_init}'; " if ps_init else "")
            + "if ($d.ShowDialog($f) -eq [System.Windows.Forms.DialogResult]::OK) { Write-Output $d.SelectedPath }; "
            "$f.Dispose()"
        )
        creationflags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
        proc = subprocess.run(
            ["powershell", "-NoProfile", "-STA", "-Command", ps_script],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=180,
            creationflags=creationflags,
        )
        chosen = proc.stdout.strip()
        return str(Path(chosen).resolve()) if chosen else ""

    if sys_name == "Darwin":
        proc = subprocess.run(
            ["osascript", "-e", 'POSIX path of (choose folder with prompt "Select courseware folder")'],
            capture_output=True,
            text=True,
            timeout=180,
        )
        return proc.stdout.strip()

    # Linux (zenity / kdialog / isolated tkinter subprocess fallback)
    for cmd in (
        ["zenity", "--file-selection", "--directory", "--title=Select courseware folder"],
        ["kdialog", "--getexistingdirectory", initial_dir or str(Path.home())],
    ):
        try:
            proc = subprocess.run(cmd, capture_output=True, text=True, timeout=180)
            if proc.returncode == 0 and proc.stdout.strip():
                return proc.stdout.strip()
            if proc.returncode == 1:
                return ""
        except FileNotFoundError:
            continue
    tk_res = _pick_folder_via_tk_subprocess(initial_dir)
    return tk_res or ""


def _build_bootstrap_payload(
    active_file: str | None = None,
    active_page: int | None = None,
    active_tab: str | None = None,
) -> dict[str, Any]:
    catalog = storage.scan_course_catalog()
    mistakes = storage.list_mistakes()
    due_mistakes = [m for m in mistakes if m["next_review_date"] <= storage._today_str()]
    notes = storage.list_notes()
    exams = storage.list_exams()
    pomodoro = storage.get_pomodoro_stats()
    root_path = storage.get_courseware_root()
    return {
        "app_title": "阿B的学习之旅",
        "catalog": catalog,
        "courseware_root": str(root_path) if root_path else "",
        "recent_roots": storage.get_recent_roots(),
        "teaching_mode": storage.get_teaching_mode(),
        "mistakes": mistakes,
        "due_count": len(due_mistakes),
        "notes": notes,
        "exams": exams,
        "pomodoro": pomodoro,
        "initial_view": {
            "tab": active_tab or "slides",
            "file": active_file or "",
            "page": active_page or 1,
        },
        "sync_seq": int(storage.get_ui_sync_event().get("seq", 0)),
        "data_dir": str(storage.DATA_DIR),
    }


# ==================== Entrypoint & Agent-Callable Tools ====================


@mcp.tool(
    name="open_study_journey",
    title="阿B的学习之旅",
    icons=APP_ICONS,
    meta=PANE_META,
)
def open_study_journey(
    file_path: str = "",
    page: int = 1,
    tab: str = "slides",
    view_mode: str = "",
) -> dict[str, Any]:
    """Open or update the '阿B的学习之旅' (StudyJourney) side pane / study workspace.

    Args:
        file_path: Optional relative path inside the active courseware folder (or absolute path) to jump directly to.
        page: Optional 1-based slide/page number to display.
        tab: Initial tab ('slides', 'mistakes', 'review', 'overview').
        view_mode: Optional slide stage mode ('reader' or 'modular'). Pass 'modular' right after save_courseware_modules to switch the UI into full modular study mode.
    """
    storage.init_db()
    rel = ""
    if file_path:
        try:
            abs_p = storage.resolve_courseware_path(file_path)
            active_root = storage.get_courseware_root()
            rel = str(abs_p.relative_to(active_root.resolve())).replace("\\", "/") if active_root else file_path.replace("\\", "/")
        except Exception:
            rel = file_path.replace("\\", "/")

    catalog = storage.scan_course_catalog()
    exams = storage.list_exams()
    pomodoro = storage.get_pomodoro_stats()
    due = storage.list_mistakes(due_only=True)
    if rel or view_mode or (tab and tab != "slides"):
        storage.emit_ui_sync_event(
            action="navigate",
            file_path=rel,
            page=int(page or 1),
            tab=tab or "slides",
            view_mode=view_mode or "",
            message="左侧 AI 已同步切换工作台视图",
        )
    else:
        previous = storage.get_active_ui_context()
        if any(item["rel_path"] == previous["rel_path"] for course in catalog["courses"] for item in course["files"]):
            rel, page, view_mode = previous["rel_path"], previous["page"], previous["view_mode"]
    return {
        "app_title": "阿B的学习之旅",
        "courseware_root": catalog["root"],
        "teaching_mode": storage.get_teaching_mode(),
        "course_count": len(catalog["courses"]),
        "total_files": catalog["total_files"],
        "due_review_count": len(due),
        "exams_count": len(exams),
        "today_focus_minutes": pomodoro["today_minutes"],
        "initial_view": {
            "tab": tab or "slides",
            "file": rel,
            "page": int(page or 1),
            "view_mode": view_mode or "",
        },
    }


@mcp.tool(name="get_course_catalog", title="获取当前课件目录的课程与课件清单")
def get_course_catalog() -> dict[str, Any]:
    """List all organized courses and PPT/PDF/MD courseware files in the active courseware folder with study progress."""
    return storage.scan_course_catalog()


@mcp.tool(name="get_active_study_context", title="获取用户右侧工作台当前正在看的课件、页码、模块与讲解模式")
def get_active_study_context() -> dict[str, Any]:
    """Read the user's live focus in the right-hand StudyJourney workbench (current rel_path, page, total_pages, active module, and selected 4-mode teaching style).

    Always call this first when the user sends short commands like '拆模块', '讲当前页', '讲本模块', or '出3题' without repeating the file path (especially in DeepSeek Harness / Codex CLI / Claude Code).
    """
    return storage.get_active_ui_context()


@mcp.tool(name="get_slide_context", title="读取课件指定页的文本与高清渲染图路径")
def get_slide_context(file_path: str, page: int = 1) -> dict[str, Any]:
    """Render a PDF/PPTX page to a cached local image and extract its text so the agent can inspect it via read_file.

    Args:
        file_path: Relative path under the active courseware folder or full path.
        page: 1-based page/slide number.
    """
    res = renderer.render_document_page(file_path, page)
    # Strip base64 for model context; return local image_path so agent can call read_file directly!
    return {
        "file_name": res["file_name"],
        "abs_path": res["abs_path"],
        "page": res["page"],
        "total_pages": res["total_pages"],
        "mode": res["mode"],
        "image_path": res["image_path"],
        "text": res["text"],
    }


@mcp.tool(name="get_document_outline", title="获取整份 PPT/PDF 课件的目录与各页提纲")
def get_document_outline(file_path: str) -> dict[str, Any]:
    """Extract table of contents and page-by-page snippets of a PPT/PDF for full-chapter overview teaching."""
    return renderer.get_document_outline(file_path)


@mcp.tool(name="publish_study_visual", title="在 DSH 学习工作台显示关系图或本地数据图")
def publish_study_visual(view_id: str, title: str, kind: str, data: dict[str, Any]) -> dict[str, Any]:
    """Publish a local teaching visual. Use the exact workbench view_id supplied by the DSH panel.

    diagram data: {"nodes": ["concept", "result"], "edges": [[0, 1]]}.
    plot data: {"points": [[0, 0], [1, 1]], "x_label": "x", "y_label": "y", "style": "line"}.
    Use scatter for unordered observations. Only use values justified by the lesson or labelled as illustrative.
    """
    return study_visual.publish(view_id, title, kind, data)


@mcp.tool(name="get_module_context", title="读取课件某个学习模块（多页范围）的全文与关键页高清图")
def get_module_context(file_path: str, start_page: int, end_page: int) -> dict[str, Any]:
    """Extract text for every page in a study module (start_page..end_page) and return cached local image paths for key slides so the agent can teach the entire module cohesively."""
    return renderer.get_module_context(file_path, start_page=start_page, end_page=end_page)


@mcp.tool(name="save_courseware_modules", title="保存 AI 按知识点循序渐进拆分的课件学习模块")
def save_courseware_modules(file_path: str, modules: list[dict[str, Any]]) -> dict[str, Any]:
    """Persist AI-analyzed progressive study modules for a courseware file.

    Args:
        file_path: Relative path under the active courseware folder or full path.
        modules: Ordered list of progressive modules. Each dict should include:
            - title (str): Clear conceptual module title
            - start_page (int): 1-based inclusive start page
            - end_page (int): 1-based inclusive end page
            - goal (str): What the student will master after this module
            - key_points (list[str]): 2-5 concise core concepts/formulas
    """
    abs_p = storage.resolve_courseware_path(file_path)
    active_root = storage.get_courseware_root()
    try:
        rel = (
            str(abs_p.relative_to(active_root.resolve())).replace("\\", "/")
            if active_root
            else file_path.replace("\\", "/")
        )
    except ValueError:
        rel = file_path.replace("\\", "/")
    saved = storage.save_ai_modules(rel, modules)
    storage.emit_ui_sync_event(
        action="modules_saved",
        file_path=rel,
        page=saved[0]["start_page"] if saved else 1,
        tab="slides",
        view_mode="modular",
        message=f"AI 已拆出 {len(saved)} 个循序渐进模块，已自动切换至模块精讲模式",
    )
    return {
        "rel_path": rel,
        "module_count": len(saved),
        "modules": saved,
    }


@mcp.tool(name="save_study_note", title="将讲课总结或公式笔记写入本地 Markdown 与工作台")
def save_study_note(
    course: str,
    title: str,
    content_md: str,
    source_file: str = "",
    source_page: int = 0,
    note_id: str = "",
) -> dict[str, Any]:
    """Save a Markdown + LaTeX study note into both SQLite and human-readable local .md file."""
    saved = storage.save_note(
        course=course,
        title=title,
        content_md=content_md,
        source_file=source_file,
        source_page=source_page,
        note_id=note_id or None,
    )
    storage.emit_ui_sync_event(action="refresh", message=f"AI 已保存笔记「{title}」")
    return saved


@mcp.tool(name="add_mistake_card", title="将错题写入错题本并排入艾宾浩斯复习")
def add_mistake_card(
    course: str,
    title: str,
    question_md: str,
    answer_md: str = "",
    reason_tag: str = "概念不清",
    source_file: str = "",
    source_page: int = 0,
) -> dict[str, Any]:
    """Create a mistake/formula card in SQLite + Markdown and schedule it in the Ebbinghaus review queue."""
    res = storage.save_mistake_card(
        course=course,
        title=title,
        question_md=question_md,
        answer_md=answer_md,
        reason_tag=reason_tag,
        source_file=source_file,
        source_page=source_page,
    )
    res.pop("image_data_url", None)
    storage.emit_ui_sync_event(action="refresh", message=f"AI 已收录错题「{title}」")
    return res


@mcp.tool(name="update_file_progress", title="更新课件章节掌握度与阅读进度")
def update_file_progress(
    rel_path: str,
    status: str = "learning",
    last_page: int = 1,
) -> dict[str, Any]:
    """Update mastery status ('todo' | 'learning' | 'mastered') and last visited page of a courseware file."""
    return storage.update_file_progress(rel_path=rel_path, status=status, last_page=last_page)


@mcp.tool(name="set_courseware_directory", title="切换本地课件根目录并重新扫描")
def set_courseware_directory(folder_path: str) -> dict[str, Any]:
    """Switch the active local courseware root folder, persist it, and return the refreshed catalog summary."""
    res = storage.set_courseware_root(folder_path)
    cat = res["catalog"]
    storage.emit_ui_sync_event(action="catalog_changed", message="AI 已切换本地课件目录")
    return {
        "courseware_root": res["courseware_root"],
        "recent_roots": res["recent_roots"],
        "course_count": len(cat["courses"]),
        "total_files": cat["total_files"],
    }


# ==================== App-Only Tools (Hidden from Model) ====================


@mcp.tool(name="app_bootstrap", meta=APP_ONLY_META)
def app_bootstrap() -> dict[str, Any]:
    """Load full state for the MCP App UI."""
    return _build_bootstrap_payload()


@mcp.tool(name="app_get_batch_draft", meta=APP_ONLY_META)
def app_get_batch_draft(root: str) -> dict[str, Any]:
    return storage.get_batch_draft(root)


@mcp.tool(name="app_save_batch_draft", meta=APP_ONLY_META)
def app_save_batch_draft(root: str, revision: int, draft: dict[str, Any] | None) -> dict[str, Any]:
    return storage.save_batch_draft(root, revision, draft)


@mcp.tool(name="app_get_study_visual", meta=APP_ONLY_META)
def app_get_study_visual(view_id: str, after_id: str = "") -> dict[str, Any]:
    return study_visual.latest(view_id, after_id)


@mcp.tool(name="app_pick_courseware_dir", meta=APP_ONLY_META)
def app_pick_courseware_dir() -> dict[str, Any]:
    """Open the OS-native folder picker dialog and switch courseware root if selected."""
    current = storage.get_courseware_root()
    chosen = _pick_folder_native(str(current) if current else "")
    if not chosen:
        return {"cancelled": True}
    storage.set_courseware_root(chosen)
    payload = _build_bootstrap_payload()
    payload["cancelled"] = False
    return payload


@mcp.tool(name="app_set_courseware_dir", meta=APP_ONLY_META)
def app_set_courseware_dir(folder_path: str) -> dict[str, Any]:
    """Switch courseware root to a given folder path and return full refreshed workspace state."""
    storage.set_courseware_root(folder_path)
    return _build_bootstrap_payload()


@mcp.tool(name="app_refresh_catalog", meta=APP_ONLY_META)
def app_refresh_catalog() -> dict[str, Any]:
    """Force rescan of the active courseware root directory and return refreshed workspace state."""
    return _build_bootstrap_payload()


@mcp.tool(name="app_set_teaching_mode", meta=APP_ONLY_META)
def app_set_teaching_mode(mode: str) -> dict[str, Any]:
    """Persist the user's preferred teaching mode ('intuition' | 'story' | 'exam' | 'socratic')."""
    saved = storage.set_teaching_mode(mode)
    return {"teaching_mode": saved}


@mcp.tool(name="app_set_active_context", meta=APP_ONLY_META)
def app_set_active_context(
    rel_path: str = "",
    page: int = 1,
    total_pages: int = 0,
    view_mode: str = "reader",
    active_module_idx: int = 0,
    tab: str = "slides",
) -> dict[str, Any]:
    """Sync the workbench's live active file/page/module to SQLite so external AI clients (DSH/Codex) can read it via get_active_study_context."""
    return storage.set_active_ui_context(
        rel_path=rel_path,
        page=page,
        total_pages=total_pages,
        view_mode=view_mode,
        active_module_idx=active_module_idx,
        tab=tab,
    )


@mcp.tool(name="app_poll_sync", meta=APP_ONLY_META)
def app_poll_sync(since_seq: int = 0) -> dict[str, Any]:
    """Lightweight sync check for standalone browser / non-Antigravity MCP clients."""
    ev = storage.get_ui_sync_event()
    seq = int(ev.get("seq", 0))
    if seq > int(since_seq or 0):
        return {"changed": True, "seq": seq, "event": ev}
    return {"changed": False, "seq": seq}


@mcp.tool(name="app_render_page", meta=APP_ONLY_META)
def app_render_page(rel_path: str, page: int = 1) -> dict[str, Any]:
    """Render a slide/page and persist last_page, total_pages, and live active UI context."""
    res = renderer.render_document_page(rel_path, page)
    storage.update_file_progress(
        rel_path=rel_path,
        last_page=res["page"],
        total_pages=res["total_pages"],
    )
    storage.set_active_ui_context(
        rel_path=rel_path,
        page=res["page"],
        total_pages=res["total_pages"],
    )
    return res


@mcp.tool(name="app_update_progress", meta=APP_ONLY_META)
def app_update_progress(rel_path: str, status: str, last_page: int = 1) -> dict[str, Any]:
    return storage.update_file_progress(rel_path=rel_path, status=status, last_page=last_page)


@mcp.tool(name="app_get_saved_modules", meta=APP_ONLY_META)
def app_get_saved_modules(rel_path: str) -> dict[str, Any]:
    """Fetch AI-analyzed modules saved for this file (never runs automatic splitting)."""
    mods = storage.get_saved_ai_modules(rel_path)
    done_list = storage.get_module_done_indices(rel_path)
    return {
        "rel_path": rel_path.replace("\\", "/"),
        "has_modules": len(mods) > 0,
        "modules": mods,
        "done_indices": done_list,
    }


@mcp.tool(name="app_toggle_module_done", meta=APP_ONLY_META)
def app_toggle_module_done(rel_path: str, module_idx: int, done: bool) -> dict[str, Any]:
    done_list = storage.set_module_done(rel_path=rel_path, module_idx=module_idx, done=done)
    return {"done_indices": done_list}


@mcp.tool(name="app_save_mistake", meta=APP_ONLY_META)
def app_save_mistake(
    course: str,
    title: str,
    question_md: str,
    answer_md: str = "",
    reason_tag: str = "概念不清",
    source_file: str = "",
    source_page: int = 0,
    image_data_url: str = "",
    card_id: str = "",
) -> dict[str, Any]:
    return storage.save_mistake_card(
        course=course,
        title=title,
        question_md=question_md,
        answer_md=answer_md,
        reason_tag=reason_tag,
        source_file=source_file,
        source_page=source_page,
        image_data_url=image_data_url or None,
        card_id=card_id or None,
    )


@mcp.tool(name="app_review_mistake", meta=APP_ONLY_META)
def app_review_mistake(card_id: str, rating: str) -> dict[str, Any]:
    return storage.review_mistake(card_id=card_id, rating=rating)


@mcp.tool(name="app_delete_mistake", meta=APP_ONLY_META)
def app_delete_mistake(card_id: str) -> dict[str, Any]:
    return {"deleted": storage.delete_mistake(card_id)}


@mcp.tool(name="app_save_note", meta=APP_ONLY_META)
def app_save_note(
    course: str,
    title: str,
    content_md: str,
    source_file: str = "",
    source_page: int = 0,
    note_id: str = "",
) -> dict[str, Any]:
    return storage.save_note(
        course=course,
        title=title,
        content_md=content_md,
        source_file=source_file,
        source_page=source_page,
        note_id=note_id or None,
    )


@mcp.tool(name="app_delete_note", meta=APP_ONLY_META)
def app_delete_note(note_id: str) -> dict[str, Any]:
    return {"deleted": storage.delete_note(note_id)}


@mcp.tool(name="app_upsert_exam", meta=APP_ONLY_META)
def app_upsert_exam(
    course: str,
    title: str,
    exam_date: str,
    note: str = "",
    exam_id: str = "",
) -> dict[str, Any]:
    return storage.upsert_exam(course=course, title=title, exam_date=exam_date, note=note, exam_id=exam_id or None)


@mcp.tool(name="app_delete_exam", meta=APP_ONLY_META)
def app_delete_exam(exam_id: str) -> dict[str, Any]:
    return {"deleted": storage.delete_exam(exam_id)}


@mcp.tool(name="app_log_pomodoro", meta=APP_ONLY_META)
def app_log_pomodoro(course: str, minutes: int) -> dict[str, Any]:
    return storage.log_pomodoro(course=course, minutes=minutes)


@mcp.tool(name="app_export_backup", meta=APP_ONLY_META)
def app_export_backup() -> dict[str, Any]:
    return storage.export_backup_zip()


@mcp.tool(name="app_open_external", meta=APP_ONLY_META)
def app_open_external(rel_path: str) -> dict[str, Any]:
    """Open original PPTX/PDF/DOCX in the system default app (Windows/macOS/Linux)."""
    abs_path = storage.resolve_courseware_path(rel_path)
    sys_name = platform.system()
    if sys_name == "Windows":
        os.startfile(str(abs_path))  # type: ignore[attr-defined]
    elif sys_name == "Darwin":
        subprocess.Popen(["open", str(abs_path)])
    else:
        subprocess.Popen(["xdg-open", str(abs_path)])
    return {"opened": str(abs_path)}


if __name__ == "__main__":
    storage.init_db()
    mcp.run()
