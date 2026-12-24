# <img src="assets/planners-note.svg" width="32" height="32" alt="" /> Editor · 文章校对

[![License: AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-2563eb)](LICENSE)
[![Node](https://img.shields.io/badge/node-%3E%3D20-339933)](https://nodejs.org)

**保留你的个人文风、只改你认同的地方：把中文错别字、表达润色和事实存疑三层校对结果，直接推送到所见即所得编辑器里以红绿修订和淡黄标记呈现——点绿采纳、点红保留，未点选一律不动原文。**

> [Planner’s Desk](https://demyth.info/skills/) · 作者：阿祖不看 TVC（小红书同名）· [demyth.info](https://demyth.info) · [Lawyif@163.com](mailto:Lawyif@163.com)

---

<p align="center">
  <a href="https://demyth.info/skills/#editor" title="在 Planner's Desk 展厅查看完整说明与安装">
    <img src="https://demyth.info/skills/media/editor-preview-v4.webp" alt="Editor 产品交互演示：逐句精校，保留你的个人文风" width="100%" />
  </a>
</p>

<p align="center">
  <em>逐句精校，保留你的个人文风：三层校对 · 点绿采纳 · 未点留原文 · <a href="https://demyth.info/skills/#editor">在 Planner's Desk 展厅查看完整说明与安装 ↗</a></em>
</p>

<p align="center">
  <img src="assets/showcase/editor-proofread.png" alt="Editor 三层中文校对实景：字词纠错、无遮挡理由浮卡与淡黄存疑标记" width="100%" />
</p>

<p align="center">
  <em>字词错别字、表达建议浮卡与淡黄存疑标记内联呈现，未点选一律保留原文</em>
</p>

## 一句话看懂：它帮你做什么

让普通 AI 校对长文时，最烦两件事：要么吐一份长清单让你对着原文人肉找位置，要么直接把你原本犀利、口语化的节奏全洗成“值得注意的是 / 综上所述”的公文腔。

**Editor** 把出版级中文校对规则和个人风格记忆融进实时编辑界面：

```text
交来文章路径或直接粘贴文本
  → 1. 三层并行检查：字词标点 · 表达建议 · 事实存疑（只标疑、绝不擅自改写事实）
  → 2. 推送至 Planners-note 所见即所得编辑器：红=原文 / 绿=修订建议，悬停看理由，没点一律保留原文
  → 3. 勾选淡黄存疑标记一键回流联网查证，确认后才推送修订建议；磁盘原稿始终保持纯净文档、无锚点
```

- **默认保留原文**：每一处修改都需要你主动点选采纳（支持 `Cmd+Z` 撤销），绝不偷偷替换你的文字。
- **越用越懂你的文风**：对于你反复驳回的“改法建议”，可按需沉淀进风格记忆库，下次自动避让你的个人习惯。

---

## 什么时候选我 vs 选别的 Skill

| 你的当下需求 | 用哪个 Skill | 分工 |
| --- | --- | --- |
| 已有中文成稿（公众号长文 / 评论 / 逐字稿），要查错别字、病句和可疑事实，**且不想丢失原本语气** | **本 Skill (`editor`)** | 专注三层校对与个人风格记忆，严禁擅自洗稿 |
| 需要把散乱观点**重组叙事结构**、加上预期落差与推进张力 | [`storytelling`](https://github.com/thePlannerIvan/storytelling) | 做宏观叙事推力和结构重编 |
| 只想直接打开编辑器自己手改 Markdown、划词批注，不需要三层校对流 | [`planners-note`](https://github.com/thePlannerIvan/planners-note) | 通用纯净 Markdown 协作编辑器内核 |
| 要生成 PPT 逐页详稿并对照原始参考文档重算指标 | [`planners-bypage`](https://github.com/thePlannerIvan/planners-bypage) | 专为幻灯片逐页文稿与配图/核查工作流设计 |

---

## 30 秒上手与安装

### 方式一：通用 Agent 平台（Claude Code / Codex / Antigravity / Cursor，零插件本地浏览器即用）

**安装提示词（直接发给你的 Agent）**：

```text
请帮我安装 editor Skill 及它依赖的纯净编辑器：使用 npx skills add 依次安装 https://github.com/thePlannerIvan/planners-note 和 https://github.com/thePlannerIvan/editor。
```

或自己手动在终端运行以下命令（需 Node.js 20+）：

```bash
npx skills add https://github.com/thePlannerIvan/planners-note --skill planners-note -y
npx skills add https://github.com/thePlannerIvan/editor --skill editor -y
```

*(提示：若需启用 `planners-note` 的 DSH 侧栏挂载，按 `planners-note` 说明配套安装其审阅通信底座即可；在通用本地浏览器环境下直接可用。)*

### 方式二：DSH（DeepSeek Harness 桌面端）用户（可选增强：原生右侧栏体验）

如果你使用 DeepSeek Harness（DSH），可以通过一键安装器 [Planners Form](https://github.com/thePlannerIvan/planners-form) 在设置页勾选安装 `editor`（自动一并勾选 `planners-note`），并配合 [DSH Review Dock](https://github.com/thePlannerIvan/dsh-review-dock) 获得原生右侧栏审阅体验；没有 DSH 也不影响任何功能，所有校对界面会自动在本地浏览器打开。

### 装完怎么对 AI 开口？（直接复制）

```text
用 $editor 帮我校对当前目录下的 article.md：
重点查错别字、中英文标点和明显语病；保留我自己的口语节奏，别往正式公文方向改；疑似数据或人名帮我标成存疑待查再决定。
```

---

<details>
<summary>开发者说明：CLI、架构细节、目录结构与测试（普通用户可忽略）</summary>

### 依赖解析与命令行桥接（`scripts/proofread.mjs`）

- 依赖解析器 `scripts/lib/planners-note.mjs` 依次查找 `$PLANNERS_NOTE_HOME`、`$PLANNERS_MODULES_HOME/planners-note`、祖先平铺兄弟/分类目录及各运行时用户 Skill 目录（只解析、不自动克隆），并仅通过 `Planners-note` 公开 ESM API 入口（`scripts/api.mjs`）交互。

```bash
# 检查 planners-note 依赖解析
node scripts/lib/planners-note.mjs --check

# 查看桥接 CLI 用法
node scripts/proofread.mjs --help

# 校验 l1/l2/l3 并推送至 Planners-note 旁路队列
node scripts/proofread.mjs push --data suggestions.json

# 读取采纳统计（含查证补推建议与已消标存疑）及已勾选待联网核查的存疑清单
node scripts/proofread.mjs summary path/to/article.md
node scripts/proofread.mjs status path/to/article.md
node scripts/proofread.mjs verify-list path/to/article.md
```

### 目录结构

```text
editor/
├── SKILL.md                           # 触发规范与三层校对流程
├── GLOSSARY.md                        # 作者视角领域词表
├── docs/adr/                          # 架构裁决记录
├── scripts/
│   ├── proofread.mjs                  # 校验 l1/l2/l3、推送至 Planners-note、读取摘要与待查清单
│   └── lib/planners-note.mjs          # planners-note 依赖解析器
├── references/                        # 校对方法论雷区清单 + 个人风格记忆 memory.md
└── evals/                             # 文档卫生检查与 Playwright 端到端测试
```

### 回归测试

```bash
node evals/run.mjs
```

</details>

---

## 品牌边界、开源协议与商业合作

- **许可协议**：以 [AGPL-3.0-only](LICENSE) 发布，可商业使用；修改版或通过网络提供的服务须公开对应源码。
- **署名边界**：出处与维护者保留在 [NOTICE](NOTICE) 与工具界面中，不会强行写进你的文章或最终交付稿；商标与二开规则见 [TRADEMARK.md](TRADEMARK.md)。
- **商业支持**：定制行业校对词库、企业内部审阅集成或闭源商业授权，请联系 `Lawyif@163.com` 或访问 [demyth.info](https://demyth.info)，详见 [COMMERCIAL.md](COMMERCIAL.md)。

## 相关项目

- [Planners Note](https://github.com/thePlannerIvan/planners-note) —— 承载本 Skill 红绿修订与存疑标记的纯净 Markdown 编辑器
- [Storytelling](https://github.com/thePlannerIvan/storytelling) —— 叙事推进与结构张力重构
- [Planners Bypage](https://github.com/thePlannerIvan/planners-bypage) —— 逐页 PPT 文案与独立事实核查

## English Summary

Editor performs three-layer Chinese proofreading (typos/punctuation, expression polish, and fact flagging) while strictly preserving the author's personal voice. Suggestions are pushed to Planners-note as click-to-accept red/green diffs and yellow verification flags, keeping `.md` files on disk completely clean.
