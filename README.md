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
- **📚 批量复习与草稿自动保存**：同时勾选多份课件或整个文件夹，填写复习要求和讲解模式，一键发到 Codex 或 DSH 聊天。两端可继续同一份本地草稿。
- **🌐 多客户端工作台**：可在 Antigravity、Codex 桌面版和 DeepSeek Harness 桌面版的聊天侧栏打开。仅用命令行时，也可通过 `web_bridge.py` 打开同款本地工作台。

---

## 🚀 一键接入各 AI 客户端 / One-Click Setup

> 安装需要 Python 3.10+ 和你要使用的 AI 客户端。仓库已附带构建好的工作台，直接使用时无需安装 Node.js。桌面内嵌和一键发送已在 Windows 上实测。

```bash
git clone https://github.com/Byz0721/ab-study-journey.git
cd ab-study-journey
```

已经克隆过仓库时，在原目录运行 `git pull --ff-only`，再执行对应的安装命令。两端使用同一个数据目录时，可以继续使用原有进度、笔记、错题和草稿。若此前指定过 `--data-dir`，升级时请继续传入同一路径。

### 1. Google Antigravity（原生侧边栏 MCP App + 伴学 Skill）

```bash
# Windows (PowerShell)
.\install.ps1 -Client antigravity

# macOS / Linux
./install.sh --client antigravity
```

安装完成后重启或刷新 Antigravity，点击右侧边栏 `+` 选择 **「阿B的学习之旅」**，点击左上角文件夹图标选中你的本地课件目录即可开讲！

---

### 2. Codex 桌面版与 CLI

桌面内嵌需要支持本地插件和 MCP Apps 的 Codex。确认终端能运行 `codex --version`，然后安装。

```bash
python install.py --client codex
```

1. 在 Codex 桌面版新建聊天，展开右侧面板，点 `+`，选择 **阿B的学习之旅**。如果没看到快捷入口，点「打开」旁的 `…`。
2. 点击工作台「课程目录」旁的文件夹图标，选择存放本地课件的目录。
3. 点「精讲本页」「出 3 题」或「AI 智能拆模块」，带有当前课件信息的指令会直接发到左侧聊天。

已打开的标签页可能继续显示旧版。关闭工作台标签页再打开。若插件入口仍未出现，重启 Codex 后新建聊天。若之前通过 `codex mcp add` 安装过同名独立 MCP，且升级后出现重复注册，可先用 `codex mcp remove ab-study-journey` 移除旧的独立注册，再重跑安装器。

仅用命令行时，可直接输入「讲当前页」或「用考场通关复习当前模块」，由伴学 Skill 读取工作台位置。要打开独立网页，可另开终端运行下面的命令。

```bash
python install.py --client web
```

---

### 3. DeepSeek Harness (`dsh`)

桌面内嵌已在 Windows 版 DeepSeek Harness 0.2.2 验证。安装前先确认 `dsh` 命令可用。

```bash
python install.py --client dsh
```

如果 Windows 桌面版的 `dsh` 没有加入 PATH，把下面示例的盘符和目录换成实际安装位置。

```powershell
python install.py --client dsh --dsh-cli "C:\DeepSeek Harness\resources\runtime\cli\bin\dsh.cmd"
```

安装完成后，在 DSH 聊天里打开右侧栏，从 `+` 或「开始」页选择 **阿B的学习之旅**。单页精讲、批量复习和出题会直接发到面板所属的聊天。已在运行的 DSH 如果还没显示入口，可重启客户端。

需要配图时，DSH 可以引用原课件页图，或在工作台顶部的「示意图」里显示 Mermaid 关系图和本地绘制的函数或数据图。比如输入「用关系图串起定义和定理」，或「用给定数据画趋势图」。本地绘图无需接入额外的图像生成服务。

DSH Web、社区 MCP 管理器和旧版桌面环境可分别参考安装器在 `configs/` 中生成的 `dsh-cordis.patch.yml`、`dsh-mcp.json` 和 `dsh-desktop.patch.yml`。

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

## 批量复习与草稿

1. 在工作台「课程目录」点 **批量选择**，可勾选单份课件、文件夹或整门课程。勾选文件夹会包含子目录，重复选中的文件只算一次。
2. 点 **下一步**，核对清单，输入要求并选择讲解模式。比如「梳理这几份课件之间的知识联系，再出三道综合题」。
3. 点 **发送到左侧聊天**。所选课件、要求和讲解模式会一起提交。

工作台按课件库自动保存草稿。看到「草稿已保存」后，关闭面板或切换客户端都可通过「继续草稿」恢复。Codex 和 DSH 默认使用同一个本地数据目录。发送成功后清除草稿，发送失败时保留。复习结果留在聊天里，可按需存为笔记。

## 🛠️ 开发者构建 / Development

如果你想修改前端样式或组件（位于 `web/src/`）：

```bash
cd web
npm ci
npm run build   # 输出单文件 web/dist/index.html（自动内联 JS/CSS/KaTeX，满足离线与 CSP 要求）
```

### 项目结构

```text
ab-study-journey/
├── server/
│   ├── server.py         # MCP 工具与工作台资源
│   ├── storage.py        # SQLite 草稿、学习进度与其他学习数据
│   ├── renderer.py       # PyMuPDF 高清渲染 + WPS/PowerPoint/LibreOffice PPTX 渲染 + 模块智能取图
│   └── web_bridge.py     # 独立本地 Web 工作台
├── integrations/        # Codex 插件清单与 DSH 桌面插件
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

- 课件按只读方式访问。草稿、学习进度、错题和笔记默认保存在本机 `~/.ab-study-journey/data`，可用安装参数 `--data-dir` 自定义。
- 点击发送后，操作要求和课件清单会进入所选客户端的聊天。模型读取课件时，参与回答的内容由该客户端按其模型服务配置处理。工作台无需额外配置模型 API Key。

---

## 📄 License

[MIT License](LICENSE)
