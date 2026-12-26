<div align="center">
  <img src="./plugin/assets/logo.svg" width="88" height="88" alt="语镜 · Prompt Lens Logo" />
  <h1>语镜 · Prompt Lens</h1>
  <p><strong>把黑盒扩写变成可视化透镜，让专业术语变成触手可及的选择题。</strong></p>
  <p>
    <img src="https://img.shields.io/badge/MCP%20App-Antigravity-2563EB?style=flat-square" alt="Antigravity MCP App" />
    <img src="https://img.shields.io/badge/Companion-Antigravity%20%26%20Codex-7C3AED?style=flat-square" alt="Antigravity and Codex Companion" />
    <img src="https://img.shields.io/badge/Node.js-%3E%3D20-059669?style=flat-square" alt="Node.js >= 20" />
    <img src="https://img.shields.io/badge/License-MIT-64748B?style=flat-square" alt="MIT License" />
  </p>
</div>

---

## 效果演示

<div align="center">
  <a href="https://github.com/84cxgzndgj-a11y/prompt-lens/releases/tag/v0.1.0">
    <img src="./docs/promo-cover.jpg" width="760" alt="语镜 · Prompt Lens 60 秒官方宣传片（1080p 60fps 含原创配乐）" />
  </a>
  <p>
    <a href="https://github.com/84cxgzndgj-a11y/prompt-lens/releases/download/v0.1.0/prompt-lens-launch-60s.mp4"><strong>🎬 下载 60 秒官方宣传片（1080p 60fps 含配乐）</strong></a>
    &nbsp;·&nbsp;
    <a href="https://github.com/84cxgzndgj-a11y/prompt-lens/releases/download/v0.1.0/prompt-lens-preview-6s.mp4">⚡ 6 秒核心交互预览</a>
    &nbsp;·&nbsp;
    <a href="https://github.com/84cxgzndgj-a11y/prompt-lens/releases/tag/v0.1.0">📦 Release 发布页</a>
  </p>
</div>

<div align="center">
  <img src="./docs/demo-liquid-glass.gif" width="760" alt="语镜 · 液态玻璃展开、术语替换与一致性润色演示" />
  <p><em>Antigravity 伴随演示：<code>Alt+E</code> 捕获草稿 → 液态玻璃连续拉伸展开 → 点选替换术语 → 手动一致性润色 → 一键回填输入框</em></p>
</div>

---

## 为什么做「语镜」？

AI 时代，写提示词的能力直接拉开了产出质量的差距。但把“专业词”背下来门槛很高，而不少工具后台的“黑盒扩写”又常常不可控。

**语镜（Prompt Lens）** 的核心思路很简单：

> **用户输入短句 → AI 扩写并用语义色块标出“高杠杆专业术语” → 点击色块从菜单切换同维度表达（或自行输入）→ 一键回填 / 发送给宿主 Agent。**

它既是你的**专业能力外挂**，也是顺带帮你学会专业术语的**可视化透镜**——悬停看一眼白话释义，点两次就懂了。

---

## 核心特性

### 1. 双端形态，一套内核
- **Antigravity 原生 MCP App 插件**（`aux_pane` 侧边面板 + `global` 侧栏）：零外部依赖单文件 HTML，遵循宿主明暗主题与 CSP 规范，支持 **挂载上下文胶囊**（`updateModelContext`）与 **直接发送到对话**（`sendMessage`）。
- **Windows 液态玻璃桌面伴随端（已原生支持 Antigravity & Codex）**（Electron + 原生 C# Win32 桥）：无需安装宿主内部插件，自动停靠在 **Antigravity、Codex、ChatGPT、Cursor、VS Code** 原生输入框右下角（多屏 DPI 自动适配），支持 `Alt+E` 热键接管、一键回填与切换窗口自动清空。

### 2. Apple Liquid Glass 动效质感
- 单一连续玻璃容器：胶囊 → 工作台使用**非对称变速弹簧**连续液态拉伸（展开时宽度先弹射、高度粘稠滞后拉起；收起时反向吸附）。
- 四层光学材质：深折射毛玻璃 + 凸面弯月面高光 + `118°` 各向异性拉丝纹理 + 菲涅尔棱镜色散边框 + 跟随光标高光（零 React 重渲染）。
- 每次展开/收起/扩写撑高时触发**斜向变速拉丝扫光**与**边框液态彗星光弧**；扩写/润色期间外沿流转彩色光环。
- 术语替换菜单自带 macOS 风格**滑动悬停高亮胶囊**，改词后色块触发拉丝高光脉冲并平滑重排上下文。

### 3. 极速低打扰工作流
- **`Alt+E` 热键接管与收起**：在宿主输入框敲完短句按 `Alt+E`，自动高速捕获草稿（合并单次 Win32 `capture-fg` 往返 + `4ms` 轮询，自动保护原剪贴板）并扩写标注；再按一次 `Alt+E` 立即收起。
- **常驻三态「一致性润色」条**：**始终开启**（改词后自动微调衔接语）/ **手动**（点击「立即润色」）/ **关闭**（仅做精确局部替换）——任何状态下都严格锁死你已选定的术语色块。
- **切换自动清空**：检测到焦点切换到另一个 Agent 窗口或同一窗口切换到新会话时，自动清空输入框与旧结果（可在系统托盘随时开关）。
- **失焦自动收起**：展开后点击浮窗外部任何位置，平滑收起成胶囊，绝不抢回焦点。

### 4. 两阶段加载 + 双引擎
- **内置离线 Demo 引擎**：无需 API Key 开箱即用，自带生图、编程架构与仪表盘预设词库。
- **Live LLM 引擎**：支持 **OpenAI 兼容 API**（OpenAI / DeepSeek / OpenRouter / Ollama 等预设）与 **Google Gemini API**；两阶段加载 + 本地 `term_cache.json` 缓存，高频术语秒开；API 异常时自动提示并优雅回退。

---

## 典型示例

**生图场景** —— 输入：`生成图片：白袍大侠，头戴斗笠，在竹林中舞剑，有竹叶落下`
- 扩写并标注出：`[丁达尔效应碎光]`、`[轮廓光]`、`[次表面散射]`、`[伦勃朗式布光]`、`[低机位广角构图]`、`[动态模糊残影]`、`[电影级胶片颗粒]`
- 点击 `[伦勃朗式布光]`，即可在 **蝴蝶光 / 分割光 / 环形光 / 高调柔光 / 低调硬光 / 青橙双色布光** 间切换，或自行输入任意表达。

**编程场景（Codex 伴随 + 自动一致性润色）** —— 输入：`帮我做一个用户登录注册接口`
- 扩写并标注出：`[JWT 双 Token 鉴权]`、`[Argon2id 密码哈希]`、`[滑动窗口限流]`、`[Zod 入参校验]`、`[统一错误码规范]`
- 点击任意色块即可切换技术选型（如 Session Cookie / Passkey / bcrypt / 令牌桶 / Valibot / RFC 9457）。开启「始终开启」后，将 `JWT 双 Token 鉴权` 切换为 `Passkey / WebAuthn 无密码登录`，衔接语会自动微调为「并兼容可选的」。

<div align="center">
  <img src="./docs/demo-coding.gif" width="760" alt="语镜 · Codex 伴随编程架构与自动一致性润色演示" />
</div>

---

## 快捷键与交互速查

| 操作 | 效果 |
| :--- | :--- |
| **`Alt+E`** | 捕获当前输入框草稿并展开扩写；已展开时再按收起成胶囊 |
| **`Alt+P`** | 展开 / 收起悬浮工作台 |
| **`Ctrl+Enter`** | 输入时扩写标注；已有结果时直接填入/替换回原输入框 |
| **`Ctrl+Shift+Enter`** | 已有结果时强制重新扩写 |
| **`Esc`** / 点击浮窗外部 | 收起菜单或平滑收起为右下角胶囊 |
| **拖动胶囊 / 顶部栏** | 自由调整停靠偏移（自动记忆） |
| **双击胶囊 / 顶部栏** | 恢复默认右下角停靠位置 |
| **`↑` / `↓` / `Enter`** | 术语弹出菜单内键盘选择 |

---

## 快速开始

### 环境要求
- **Node.js ≥ 20**（推荐 22+）
- **Windows 10 / 11**（桌面伴随端的 Win32 桥使用系统自带 `csc.exe` 编译，无需安装 Rust 或 Visual Studio）

> **Windows PowerShell 提示**：若系统执行策略阻止直接运行 `npm.ps1` / `npx.ps1`，请使用 `npm.cmd` / `npx.cmd`。

### 1. 安装依赖
```bash
git clone https://github.com/84cxgzndgj-a11y/prompt-lens.git
cd prompt-lens
npm install
```

### 2. 构建并安装 Antigravity 插件
```bash
npm run build
npm run deploy
npm run test:smoke
```
部署完成后重启或刷新 Antigravity，即可在右侧辅助面板 **`+`** 菜单或左侧边栏看到 **语镜 · Prompt Lens**（也可直接对 Agent 说“打开语镜”）。

### 3. 构建并启动 Windows 桌面伴随端
```bash
npm run build:companion
npm run test:companion
```
启动方式（任选其一）：
- 双击 `scripts/launch-companion.vbs`（无黑框后台启动，推荐）
- 或双击 `scripts/start-companion.cmd`
- 或运行 `npm run start:companion`

> 如果通过 `npm install` 时 Electron 未执行 postinstall 脚本，可手动运行一次 `node node_modules/electron/install.js` 下载 Electron 运行时。

---

## 配置真实大模型 API

点击面板右上角 **齿轮图标**：
1. 运行模式选 **自动** 或 **强制 Live LLM API**；
2. 选择快捷预设（OpenAI / DeepSeek / OpenRouter / Gemini / Ollama）或填写自定义 `Base URL` 与模型名；
3. 填入 `API Key` → **测试连接** → **保存设置**。

**隐私说明**：API Key 仅保存在本机数据目录（MCP 插件：`${PLUGIN_DATA}/settings.json`；桌面端：`~/.prompt-lens/settings.json`），不会发送给宿主对话模型，返回前端前强制脱敏。

---

## 目录结构

```text
prompt-lens/
├── plugin/                     # Antigravity 插件清单、图标与 Skill
│   ├── plugin.json
│   ├── mcp_config.json
│   ├── assets/logo.svg
│   └── skills/prompt-lens/SKILL.md
├── src/
│   ├── shared/types.ts         # 双端共享数据契约
│   ├── server/                 # MCP Server、离线 Demo 引擎、LLM 引擎、本地存储与缓存
│   ├── ui/                     # 共享 React 工作台、PromptCanvas、TermPopover、SettingsDrawer
│   └── desktop/                # Electron 主进程、Preload、Win32 原生桥与 Liquid Glass 渲染层
├── scripts/                    # 构建 Win32 桥、部署插件、冒烟测试、无黑框启动脚本
└── README.md
```

---

## Roadmap
- [x] Antigravity MCP App 原生侧栏与全局视图插件
- [x] **Antigravity & Codex 等多 Agent 桌面液态玻璃伴随端支持**（自动跟位停靠 Antigravity / Codex / ChatGPT / Cursor / VS Code）
- [x] `Alt+E` 热键接管、自动回填与三态「一致性润色」
- [x] 切换窗口/会话自动清空、点击外部自动收起
- [ ] Codex 内部原生侧栏插件形态（可选；当前桌面液态玻璃伴随端已完整支持 Codex）
- [ ] 自定义术语词库与常用提示词历史
- [ ] macOS 桌面伴随端支持

## License

[MIT](./LICENSE)
