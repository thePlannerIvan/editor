# Editor · 文章校对

[![License: AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-2563eb)](LICENSE)
[![Node](https://img.shields.io/badge/node-%3E%3D20-339933)](https://nodejs.org)

**保留你的个人文风、只改你认同的地方：把中文三层校对直接推送到 `Planners-note`，以成对红绿修订与淡黄存疑标记内联呈现，点绿采纳（可 `Cmd+Z` 撤销）、点红保留，未点选一律保持原文。**

> 作者：阿祖不看 TVC（小红书同名）· [demyth.info](https://demyth.info) · [Lawyif@163.com](mailto:Lawyif@163.com)

---

## 一句话看懂：它帮你做什么

让普通 AI 校对长文时，最烦两件事：要么给一份冗长的清单让你对着原文人肉找位置，要么直接把你原来的语气和节奏全洗成公文腔。

**Editor** 专注领域校对方法论与个人风格记忆，交付界面直接融合进 [`Planners-note`](../../00-system/planners-note)：

```text
交来文章路径或直接粘贴文本
  → 1. 三层并行检查：字词标点 · 表达建议 · 事实存疑（只标疑不瞎改）
  → 2. 校验并推送至 Planners-note：红=原文 / 绿=修改建议（纯删除自动借邻字成对），悬停看纯文字理由，没点全保留原文
  → 3. 勾选存疑点一键回流联网查证，确认后写入建议；磁盘 .md 始终 100% 纯净，无需单独导出
```

---

## 什么时候选我 vs 选别的 Skill

| 你的情况 | 用哪个 Skill | 原因 |
| --- | --- | --- |
| 已有成稿（文章/长图文/公号文/定稿逐字稿），要查错别字、病句、事实硬伤，**且不想丢失原本语气** | **本 Skill (`editor`)** | 专注三层校对与风格记忆，严禁擅自洗稿 |
| 需要把散乱观点**重组叙事结构**、加上矛盾冲突和推进张力 | [`storytelling`](https://github.com/thePlannerIvan/storytelling) | 做叙事推力和结构重编 |
| 要生成 PPT 逐页详稿并对照原始参考文档重算指标 | [`planners-bypage`](https://github.com/thePlannerIvan/planners-bypage) | 专为幻灯片逐页文稿与配图/核查工作流设计 |

---

## 快速开始与依赖

- **本机环境**：Node.js 20+
- **必须同级存在**：[`planners-note`](https://github.com/thePlannerIvan/planners-note)（提供纯净 Markdown 编辑前端、旁路锚定队列与本地 / DSH 双宿主运行）。缺少时 `scripts/proofread.mjs` 会明确报错提示。

```text
/editor 帮我校对一下这篇写完的长文章（或粘贴内容）：
重点查错别字、中英文标点和明显语病；保留我自己的口语节奏，别往正式公文方向改；疑似数据或人名帮我标出来再决定查不查。
```

---

<details>
<summary>开发者说明：工作流文件结构与回归测试</summary>

```bash
# 检查 planners-note 依赖解析
node scripts/lib/planners-note.mjs --check

# 查看桥接 CLI 用法
node scripts/proofread.mjs --help

# 运行完整回归网：词表卫生 + 数据闸门 + Planners-note Playwright 端到端闭环
node evals/run.mjs
```

```text
editor/
├── SKILL.md                 Skill 触发规范与校对执行路线
├── GLOSSARY.md              作者视角领域词表
├── docs/adr/                架构裁决记录
├── scripts/
│   ├── proofread.mjs        校验 l1/l2/l3、推送至 Planners-note、读取摘要与待查清单
│   └── lib/planners-note.mjs  planners-note 依赖解析器
├── references/              校对方法论雷区清单 + 个人风格记忆 memory.md
└── evals/                   全链路回归网（含文档卫生检查与 Playwright 端到端测试）
```

</details>

---

## 品牌边界、开源协议与商业合作

- **许可协议**：以 [AGPL-3.0-only](LICENSE) 发布，可商业使用；修改版或通过网络提供的服务须公开对应源码。
- **署名边界**：出处与维护者保留在 [NOTICE](NOTICE) 与工具界面中，不会强行写进你的文章或最终交付稿；商标与二开规则见 [TRADEMARK.md](TRADEMARK.md)。
- **商业支持**：定制行业校对词库、企业内部审阅集成或闭源商业授权，请联系 `Lawyif@163.com` 或访问 [demyth.info](https://demyth.info)，详见 [COMMERCIAL.md](COMMERCIAL.md)。
