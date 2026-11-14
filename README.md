# Editor · 文章校对

[![License: AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-2563eb)](LICENSE)
[![Node](https://img.shields.io/badge/node-%3E%3D20-339933)](https://nodejs.org)

**保留你的个人文风、只改该改的地方：把三层 AI 校对建议直接内联放进整篇可编辑文章里，点绿同意、点红驳回，没点的默认按修改输出干净终稿。**

> 作者：阿祖不看 TVC（小红书同名）· [demyth.info](https://demyth.info) · [Lawyif@163.com](mailto:Lawyif@163.com)

---

## 一句话看懂：它帮你做什么

让普通 AI 帮你校对长文时，最烦两件事：要么给一份冗长的修改清单让你对着原文逐行人肉找，要么直接“热心帮你重写一整段”，把你原来的语气、口癖和节奏全洗成公文腔。

**Editor** 把校对拆成“AI 分层体检 → 你在一个网页里批阅正文 → 条件联网核对存疑事实”：

```text
交来文章路径或直接粘贴文本
  → 1. 三层并行检查：L1 错别字/标点（默认改） · L2 表达病句（轻提醒不改文风） · L3 数据/人名/引文（只标疑不乱猜）
  → 2. 打开全文可编辑修订页：红=原文 / 绿=建议，想自己改的段落直接当场打字重写
  → 3. 提交后按你勾选的存疑点逐条联网核查出处，二次确认后再写入最终干净版 + 校对摘要
```

---

## 修订页怎么用（10 秒上手）

- **绿 = 修改后**：点绿同意这条修改，红字删掉，绿字变回正常正文继续写。
- **红 = 修改前**：点红否决建议，保留你原汁原味的说法（还会静默学习你的风格偏好，避免下次再挑同一类刺）。
- **没点的默认接受**：只有明显标成低把握的「疑似」项才默认保留原文，其余省心一键合并。
- **任意段落都能直接打字编辑**：哪怕 AI 没标注的地方，点击就能手改；左侧带改动目录，顶部支持撤销与自动存草稿。

---

## 什么时候选我 vs 选别的 Skill

| 你的情况 | 用哪个 Skill | 原因 |
| --- | --- | --- |
| 已有成稿（文章/长图文/公号文/定稿逐字稿），要查错别字、病句、事实硬伤，**且不想丢失原本语气** | **本 Skill (`editor`)** | 专注三层校对，严禁擅自洗稿 |
| 需要把散乱观点**重组叙事结构**、加上矛盾冲突和推进张力 | [`storytelling`](https://github.com/thePlannerIvan/storytelling) | 做叙事推力和结构重编 |
| 从主题或资料开始做一条短视频的**选题、口播稿与画面拆分** | [`video-idea-system`](https://github.com/thePlannerIvan/video-idea-system) | 管视频创意、念稿节奏和内容契约 |
| 要生成 PPT 逐页详稿并对照原始参考文档重算指标 | [`planners-bypage`](https://github.com/thePlannerIvan/planners-bypage) | 专为幻灯片逐页文稿与配图/核查工作流设计 |

---

## 快速开始与安装

### 1. DSH 用户（推荐）

通过 [Planners Form](https://github.com/thePlannerIvan/planners-form) 在 DSH 设置里勾选 `editor` 一键安装（会同步装好依赖的 `planners-review-core`）。

### 2. Codex / Claude Code 用户

同时安装本 Skill 与审阅公共件 `planners-review-core`（平铺在同一 skills 目录下）：

```bash
npx skills add https://github.com/thePlannerIvan/editor --skill editor
npx skills add https://github.com/thePlannerIvan/planners-review-core --skill planners-review-core
```

### 3. 直接这样开始（示例指令）

```text
/editor 帮我校对一下这篇写完的长文章（或粘贴内容）：
重点查错别字、中英文标点和明显语病；保留我自己的口语节奏，别往正式公文方向改；疑似数据或人名帮我标出来再决定查不查。
```

### 运行时依赖

- **本机环境**：Node.js 20+ 与 Python 3（页面渲染需用公共件内联 DSH 视觉令牌）。
- **必须同级存在**：[`planners-review-core`](https://github.com/thePlannerIvan/planners-review-core)（提供审阅页桥接、本地浏览器回退宿主与 DSH 令牌）。缺少时生成器会明确报错并列出候选搜索路径，**不会静默跳过或降解体验**。

---

<details>
<summary>开发者说明：工作流文件结构、公共件解析检查与回归测试（普通用户可忽略）</summary>

### 验证工具链

```bash
# 检查 planners-review-core 公共件解析是否命中
node scripts/lib/review-core.mjs --check

# 完整回归网：起无插件宿主、模拟 POST 草稿与反馈、检验反例（锚点重叠/缺失注入点报错）
node evals/run.mjs
```

### 目录结构

```text
editor/
├── SKILL.md                 Skill 触发规范与 5 步校对工作流
├── assets/review-page.*     单文件修订页模板、DSH 令牌样式与全文内联编辑交互
├── scripts/
│   ├── build-review-page.mjs 数据锚定、区间防重叠校验、DSH 令牌内联与 surface 校验入口
│   └── lib/review-core.mjs   公共件 planners-review-core 查找器
├── references/              校对方法论雷区清单 + 用户口癖/风格持久化 memory.md
└── evals/run.mjs            全链路回归网
```

</details>

---

## 品牌边界、开源协议与商业合作

- **许可协议**：以 [AGPL-3.0-only](LICENSE) 发布，可商业使用；修改版或通过网络提供的服务须公开对应源码。
- **署名边界**：出处与维护者保留在 [NOTICE](NOTICE) 与审阅过程界面中，不会强行写进你的文章或最终交付稿；商标与二开规则见 [TRADEMARK.md](TRADEMARK.md)。
- **商业支持**：定制行业校对词库、企业内部审阅集成或闭源商业授权，请联系 `Lawyif@163.com` 或访问 [demyth.info](https://demyth.info)，详见 [COMMERCIAL.md](COMMERCIAL.md)。

## 相关项目

- [Planners Review Core](https://github.com/thePlannerIvan/planners-review-core) —— 审阅页桥接与无插件本地宿主
- [Planners Form](https://github.com/thePlannerIvan/planners-form) —— 一键安装与同步管理整套工作台 Skill
