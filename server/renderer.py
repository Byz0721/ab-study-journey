from __future__ import annotations

import base64
import hashlib
import io
import json
import os
import re
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path
from typing import Any

from storage import PAGE_CACHE_DIR, ensure_dirs, resolve_courseware_path

MAX_IMAGE_BYTES = 380_000  # Keep well below MCP 1 MiB step limit even after base64


def _file_cache_dir(abs_path: Path) -> Path:
    ensure_dirs()
    st = abs_path.stat()
    key = hashlib.sha1(f"{abs_path}|{st.st_mtime_ns}|{st.st_size}".encode("utf-8")).hexdigest()[:14]
    d = PAGE_CACHE_DIR / key
    d.mkdir(parents=True, exist_ok=True)
    return d


def _convert_ppt_via_libreoffice(ppt_path: Path, out_pdf: Path) -> bool:
    """Cross-platform fallback: convert .pptx/.ppt to PDF via LibreOffice (soffice) if installed."""
    import shutil
    import subprocess

    if out_pdf.exists() and out_pdf.stat().st_size > 1000:
        return True
    soffice = shutil.which("soffice") or shutil.which("libreoffice")
    if not soffice:
        return False
    try:
        subprocess.run(
            [soffice, "--headless", "--convert-to", "pdf", "--outdir", str(out_pdf.parent), str(ppt_path)],
            check=False,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            timeout=90,
        )
        converted = out_pdf.parent / f"{ppt_path.stem}.pdf"
        if converted.exists() and converted != out_pdf:
            converted.replace(out_pdf)
        return out_pdf.exists() and out_pdf.stat().st_size > 1000
    except Exception:
        return False


def _convert_ppt_via_wps(ppt_path: Path, out_pdf: Path) -> bool:
    """Convert .pptx/.ppt to PDF using locally installed WPS/PowerPoint COM (Windows) or LibreOffice."""
    if out_pdf.exists() and out_pdf.stat().st_size > 1000:
        return True
    try:
        import pythoncom  # type: ignore
        import win32com.client  # type: ignore
    except Exception:
        return _convert_ppt_via_libreoffice(ppt_path, out_pdf)

    pythoncom.CoInitialize()
    app = None
    pres = None
    try:
        for prog_id in ("KWPP.Application", "PowerPoint.Application"):
            try:
                app = win32com.client.DispatchEx(prog_id)
                break
            except Exception:
                app = None
        if app is None:
            return _convert_ppt_via_libreoffice(ppt_path, out_pdf)
        try:
            app.Visible = False
        except Exception:
            pass
        # Open(FileName, ReadOnly=True, Untitled=False, WithWindow=False)
        pres = app.Presentations.Open(str(ppt_path), True, False, False)
        # 32 = ppSaveAsPDF
        pres.SaveAs(str(out_pdf), 32)
        if out_pdf.exists() and out_pdf.stat().st_size > 1000:
            return True
        return _convert_ppt_via_libreoffice(ppt_path, out_pdf)
    except Exception:
        return _convert_ppt_via_libreoffice(ppt_path, out_pdf)
    finally:
        try:
            if pres is not None:
                pres.Close()
        except Exception:
            pass
        try:
            if app is not None:
                app.Quit()
        except Exception:
            pass
        try:
            pythoncom.CoUninitialize()
        except Exception:
            pass


def _render_pdf_page(pdf_path: Path, cache_dir: Path, page_num: int) -> dict[str, Any]:
    import pymupdf as fitz  # type: ignore
    from PIL import Image  # type: ignore

    doc = fitz.open(str(pdf_path))
    try:
        total = len(doc)
        if total == 0:
            return {"total_pages": 0, "page": 1, "text": "", "image_path": "", "image_data_url": "", "mode": "pdf"}
        page_idx = max(0, min(page_num - 1, total - 1))
        actual_page = page_idx + 1
        page = doc[page_idx]
        text = page.get_text("text").strip()

        cached_jpg = cache_dir / f"page_{actual_page:04d}.jpg"
        cached_png = cache_dir / f"page_{actual_page:04d}.png"
        img_path: Path
        mime: str

        if cached_png.exists():
            img_path, mime = cached_png, "png"
        elif cached_jpg.exists():
            img_path, mime = cached_jpg, "jpeg"
        else:
            pix = page.get_pixmap(dpi=140, alpha=False)
            png_bytes = pix.tobytes("png")
            if len(png_bytes) <= MAX_IMAGE_BYTES:
                cached_png.write_bytes(png_bytes)
                img_path, mime = cached_png, "png"
            else:
                im = Image.open(io.BytesIO(png_bytes)).convert("RGB")
                # Scale down slightly if huge
                if max(im.size) > 1600:
                    im.thumbnail((1600, 1600), Image.Resampling.LANCZOS)
                buf = io.BytesIO()
                q = 84
                im.save(buf, format="JPEG", quality=q, optimize=True)
                while buf.tell() > MAX_IMAGE_BYTES and q > 55:
                    q -= 10
                    buf = io.BytesIO()
                    im.save(buf, format="JPEG", quality=q, optimize=True)
                cached_jpg.write_bytes(buf.getvalue())
                img_path, mime = cached_jpg, "jpeg"

        b64 = base64.b64encode(img_path.read_bytes()).decode("ascii")
        return {
            "total_pages": total,
            "page": actual_page,
            "text": text[:6000],
            "image_path": str(img_path),
            "image_data_url": f"data:image/{mime};base64,{b64}",
            "mode": "pdf",
        }
    finally:
        doc.close()


def _extract_pptx_fallback(ppt_path: Path, page_num: int) -> dict[str, Any]:
    from pptx import Presentation  # type: ignore

    prs = Presentation(str(ppt_path))
    total = len(prs.slides)
    if total == 0:
        return {"total_pages": 0, "page": 1, "text": "", "image_path": "", "image_data_url": "", "mode": "pptx_text"}
    idx = max(0, min(page_num - 1, total - 1))
    slide = prs.slides[idx]
    lines: list[str] = []
    for shape in slide.shapes:
        if getattr(shape, "has_text_frame", False):
            txt = shape.text_frame.text.strip()
            if txt:
                lines.append(txt)
        if getattr(shape, "has_table", False):
            for row in shape.table.rows:
                row_txt = " | ".join(cell.text.strip() for cell in row.cells)
                if row_txt.strip(" |"):
                    lines.append(row_txt)
    notes = ""
    try:
        if slide.has_notes_slide and slide.notes_slide.notes_text_frame:
            notes = slide.notes_slide.notes_text_frame.text.strip()
    except Exception:
        pass
    full_text = "\n\n".join(lines)
    if notes:
        full_text += f"\n\n---\n备注：{notes}"
    return {
        "total_pages": total,
        "page": idx + 1,
        "text": full_text[:8000],
        "image_path": "",
        "image_data_url": "",
        "mode": "pptx_text",
    }


def _read_docx_text(docx_path: Path) -> str:
    try:
        with zipfile.ZipFile(docx_path) as zf:
            xml_bytes = zf.read("word/document.xml")
        root = ET.fromstring(xml_bytes)
        ns = {"w": "http://schemas.openxmlformats.org/wordprocessingml/2006/main"}
        paras: list[str] = []
        for p in root.findall(".//w:p", ns):
            texts = [t.text for t in p.findall(".//w:t", ns) if t.text]
            if texts:
                paras.append("".join(texts))
        return "\n\n".join(paras)
    except Exception as exc:
        return f"（无法解析 DOCX 文本：{exc}，请点上方“用外部软件打开”直接查看）"


def render_document_page(path_or_rel: str, page: int = 1) -> dict[str, Any]:
    abs_path = resolve_courseware_path(path_or_rel)
    ext = abs_path.suffix.lower()
    cache_dir = _file_cache_dir(abs_path)

    if ext == ".pdf":
        res = _render_pdf_page(abs_path, cache_dir, page)
    elif ext in (".pptx", ".ppt"):
        conv_pdf = cache_dir / "converted.pdf"
        if _convert_ppt_via_wps(abs_path, conv_pdf):
            res = _render_pdf_page(conv_pdf, cache_dir, page)
            res["mode"] = "pptx_rendered"
        elif ext == ".pptx":
            res = _extract_pptx_fallback(abs_path, page)
        else:
            res = {
                "total_pages": 1,
                "page": 1,
                "text": "该旧版 .ppt 文件无法直接渲染，请点击「用 WPS 打开」查看。",
                "image_path": "",
                "image_data_url": "",
                "mode": "text",
            }
    elif ext == ".md":
        content = abs_path.read_text(encoding="utf-8", errors="replace")
        res = {
            "total_pages": 1,
            "page": 1,
            "text": content[:25000],
            "image_path": "",
            "image_data_url": "",
            "mode": "markdown",
        }
    elif ext == ".docx":
        content = _read_docx_text(abs_path)
        res = {
            "total_pages": 1,
            "page": 1,
            "text": content[:20000],
            "image_path": "",
            "image_data_url": "",
            "mode": "markdown",
        }
    else:
        res = {
            "total_pages": 1,
            "page": 1,
            "text": "该格式暂不支持内嵌渲染，请点击「用系统软件打开」查看。",
            "image_path": "",
            "image_data_url": "",
            "mode": "text",
        }

    res["file_name"] = abs_path.name
    res["abs_path"] = str(abs_path)
    return res


def get_document_outline(path_or_rel: str, max_pages: int = 80) -> dict[str, Any]:
    """Return compact per-page headings/snippets for whole-deck overview teaching."""
    abs_path = resolve_courseware_path(path_or_rel)
    ext = abs_path.suffix.lower()
    cache_dir = _file_cache_dir(abs_path)

    pdf_to_read: Path | None = None
    if ext == ".pdf":
        pdf_to_read = abs_path
    elif ext in (".pptx", ".ppt"):
        conv_pdf = cache_dir / "converted.pdf"
        if _convert_ppt_via_wps(abs_path, conv_pdf):
            pdf_to_read = conv_pdf

    if pdf_to_read is not None:
        import pymupdf as fitz  # type: ignore

        doc = fitz.open(str(pdf_to_read))
        try:
            total = len(doc)
            toc = doc.get_toc()
            pages_summary: list[dict[str, Any]] = []
            step = 1 if total <= max_pages else max(1, total // max_pages)
            for i in range(0, total, step):
                txt = doc[i].get_text("text").strip()
                lines = [ln.strip() for ln in txt.splitlines() if ln.strip()]
                snippet = " / ".join(lines[:4])[:220]
                pages_summary.append({"page": i + 1, "snippet": snippet})
            return {
                "file_name": abs_path.name,
                "abs_path": str(abs_path),
                "total_pages": total,
                "toc": toc[:40],
                "pages": pages_summary,
            }
        finally:
            doc.close()

    if ext == ".pptx":
        from pptx import Presentation  # type: ignore

        prs = Presentation(str(abs_path))
        pages_summary = []
        for idx, slide in enumerate(prs.slides, start=1):
            lines = []
            for sh in slide.shapes:
                if getattr(sh, "has_text_frame", False):
                    t = sh.text_frame.text.strip()
                    if t:
                        lines.append(t.splitlines()[0].strip())
            pages_summary.append({"page": idx, "snippet": " / ".join(lines[:3])[:220]})
        return {
            "file_name": abs_path.name,
            "abs_path": str(abs_path),
            "total_pages": len(prs.slides),
            "toc": [],
            "pages": pages_summary[:60],
        }

    if ext == ".md":
        txt = abs_path.read_text(encoding="utf-8", errors="replace")
        headings = [ln.strip() for ln in txt.splitlines() if ln.strip().startswith("#")]
        return {
            "file_name": abs_path.name,
            "abs_path": str(abs_path),
            "total_pages": 1,
            "toc": headings[:40],
            "pages": [{"page": 1, "snippet": txt[:600]}],
        }

    return {
        "file_name": abs_path.name,
        "abs_path": str(abs_path),
        "total_pages": 1,
        "toc": [],
        "pages": [],
    }


SECTION_PAT = re.compile(
    r"^(?:第[一二三四五六七八九十0-9]+[章节讲节部]|"
    r"[一二三四五六七八九十]+[、.．]|"
    r"§\s*\d+(?:\.\d+)*|"
    r"\d+(?:\.\d+){1,2}\s+\S|"
    r"(?:Part|Section|Chapter)\s+\d+|"
    r"(?:小结|总结|内容小结|思考与练习|思考题|典型例题|课堂练习|习题|综述|概述|引言|复习|Outline|Summary)\b)",
    re.IGNORECASE,
)


def _clean_heading(text: str, max_len: int = 24) -> str:
    s = re.sub(r"[\ufffd\ue000-\uf8ff]+", "", text or "")
    s = re.sub(r"\s+", " ", s.strip())
    s = re.sub(r"^[•·\-–—\*]+\s*", "", s)
    if len(s) > max_len:
        s = s[: max_len - 1].rstrip() + "…"
    return s


def _extract_pdf_page_signals(pdf_path: Path) -> tuple[int, list[Any], list[dict[str, Any]]]:
    import pymupdf as fitz  # type: ignore

    doc = fitz.open(str(pdf_path))
    try:
        total = len(doc)
        toc = doc.get_toc()
        signals: list[dict[str, Any]] = []
        for idx in range(total):
            page = doc[idx]
            raw_text = page.get_text("text").strip()
            lines = [ln.strip() for ln in raw_text.splitlines() if ln.strip()]
            # Collect top-region candidate lines sorted by (font_size desc, y asc)
            candidates_lines: list[tuple[float, float, str]] = []
            try:
                pdict = page.get_text("dict")
                page_h = float(page.rect.height or 800.0)
                for block in pdict.get("blocks", []):
                    if block.get("type") != 0:
                        continue
                    for line in block.get("lines", []):
                        bbox = line.get("bbox", [0, 0, 0, 0])
                        if bbox[1] > page_h * 0.45:
                            continue
                        spans = line.get("spans", [])
                        line_text = _clean_heading("".join(sp.get("text", "") for sp in spans), max_len=48)
                        if len(line_text) < 2 or re.fullmatch(r"[\d\s/.-]+", line_text):
                            continue
                        max_sz = max((float(sp.get("size", 0)) for sp in spans), default=0.0)
                        candidates_lines.append((max_sz, float(bbox[1]), line_text))
            except Exception:
                pass
            candidates_lines.sort(key=lambda x: (-x[0], x[1]))
            best_title = candidates_lines[0][2] if candidates_lines else ""
            best_size = candidates_lines[0][0] if candidates_lines else 0.0
            if not best_title and lines:
                best_title = _clean_heading(
                    next((ln for ln in lines if len(ln) >= 2 and not re.fullmatch(r"[\d\s/.-]+", ln)), lines[0]),
                    max_len=48,
                )
            signals.append(
                {
                    "page": idx + 1,
                    "title": best_title,
                    "alt_titles": [c[2] for c in candidates_lines[1:5]],
                    "font_size": round(best_size, 1),
                    "char_count": len(raw_text),
                    "snippet": " / ".join(lines[:4])[:220],
                }
            )
        # Filter out repeating slide running headers (appearing on >= 25% of pages)
        if total >= 6:
            freq: dict[str, int] = {}
            for s in signals:
                t = s["title"]
                if t:
                    freq[t] = freq.get(t, 0) + 1
            repeating = {t for t, cnt in freq.items() if cnt >= max(3, int(total * 0.22))}
            if repeating:
                for s in signals:
                    if s["title"] in repeating:
                        alts = [a for a in s.get("alt_titles", []) if a not in repeating]
                        if alts:
                            s["title"] = alts[0]
        return total, toc, signals
    finally:
        doc.close()


def _extract_pptx_page_signals(ppt_path: Path) -> tuple[int, list[Any], list[dict[str, Any]]]:
    from pptx import Presentation  # type: ignore

    prs = Presentation(str(ppt_path))
    signals: list[dict[str, Any]] = []
    for idx, slide in enumerate(prs.slides, start=1):
        title = ""
        if slide.shapes.title and getattr(slide.shapes.title, "text", "").strip():
            title = slide.shapes.title.text.strip().splitlines()[0].strip()
        lines: list[str] = []
        for sh in slide.shapes:
            if getattr(sh, "has_text_frame", False):
                t = sh.text_frame.text.strip()
                if t:
                    lines.extend([ln.strip() for ln in t.splitlines() if ln.strip()])
        if not title and lines:
            title = lines[0]
        full = "\n".join(lines)
        signals.append(
            {
                "page": idx,
                "title": title,
                "font_size": 24.0 if title else 14.0,
                "char_count": len(full),
                "snippet": " / ".join(lines[:4])[:220],
            }
        )
    return len(prs.slides), [], signals


def _build_modules_from_signals(total: int, toc: list[Any], signals: list[dict[str, Any]]) -> list[dict[str, Any]]:
    if total <= 0:
        return []
    if total <= 3:
        t0 = _clean_heading(signals[0]["title"]) if signals else "全篇内容"
        return [
            {
                "index": 1,
                "title": t0 or "全篇内容",
                "start_page": 1,
                "end_page": total,
                "page_count": total,
                "summary": signals[0]["snippet"] if signals else "",
                "key_pages": list(range(1, total + 1)),
            }
        ]

    # 1. Prefer real PDF TOC bookmarks when well-structured (2..10 entries)
    if toc:
        # Pick highest useful level (1 or 2) with 2..10 items
        for max_lvl in (1, 2):
            entries = []
            seen_pages: set[int] = set()
            for item in toc:
                if len(item) >= 3 and int(item[0]) <= max_lvl:
                    pg = max(1, min(int(item[2]), total))
                    if pg not in seen_pages:
                        seen_pages.add(pg)
                        entries.append((pg, _clean_heading(str(item[1]))))
            entries.sort(key=lambda x: x[0])
            if 2 <= len(entries) <= 10:
                if entries[0][0] > 1:
                    entries.insert(0, (1, _clean_heading(signals[0]["title"]) or "导学与概述"))
                return _finalize_ranges(entries, total, signals)

    # 2. Heuristic heading/section-divider segmentation for academic slides
    target_min = 3 if total >= 8 else 2
    target_max = 7 if total >= 16 else 5
    min_span = max(2, total // (target_max + 2))

    candidates: list[tuple[int, int, str]] = []  # (page, score, title)
    prev_norm = ""
    for sig in signals:
        pg = sig["page"]
        title = (sig["title"] or "").strip()
        norm = re.sub(r"[\s\d()（）【】\[\]：:·\-]+", "", title).lower()
        score = 0
        if pg == 1:
            score += 100
        if SECTION_PAT.match(title):
            score += 35
        if 2 <= len(title) <= 28 and sig["char_count"] <= 95 and pg > 1:
            # Section divider / title slide
            score += 28
        if norm and prev_norm and norm != prev_norm and len(norm) >= 3:
            # Topic header changed
            score += 14
        if sig["font_size"] >= 26:
            score += 10
        if score >= 24:
            candidates.append((pg, score, title))
        if norm:
            prev_norm = norm

    # Select well-spaced boundary starts
    chosen: list[tuple[int, str]] = [(1, _clean_heading(signals[0]["title"]) or "导学与核心概念")]
    for pg, _sc, title in candidates:
        if pg <= 1:
            continue
        if pg - chosen[-1][0] >= min_span and total - pg >= 1:
            chosen.append((pg, _clean_heading(title) or f"第 {len(chosen) + 1} 部分"))

    # If too many boundaries, keep highest-scored well-spaced ones
    if len(chosen) > target_max:
        scored_map = {pg: sc for pg, sc, _ in candidates}
        first = chosen[0]
        rest = sorted(chosen[1:], key=lambda x: scored_map.get(x[0], 0), reverse=True)[: target_max - 1]
        rest.sort(key=lambda x: x[0])
        chosen = [first] + rest

    # If too few boundaries (e.g., uniform slides), split largest chunks smartly
    while len(chosen) < target_min and total >= 6:
        # Find longest span
        spans = []
        for i, (sp, st) in enumerate(chosen):
            ep = (chosen[i + 1][0] - 1) if i + 1 < len(chosen) else total
            spans.append((ep - sp + 1, i, sp, ep))
        spans.sort(reverse=True)
        length, idx, sp, ep = spans[0]
        if length < 4:
            break
        mid = sp + length // 2
        # Prefer a page near mid with a distinct title
        best_mid = mid
        for delta in (0, -1, 1, -2, 2):
            p_try = mid + delta
            if sp + 1 < p_try < ep and signals[p_try - 1]["title"]:
                best_mid = p_try
                break
        mid_title = _clean_heading(signals[best_mid - 1]["title"]) or f"模块 {len(chosen) + 1}"
        chosen.insert(idx + 1, (best_mid, mid_title))

    return _finalize_ranges(chosen, total, signals)


def _finalize_ranges(
    starts: list[tuple[int, str]], total: int, signals: list[dict[str, Any]]
) -> list[dict[str, Any]]:
    modules: list[dict[str, Any]] = []
    used_titles: dict[str, int] = {}
    for i, (sp, raw_title) in enumerate(starts):
        ep = (starts[i + 1][0] - 1) if i + 1 < len(starts) else total
        if ep < sp:
            continue
        title = raw_title or f"模块 {len(modules) + 1}"
        # Disambiguate duplicate titles cleanly
        if title in used_titles:
            used_titles[title] += 1
            title = f"{title} ({used_titles[title]})"
        else:
            used_titles[title] = 1

        seg_sigs = [s for s in signals if sp <= s["page"] <= ep]
        # Pick up to 3 representative key pages (first + densest middle/end)
        key_pages = [sp]
        if ep > sp:
            densest = sorted(seg_sigs[1:], key=lambda x: x["char_count"], reverse=True)
            for ds in densest[:2]:
                if ds["page"] not in key_pages:
                    key_pages.append(ds["page"])
            key_pages.sort()

        snippets = [s["snippet"] for s in seg_sigs[:3] if s["snippet"]]
        summary = " ｜ ".join(snippets)[:240]
        modules.append(
            {
                "index": len(modules) + 1,
                "title": title,
                "start_page": sp,
                "end_page": ep,
                "page_count": ep - sp + 1,
                "summary": summary,
                "key_pages": key_pages,
            }
        )
    return modules


def analyze_document_modules(path_or_rel: str, force: bool = False) -> dict[str, Any]:
    """Automatically segment a PDF/PPTX/MD courseware file into 3-7 study modules (cached on disk)."""
    abs_path = resolve_courseware_path(path_or_rel)
    ext = abs_path.suffix.lower()
    cache_dir = _file_cache_dir(abs_path)
    cache_file = cache_dir / "modules.json"

    if cache_file.exists() and not force:
        try:
            cached = json.loads(cache_file.read_text(encoding="utf-8"))
            if isinstance(cached, dict) and "modules" in cached:
                return cached
        except Exception:
            pass

    total = 1
    modules: list[dict[str, Any]] = []
    if ext == ".pdf":
        total, toc, sigs = _extract_pdf_page_signals(abs_path)
        modules = _build_modules_from_signals(total, toc, sigs)
    elif ext in (".pptx", ".ppt"):
        conv_pdf = cache_dir / "converted.pdf"
        if _convert_ppt_via_wps(abs_path, conv_pdf):
            total, toc, sigs = _extract_pdf_page_signals(conv_pdf)
            modules = _build_modules_from_signals(total, toc, sigs)
        elif ext == ".pptx":
            total, toc, sigs = _extract_pptx_page_signals(abs_path)
            modules = _build_modules_from_signals(total, toc, sigs)
    elif ext == ".md":
        txt = abs_path.read_text(encoding="utf-8", errors="replace")
        headings = [
            _clean_heading(ln.lstrip("# ").strip())
            for ln in txt.splitlines()
            if ln.strip().startswith(("## ", "# "))
        ]
        if headings:
            modules = [
                {
                    "index": i + 1,
                    "title": h,
                    "start_page": 1,
                    "end_page": 1,
                    "page_count": 1,
                    "summary": "",
                    "key_pages": [1],
                }
                for i, h in enumerate(headings[:8])
            ]
        else:
            modules = [
                {"index": 1, "title": abs_path.stem, "start_page": 1, "end_page": 1, "page_count": 1, "summary": txt[:180], "key_pages": [1]}
            ]
    else:
        modules = [
            {"index": 1, "title": abs_path.stem, "start_page": 1, "end_page": 1, "page_count": 1, "summary": "", "key_pages": [1]}
        ]

    result = {
        "file_name": abs_path.name,
        "abs_path": str(abs_path),
        "total_pages": total,
        "modules": modules,
    }
    try:
        cache_file.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
    except Exception:
        pass
    return result


def get_module_context(
    path_or_rel: str, start_page: int, end_page: int, max_images: int = 6
) -> dict[str, Any]:
    """Extract full text across a module's page range + render up to max_images representative pages
    (prioritizing example/theorem/formula-rich slides plus start/end) to local files for vivid teaching."""
    abs_path = resolve_courseware_path(path_or_rel)
    sp = max(1, int(start_page))
    ep = max(sp, int(end_page))
    if ep - sp + 1 > 20:
        ep = sp + 19

    # First render/extract all pages in range so we can smartly pick the richest pages for visual inspection
    rendered_pages: list[dict[str, Any]] = []
    total_pages = 1
    for p in range(sp, ep + 1):
        res = render_document_page(path_or_rel, p)
        total_pages = res["total_pages"]
        if p > total_pages:
            break
        rendered_pages.append(res)

    span = len(rendered_pages)
    if span <= max_images:
        chosen_pages = {r["page"] for r in rendered_pages}
    else:
        chosen_pages = {rendered_pages[0]["page"], rendered_pages[-1]["page"]}
        # Score middle slides: prioritize examples, theorems, formulas, and concise diagram-heavy pages
        scored: list[tuple[int, int]] = []
        for r in rendered_pages[1:-1]:
            txt = r.get("text") or ""
            score = 0
            if re.search(r"(例\s*\d+|例题|Example|证明|定理|Theorem|公式|性质|推导)", txt, re.IGNORECASE):
                score += 30
            if re.search(r"[∫∑∂∇≈≠≤≥∞λμωΔΦΨ]|=", txt):
                score += 18
            if 30 <= len(txt) <= 450:
                score += 10  # often diagram + key formula slides
            scored.append((score, r["page"]))
        scored.sort(key=lambda x: (-x[0], x[1]))
        for _sc, pg in scored:
            if len(chosen_pages) >= max_images:
                break
            chosen_pages.add(pg)

    pages_text: list[dict[str, Any]] = []
    image_paths: list[dict[str, Any]] = []
    for r in rendered_pages:
        pages_text.append({"page": r["page"], "text": (r.get("text") or "")[:2600]})
        if r["page"] in chosen_pages and r.get("image_path"):
            image_paths.append({"page": r["page"], "image_path": r["image_path"]})

    return {
        "file_name": abs_path.name,
        "abs_path": str(abs_path),
        "start_page": sp,
        "end_page": min(ep, total_pages),
        "total_pages": total_pages,
        "key_slide_images": image_paths,
        "pages": pages_text,
    }
