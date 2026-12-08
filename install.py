#!/usr/bin/env python3
"""One-click cross-client installer for StudyJourney (阿B的学习之旅).

Supports:
  - antigravity : Native Antigravity Plugin (MCP App side pane + global view + SKILL.md)
  - codex       : Codex desktop plugin, plus MCP and skill support for the CLI
  - dsh         : DeepSeek Harness desktop sidebar, skill and optional MCP config snippets
  - claude      : Claude Code (`~/.claude.json` mcpServers + ~/.claude/skills/)
  - cursor      : Cursor IDE (`~/.cursor/mcp.json`)
  - web         : Launch standalone localhost Web Studio immediately

Examples:
    python install.py --client antigravity
    python install.py --client codex --dir ~/Documents/Slides
    python install.py --client dsh
    python install.py --client all
"""
from __future__ import annotations

import argparse
import json
import os
import platform
import shutil
import subprocess
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent
SERVER_SCRIPT = REPO_ROOT / "server" / "server.py"
WEB_BRIDGE_SCRIPT = REPO_ROOT / "server" / "web_bridge.py"
WEB_DIST_HTML = REPO_ROOT / "web" / "dist" / "index.html"
SKILL_SRC = REPO_ROOT / "skills" / "ab-study-tutor" / "SKILL.md"
LOGO_SRC = REPO_ROOT / "assets" / "logo.svg"
PLUGIN_JSON_SRC = REPO_ROOT / "plugin.json"
DEFAULT_DATA_DIR = Path.home() / ".ab-study-journey" / "data"


def _venv_python() -> Path:
    if platform.system() == "Windows":
        return REPO_ROOT / ".venv" / "Scripts" / "python.exe"
    return REPO_ROOT / ".venv" / "bin" / "python"


def ensure_venv() -> Path:
    py = _venv_python()
    if py.exists():
        print(f"[ok] Using existing virtualenv: {py}")
        return py

    uv = shutil.which("uv")
    if uv:
        print("[setup] Creating virtualenv with uv...")
        subprocess.run([uv, "venv", str(REPO_ROOT / ".venv")], check=True)
        subprocess.run([uv, "pip", "install", "--python", str(py), "-r", str(REPO_ROOT / "requirements.txt")], check=True)
    else:
        print("[setup] Creating virtualenv with python -m venv...")
        subprocess.run([sys.executable, "-m", "venv", str(REPO_ROOT / ".venv")], check=True)
        subprocess.run([str(py), "-m", "pip", "install", "--upgrade", "pip"], check=True)
        subprocess.run([str(py), "-m", "pip", "install", "-r", str(REPO_ROOT / "requirements.txt")], check=True)

    if not py.exists():
        raise RuntimeError(f"Failed to create virtualenv python at {py}")
    print(f"[ok] Environment ready: {py}")
    return py


def _build_env_dict(data_dir: Path, courseware_dir: str = "") -> dict[str, str]:
    env: dict[str, str] = {
        "PYTHONUTF8": "1",
        "AB_STUDY_DATA_DIR": str(data_dir),
        "AB_STUDY_APP_HTML": str(WEB_DIST_HTML),
    }
    if courseware_dir:
        env["AB_STUDY_COURSEWARE_DIR"] = str(Path(courseware_dir).expanduser().resolve())
    return env


def seed_courseware_dir(py: Path, data_dir: Path, courseware_dir: str) -> None:
    if not courseware_dir:
        return
    env = os.environ.copy()
    env.update(_build_env_dict(data_dir, courseware_dir))
    code = (
        "import sys; sys.path.insert(0, r'"
        + str(REPO_ROOT / "server")
        + "'); import storage; storage.set_courseware_root(r'"
        + str(Path(courseware_dir).expanduser().resolve())
        + "')"
    )
    subprocess.run([str(py), "-c", code], env=env, check=True)
    print(f"[ok] Saved initial courseware directory: {Path(courseware_dir).expanduser().resolve()}")


def install_antigravity(py: Path, data_dir: Path, courseware_dir: str) -> None:
    plugin_dir = Path.home() / ".gemini" / "config" / "plugins" / "ab-study-journey"
    (plugin_dir / "assets").mkdir(parents=True, exist_ok=True)
    (plugin_dir / "skills" / "ab-study-tutor").mkdir(parents=True, exist_ok=True)

    shutil.copy2(PLUGIN_JSON_SRC, plugin_dir / "plugin.json")
    shutil.copy2(LOGO_SRC, plugin_dir / "assets" / "logo.svg")
    shutil.copy2(SKILL_SRC, plugin_dir / "skills" / "ab-study-tutor" / "SKILL.md")

    mcp_cfg = {
        "mcpServers": {
            "study": {
                "command": str(py),
                "args": [str(SERVER_SCRIPT)],
                "env": _build_env_dict(data_dir, courseware_dir),
            }
        }
    }
    (plugin_dir / "mcp_config.json").write_text(json.dumps(mcp_cfg, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"[ok] Antigravity plugin installed -> {plugin_dir}")
    print("     Open Antigravity -> click '+' in the side pane -> choose 「阿B的学习之旅」!")


def install_codex_plugin(cli: str, py: Path, env_map: dict[str, str]) -> None:
    marketplace = REPO_ROOT / "configs" / "codex-marketplace"
    plugin = marketplace / "plugins" / "ab-study-journey"
    templates = REPO_ROOT / "integrations" / "codex"
    files = (
        (templates / "marketplace.json", marketplace / ".agents/plugins/marketplace.json"),
        (templates / "plugin.json", plugin / ".codex-plugin/plugin.json"),
        (LOGO_SRC, plugin / "assets/logo.svg"),
        (SKILL_SRC, plugin / "skills/ab-study-tutor/SKILL.md"),
    )
    for source, destination in files:
        destination.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(source, destination)

    transport = {"command": str(py), "args": [str(SERVER_SCRIPT)], "env": env_map}
    (plugin / ".mcp.json").write_text(
        json.dumps({"mcpServers": {"ab-study-journey": transport}}, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    subprocess.run([cli, "plugin", "marketplace", "add", str(marketplace)], check=True)
    subprocess.run([cli, "plugin", "add", "ab-study-journey@studyjourney-local"], check=True)
    features = subprocess.run([cli, "features", "list"], capture_output=True, text=True, encoding="utf-8", errors="replace")
    for line in features.stdout.splitlines():
        fields = line.split()
        if fields[:1] == ["enable_mcp_apps"] and fields[-1] == "false":
            subprocess.run([cli, "features", "enable", "enable_mcp_apps"], check=True)
            break
    print("[ok] Installed the Codex conversation panel: 阿B的学习之旅")


def install_codex(py: Path, data_dir: Path, courseware_dir: str) -> None:
    codex_dir = Path.home() / ".codex"
    skill_dst = codex_dir / "skills" / "ab-study-tutor"
    skill_dst.mkdir(parents=True, exist_ok=True)
    shutil.copy2(SKILL_SRC, skill_dst / "SKILL.md")

    env_map = _build_env_dict(data_dir, courseware_dir)
    codex_cli = shutil.which("codex")
    if codex_cli:
        supports_plugins = subprocess.run(
            [codex_cli, "plugin", "marketplace", "add", "--help"], capture_output=True
        ).returncode == 0
        if supports_plugins:
            install_codex_plugin(codex_cli, py, env_map)
            return
        cmd = [codex_cli, "mcp", "add", "ab-study-journey"]
        for k, v in env_map.items():
            cmd.extend(["--env", f"{k}={v}"])
        cmd.extend(["--", str(py), str(SERVER_SCRIPT)])
        proc = subprocess.run(cmd, capture_output=True, text=True)
        if proc.returncode == 0:
            print("[ok] Registered MCP server via `codex mcp add ab-study-journey`")
            print(f"[ok] Installed Codex skill -> {skill_dst / 'SKILL.md'}")
            return

    # Fallback: write/append clean TOML block in ~/.codex/config.toml
    cfg_path = codex_dir / "config.toml"
    codex_dir.mkdir(parents=True, exist_ok=True)
    existing = cfg_path.read_text(encoding="utf-8") if cfg_path.exists() else ""
    py_toml = str(py).replace("\\", "\\\\")
    srv_toml = str(SERVER_SCRIPT).replace("\\", "\\\\")
    env_lines = "\n".join(f'{k} = "{v.replace(chr(92), chr(92) * 2)}"' for k, v in env_map.items())
    block = (
        "\n# >>> ab-study-journey >>>\n"
        "[mcp_servers.ab-study-journey]\n"
        f'command = "{py_toml}"\n'
        f'args = ["{srv_toml}"]\n\n'
        "[mcp_servers.ab-study-journey.env]\n"
        f"{env_lines}\n"
        "# <<< ab-study-journey <<<\n"
    )
    if "# >>> ab-study-journey >>>" in existing:
        start = existing.index("# >>> ab-study-journey >>>")
        end = existing.index("# <<< ab-study-journey <<<") + len("# <<< ab-study-journey <<<")
        updated = existing[:start].rstrip() + "\n" + block.lstrip() + existing[end:]
    else:
        updated = existing.rstrip() + "\n" + block
    cfg_path.write_text(updated, encoding="utf-8")
    print(f"[ok] Updated Codex MCP config -> {cfg_path}")
    print(f"[ok] Installed Codex skill -> {skill_dst / 'SKILL.md'}")
    print(f"     Tip: Launch persistent visual Web Studio alongside Codex with:\n     \"{py}\" \"{WEB_BRIDGE_SCRIPT}\" --daemon")


def install_dsh_desktop(cli: str, profile: Path, py: Path, env_map: dict[str, str]) -> None:
    if subprocess.run([str(py), "-c", "import yaml"], capture_output=True).returncode != 0:
        uv = shutil.which("uv")
        pip = [uv, "pip", "install", "--python", str(py)] if uv else [str(py), "-m", "pip", "install"]
        subprocess.run([*pip, "pyyaml>=6.0"], check=True)

    package = REPO_ROOT / "integrations" / "dsh"
    profile.mkdir(parents=True, exist_ok=True)
    patch = profile / "cordis.patch.yml"
    previous = patch.read_text(encoding="utf-8-sig") if patch.exists() else ""
    begin = "# >>> ab-study-journey desktop panel >>>"
    end = "# <<< ab-study-journey desktop panel <<<"
    config = {
        "python": str(py),
        "worker": str(REPO_ROOT / "server" / "dsh_stdio.py"),
        "server": str(SERVER_SCRIPT),
        "cwd": str(REPO_ROOT),
        "html": str(REPO_ROOT / "web" / "dist" / "index.html"),
        "env": env_map,
    }
    migrated = subprocess.run(
        [str(py), "-X", "utf8", str(package / "upgrade_server.py")],
        input=json.dumps({"text": previous, "config": config}),
        capture_output=True,
        text=True,
        encoding="utf-8",
        check=True,
    ).stdout
    configuration = "\n".join(f"        {key}: {json.dumps(value, ensure_ascii=False)}" for key, value in config.items())
    block = (
        f"{begin}\n- insert:\n    - id: ab-study-journey-panel\n"
        f"      name: dsh-ab-study-journey\n      config:\n{configuration}\n{end}"
    )
    if begin in migrated:
        start = migrated.index(begin)
        finish = migrated.index(end, start) + len(end)
        updated = migrated[:start] + block + migrated[finish:]
    else:
        updated = migrated.rstrip() + "\n\n" + block + "\n"

    subprocess.run([cli, "plugin", "--profile", "desktop", "add", f"link:{package}"], check=True)
    if updated != previous:
        scratch = patch.with_name(".ab-study-journey-desktop.patch.tmp")
        scratch.write_text(updated, encoding="utf-8")
        scratch.replace(patch)
    print("[ok] Installed the DeepSeek Harness sidebar: 阿B的学习之旅")


def install_dsh(py: Path, data_dir: Path, courseware_dir: str, cli_path: str = "") -> None:
    out_dir = REPO_ROOT / "configs"
    out_dir.mkdir(parents=True, exist_ok=True)
    env_map = _build_env_dict(data_dir, courseware_dir)
    env_map["PYTHONIOENCODING"] = "utf-8"

    # Install companion skill directly into ~/.dsh/skills/ab-study-tutor/SKILL.md
    dsh_home = Path(os.environ.get("DSH_HOME") or (Path.home() / ".dsh"))
    dsh_skill_dst = dsh_home / "skills" / "ab-study-tutor"
    dsh_skill_dst.mkdir(parents=True, exist_ok=True)
    shutil.copy2(SKILL_SRC, dsh_skill_dst / "SKILL.md")
    print(f"[ok] Installed DeepSeek Harness skill -> {dsh_skill_dst / 'SKILL.md'}")

    # 1. DSH Desktop (`mcp-manager`) snippet
    desktop_env_yaml = "\n".join(f"          {k}: {json.dumps(v, ensure_ascii=False)}" for k, v in env_map.items())
    desktop_yaml = (
        "# For DeepSeek Harness Desktop (~/.dsh/profiles/desktop/cordis.patch.yml)\n"
        "- id: mcp-manager\n"
        "  config:\n"
        "    servers:\n"
        "      ab_study_journey:\n"
        "        transport: stdio\n"
        f"        command: {json.dumps(str(py), ensure_ascii=False)}\n"
        "        args:\n"
        f"          - {json.dumps(str(SERVER_SCRIPT), ensure_ascii=False)}\n"
        f"        cwd: {json.dumps(str(REPO_ROOT), ensure_ascii=False)}\n"
        "        env:\n"
        f"{desktop_env_yaml}\n"
        "        startupTimeoutMs: 120000\n"
        "        toolCallTimeoutMs: 180000\n"
        "        enabled: true\n"
    )
    desktop_file = out_dir / "dsh-desktop.patch.yml"
    desktop_file.write_text(desktop_yaml, encoding="utf-8")

    # 2. DSH Web (`@deepseek-ai/dsh-mcp-client`) snippet
    web_yaml = (
        "# For DeepSeek Harness Web ($DSH_HOME/profiles/web/cordis.patch.yml)\n"
        "- insert:\n"
        "    - id: mcp-ab-study-journey\n"
        "      name: '@deepseek-ai/dsh-mcp-client'\n"
        "      config:\n"
        "        serverName: ab_study_journey\n"
        "        transport: stdio\n"
        f"        command: {json.dumps(str(py), ensure_ascii=False)}\n"
        "        args:\n"
        f"          - {json.dumps(str(SERVER_SCRIPT), ensure_ascii=False)}\n"
        "        env:\n"
        f"{desktop_env_yaml}\n"
    )
    patch_file = out_dir / "dsh-cordis.patch.yml"
    patch_file.write_text(web_yaml, encoding="utf-8")

    # 3. Community dsh-mcp-mgr (.dsh/dshmm/mcp.json) snippet
    mgr_json = {
        "mcpServers": {
            "ab-study-journey": {
                "command": str(py),
                "args": [str(SERVER_SCRIPT)],
                "env": env_map,
            }
        }
    }
    mgr_file = out_dir / "dsh-mcp.json"
    mgr_file.write_text(json.dumps(mgr_json, ensure_ascii=False, indent=2), encoding="utf-8")

    print(f"[ok] Generated DSH Desktop (mcp-manager) patch -> {desktop_file}")
    print(f"[ok] Generated DSH Web (dsh-mcp-client) patch  -> {patch_file}")
    print(f"[ok] Generated dsh-mcp-mgr JSON config         -> {mgr_file}")
    cli = cli_path or shutil.which("dsh")
    if cli:
        install_dsh_desktop(cli, dsh_home / "profiles" / "desktop", py, env_map)
    else:
        print("     To install the desktop sidebar, rerun with --dsh-cli pointing to dsh or dsh.cmd.")


def _merge_mcp_json(target_path: Path, server_key: str, py: Path, data_dir: Path, courseware_dir: str) -> None:
    target_path.parent.mkdir(parents=True, exist_ok=True)
    cfg: dict = {}
    if target_path.exists():
        try:
            cfg = json.loads(target_path.read_text(encoding="utf-8"))
        except Exception:
            cfg = {}
    cfg.setdefault("mcpServers", {})
    cfg["mcpServers"][server_key] = {
        "command": str(py),
        "args": [str(SERVER_SCRIPT)],
        "env": _build_env_dict(data_dir, courseware_dir),
    }
    target_path.write_text(json.dumps(cfg, ensure_ascii=False, indent=2), encoding="utf-8")


def install_claude(py: Path, data_dir: Path, courseware_dir: str) -> None:
    claude_cfg = Path.home() / ".claude.json"
    _merge_mcp_json(claude_cfg, "ab-study-journey", py, data_dir, courseware_dir)
    skill_dst = Path.home() / ".claude" / "skills" / "ab-study-tutor"
    skill_dst.mkdir(parents=True, exist_ok=True)
    shutil.copy2(SKILL_SRC, skill_dst / "SKILL.md")
    print(f"[ok] Updated Claude Code MCP config -> {claude_cfg}")
    print(f"[ok] Installed Claude skill -> {skill_dst / 'SKILL.md'}")


def install_cursor(py: Path, data_dir: Path, courseware_dir: str) -> None:
    cursor_cfg = Path.home() / ".cursor" / "mcp.json"
    _merge_mcp_json(cursor_cfg, "ab-study-journey", py, data_dir, courseware_dir)
    print(f"[ok] Updated Cursor MCP config -> {cursor_cfg}")


def main() -> None:
    parser = argparse.ArgumentParser(description="One-click installer for StudyJourney (阿B的学习之旅)")
    parser.add_argument(
        "--client",
        choices=["antigravity", "codex", "dsh", "claude", "cursor", "all", "web"],
        default="",
        help="Target AI client to configure",
    )
    parser.add_argument("--dir", default="", help="Optional initial local courseware folder path")
    parser.add_argument("--data-dir", default=str(DEFAULT_DATA_DIR), help="Persistent study data directory")
    parser.add_argument("--dsh-cli", default="", help="Path to the DeepSeek Harness CLI if dsh is not on PATH")
    args = parser.parse_args()

    client = args.client
    if not client:
        print("StudyJourney (阿B的学习之旅) — One-Click Installer")
        print("  1) antigravity  — Google Antigravity (Native MCP App side pane + Skill)")
        print("  2) codex        — Codex desktop plugin / CLI (MCP + Skill)")
        print("  3) dsh          — DeepSeek Harness desktop sidebar + Skill")
        print("  4) claude       — Claude Code (MCP + Skill)")
        print("  5) cursor       — Cursor IDE (MCP)")
        print("  6) all          — Configure ALL supported clients")
        print("  7) web          — Launch standalone browser Web Studio now")
        choice = input("Select client [1-7, default=1]: ").strip() or "1"
        mapping = {"1": "antigravity", "2": "codex", "3": "dsh", "4": "claude", "5": "cursor", "6": "all", "7": "web"}
        client = mapping.get(choice, choice)

    py = ensure_venv()
    data_dir = Path(args.data_dir).expanduser().resolve()
    data_dir.mkdir(parents=True, exist_ok=True)
    if args.dir:
        seed_courseware_dir(py, data_dir, args.dir)

    if client == "web":
        env = os.environ.copy()
        env.update(_build_env_dict(data_dir, args.dir))
        subprocess.run([str(py), str(WEB_BRIDGE_SCRIPT), "--daemon"], env=env, check=True)
        return

    targets = ["antigravity", "codex", "dsh", "claude", "cursor"] if client == "all" else [client]
    for t in targets:
        if t == "antigravity":
            install_antigravity(py, data_dir, args.dir)
        elif t == "codex":
            install_codex(py, data_dir, args.dir)
        elif t == "dsh":
            install_dsh(py, data_dir, args.dir, args.dsh_cli)
        elif t == "claude":
            install_claude(py, data_dir, args.dir)
        elif t == "cursor":
            install_cursor(py, data_dir, args.dir)

    print("\nDone! Enjoy StudyJourney (阿B的学习之旅).")


if __name__ == "__main__":
    main()
