<div align="center">

<img src="assets/logo.svg" width="84" height="84" alt="StudyJourney Logo" />

# 阿B的学习之旅 · StudyJourney

**AI 理工科伴学工作台 · 跨端 MCP App & 本地课件精讲系统**  
*Turn your local PDF / PPTX / DOCX / Markdown slides into an interactive AI STEM Study Studio.*

[![License: MIT](https://img.shields.io/badge/License-MIT-7C5CE0.svg)](LICENSE)
[![Python 3.10+](https://img.shields.io/badge/Python-3.10+-5B4CE2.svg)](pyproject.toml)
[![MCP Ready](https://img.shields.io/badge/MCP-Antigravity%20%7C%20Codex%20%7C%20DeepSeek%20Harness%20%7C%20Claude-916CE8.svg)](#一键接入各-ai-客户端--one-click-setup)

</div>

---

## ✨ 核心特性 / Highlights

- **📂 任意本地课件库实时挂接**：支持在界面内一键唤起系统原生文件夹选择框、粘贴路径或切换历史目录，自动将多级文件夹解析为**可折叠课程目录树**，随时一键刷新（支持 PDF / PPTX / PPT / DOCX / Markdown；完全只读，绝不改动原件）。
- **🧩 用户主动触发的 AI 循序渐进拆模块**：打开课件先纯净精读，点「**AI 智能拆模块**」后由 AI 通读大纲、按前置依赖由浅入深拆出 3–6 个模块，并自动切换为全套**模块化闯关路线图**界面（同时完整保留单页精讲）。
- **🎓 4 种自然贯通的深度讲解视角（去模板味、无口诀、细致不跳步，保留页码定位）**：
  | 模式 | 讲述侧重 | 适用场景 |
  | :--- | :--- | :--- |
  | **直觉沉浸（默认）** | 像大学名师一样一气呵成：自然建立几何/物理图像 → 逐符号零跳步推导 → 原课件例题完整演算 → 本质误区辨析与 1 道思考题 | 首次学习新章节、啃硬核公式推导 |
  | **故事脉络** | 沿着科学史与工程现实难题的演进自然展开，再无缝过渡到严密数学推导与原例题 | 概念抽象容易犯困、想理清来龙去脉 |
  | **考场通关** | 侧重题型识别信号、前提边界核验、完整采分推导、原例题拆解与条件变式分析 | 期中 / 期末冲刺提分、刷题复盘 |
  | **苏格拉底** | 不一口气灌输答案，按小步追问带你亲手推出核心结论，卡壳时给清晰思路扶梯 | 深度内化理解、告别“听懂了但不会做” |
- **🖼️ 高清看图精讲 + 框选截题**：内置 PyMuPDF 高清渲染 + Windows WPS/PowerPoint COM 与跨平台 LibreOffice PPTX 转图缓存；阅读时可直接在课件画面上拖拽框选题目，一键收入错题本。
- **🧠 艾宾浩斯遗忘曲线错题本 & Markdown+KaTeX 笔记**：`1 / 2 / 4 / 7 / 15 / 30` 天动态复习排期 + 本地纯文本 Markdown 落盘 + 番茄钟 + 考试倒计时 + 一键 ZIP 备份。
- **🌐 全客户端通用 + 本地 Web 工作台兜底**：在 **Antigravity** 中以原生侧边栏 MCP App 运行；在 **OpenAI Codex CLI / DeepSeek Harness (`dsh`) / Claude Code / Cursor** 中除一键接入全部 MCP 工具与伴学 Skill 外，还自带零依赖本地 Web 工作台（`web_bridge.py`），在浏览器里照样享受同款雾紫丝绸极光界面！

---

## 🚀 一键接入各 AI 客户端 / One-Click Setup

> 仓库已预置构建好的单文件前端 `web/dist/index.html`，普通用户**只需 Python 3.10+（无需安装 Node.js）**即可在 30 秒内完成部署。

```bash
git clone https://github.com/Byz0721/ab-study-journey.git
cd ab-study-journey
```

### 1. Google Antigravity（原生侧边栏 MCP App + 伴学 Skill）

```bash
# Windows (PowerShell)
.\install.ps1 -Client antigravity

# macOS / Linux
./install.sh --client antigravity
```

安装完成后重启或刷新 Antigravity，点击右侧边栏 `+` 选择 **「阿B的学习之旅」**，点击左上角文件夹图标选中你的本地课件目录即可开讲！

---

### 2. OpenAI Codex CLI

```bash
python install.py --client codex
```

脚本会自动执行 `codex mcp add ab-study-journey`（或写入 `~/.codex/config.toml`）并将伴学 Skill 安装到 `~/.codex/skills/ab-study-tutor/SKILL.md`。  
在 Codex 中输入 `/mcp` 确认连接成功后，即可直接说：

> 「调用 `set_courseware_directory` 挂载我的课件目录，并用直觉沉浸模式精讲第 1 讲」

如需搭配同款可视化工作台（看图翻页、框选截题、错题复习），另开终端运行：

```bash
python install.py --client web
```

---

### 3. DeepSeek Harness (`dsh`)

```bash
python install.py --client dsh
```

脚本会自动安装伴学 Skill 到 `~/.dsh/skills/ab-study-tutor/SKILL.md`，并生成开箱即用的配置：
- `configs/dsh-desktop.patch.yml`：适用于 **DeepSeek Harness Desktop**（`~/.dsh/profiles/desktop/cordis.patch.yml` 的 `mcp-manager`）
- `configs/dsh-cordis.patch.yml`：适用于 **DeepSeek Harness Web**（`@deepseek-ai/dsh-mcp-client`）
- `configs/dsh-mcp.json`：适用于社区插件 `dsh-mcp-mgr`（`.dsh/dshmm/mcp.json`）

运行 `python install.py --client web`（会自动以独立后台常驻模式启动 `http://127.0.0.1:8765`，关闭终端或 AI 命令行回合结束也不会断开）开启可视化工作台后，支持**全自动双向联动**：
- 在右侧自由翻页、切换 4 套讲解模式，然后在左侧 DSH / Codex 对话直接输入 **「拆模块」「讲当前页」「讲本模块」「出3题」**（无需复制粘贴，AI 自动通过 `get_active_study_context` 读取你右侧正在看的课件与页码）；
- AI 拆完模块、跳页或记完错题笔记后，右侧工作台将在 **1.5 秒内自动切入模块路线图 / 自动同步刷新**！

---

### 4. Claude Code / Cursor / 全客户端一键配齐

```bash
# 仅配置 Claude Code
python install.py --client claude

# 仅配置 Cursor
python install.py --client cursor

# 一次性配齐全部客户端（Antigravity + Codex + DeepSeek Harness + Claude + Cursor）
python install.py --client all
```

---

## 🛠️ 开发者构建 / Development

如果你想修改前端样式或组件（位于 `web/src/`）：

```bash
cd web
npm install
npm run build   # 输出单文件 web/dist/index.html（自动内联 JS/CSS/KaTeX，满足离线与 CSP 要求）
```

### 项目结构

```text
ab-study-journey/
├── server/
│   ├── server.py         # MCP Server（28 个工具 + ui:// MCP App 资源）
│   ├── storage.py        # SQLite + 动态多目录管理 + Markdown/PNG 持久化 + 艾宾浩斯排期
│   ├── renderer.py       # PyMuPDF 高清渲染 + WPS/PowerPoint/LibreOffice PPTX 渲染 + 模块智能取图
│   └── web_bridge.py     # 面向 Codex / DeepSeek Harness / Claude 的零依赖本地 Web 工作台桥接
├── web/                  # React + TypeScript + KaTeX + vite-plugin-singlefile 前端源码与产物
├── skills/
│   └── ab-study-tutor/
│       └── SKILL.md      # 4 模式认知科学伴学讲师 Skill
├── assets/logo.svg       # 雾紫渐变图标
├── plugin.json           # Antigravity 插件清单
├── install.py            # 跨平台、跨客户端一键安装脚本
├── install.ps1           # Windows 一键启动封装
└── install.sh            # macOS / Linux 一键启动封装
```

---

## 🔒 隐私与数据安全 / Privacy

- **100% 本地优先**：所有课件只读访问，绝不修改原始 PPT/PDF；所有学习进度、错题卡、Markdown 笔记均保存在本地 `~/.ab-study-journey/data`（可通过 `AB_STUDY_DATA_DIR` 自定义）。
- **零第三方中转**：直接复用你本地 AI 客户端（Antigravity / Codex / DeepSeek Harness / Claude）的大模型能力，无需额外配置 API Key。

---

## 📄 License

[MIT License](LICENSE)
