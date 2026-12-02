---
name: editor
description: 分层校对中文文章，并生成极简稿纸修订页：修订项以红（原文）/绿（修改建议）内联在正文里，点绿采纳、点红保留，未点选的建议默认保留原文；悬停显示纯文字理由浮卡，正文其余部分直接可编辑，提交后由确定性工具导出干净版。触发：/editor、检查一下这篇文章、校对一下、校稿、校对这篇文章。
---

> 来源：阿祖不看 TVC · [demyth.info](https://demyth.info) · `Lawyif@163.com`。保留 Skill 的来源识别；最终客户交付物的署名按项目约定处理。

# 文章校对

分层校对中文文章：不改原意、不洗风格、不懂的事实标为存疑而非瞎改。术语与裁决见 [GLOSSARY.md](GLOSSARY.md)、[ADR-0001](docs/adr/0001-opt-in-inline-revisions.md) 与 [ADR-0002](docs/adr/0002-in-place-clean-export-and-reviews-dir.md)。

## 目标与完成判据（OKR）

- **目标**：把三层校对建议以成对红绿修订与事实存疑的形式内联进极简可编辑稿纸页；未点选的修改一律保留原文，确认后输出结构零破坏的干净版。
- **边界**：只做校对与事实存疑提示；不帮作者洗稿润色、不做叙事结构重构（归 `storytelling`），也不管逐页幻灯片文案（归 `planners-bypage`）。
- **完成判据**：审阅页通过 `planners-review-core` 校验且无工程黑话；提交后按需完成勾选项查证，经导出工具校验通过并写出干净版与摘要。

## 工具清单（Tools）

| 工具 | 用途与调用时机 |
| --- | --- |
| `scripts/build-review-page.mjs` | 根据 `review-data.json` 与原稿生成单文件审阅页与 `review-surface.json`；自动借邻字配对、清洗行号、拒收已废除字段并校验合规。参数见 `--help`。 |
| `scripts/export-clean.mjs` | 提交后消费 `review-feedback.json`，校验无残留标记与原稿结构完整性后原子写出干净版，并在 stdout 输出摘要与富集后的待查清单。参数见 `--help`。 |
| `planners-review-core/scripts/serve-review.mjs` | 无 DSH 插件时启动本地审阅宿主；有 DSH 时把 `surface` 路径交给 `review_open`。 |

## 执行路线（Playbook）

```text
读入原稿 → 三层并行检查 → 写 review-data.json → 生成并打开审阅页
  → 用户点绿采纳 / 点红保留 / 手改正文 / 勾选存疑 → 提交
  → 读 review-feedback.json → (有勾选项先查证并二次确认) → export-clean 写干净版 + 摘要
```

### Step 0: 读入原稿

- 提供文件路径：读取全文，记录源绝对路径。
- 直接粘贴文本：先存为临时 `.md` 文件再记录该路径。

### Step 1: 三层并行检查

同时对原稿执行三层检查（详细雷区见 [references/proofreading-methodology.md](references/proofreading-methodology.md)，个人避让习惯先读 [references/memory.md](references/memory.md)）：

1. **字词标点（`l1`）**：错别字、同音形近字、漏字、的/地/得误用、中英文标点混用、多余空白、书名号/引号配对。只报确定机械错误，没把握不硬改。
2. **表达建议（`l2`）**：成分残缺、搭配不当、关联词错配、语义重复、逻辑断层。`severity` 取 `high|medium|low`，附简明修改理由（`note`）；已知个人风格习惯自动跳过。
3. **事实存疑（`l3`）**：数据、品牌名/拼写、人名头衔、时间线、书名引文、专业术语、前后矛盾与反常识表述。**只标存疑与查证方向，不自动联网瞎改**。

### Step 2: 锚定数据并打开审阅页

1. 在 `<原稿同目录>/_reviews/<文章名>-校对确认/review-data.json` 写入检查结果：
   - `article`：`{ title, source }`（`clean` 可选；默认原地覆写 `source`，导出前自动把原稿备份为同审阅目录下的 `source.orig<扩展名>`）。
   - `before` / `after`（`l1`/`l2`）与 `context`（`l3`）必须是原稿里的**字面文本**（不含块级前缀 `#`/`>`/`-`、不跨段），默认全篇唯一；重复出现用 `"all": true` 或 `"nth": 0`。
   - **不要**写 `default` 字段（统一默认保留原文）。
   - `l1`/`l2` 修订区间不能重叠；`l3` 之间不能重叠。生成器报锚点找不到、多义或重叠时直接修数据再重跑。
2. 运行生成器并检查返回 `validator: "合规：0 个警告"`：
   ```bash
   node "<本 Skill>/scripts/build-review-page.mjs" --data "<审阅目录>/review-data.json" --review-dir "<审阅目录>" --project-root ../..
   ```
3. 打开审阅页：有 DSH 调 `review_open` 传入 `surface` 路径；无 DSH 用本地宿主 `serve-review.mjs` 拉起并等待用户回到对话告知「已完成」。

### Step 3: 查证存疑与导出干净版

用户提交后，先读取 `review-feedback.json`（`contract: "editor-decisions/3"`）：

- 若 `l3_find` **为空**：直接运行导出工具生成干净版，并按工具返回的统计向用户输出摘要：
  ```bash
  node "<本 Skill>/scripts/export-clean.mjs" --feedback "<审阅目录>/review-feedback.json"
  ```
- 若 `l3_find` **非空**：先跑 `--dry-run` 拿到富集后的 `l3_items`（含上下文、存疑原因与核查方向），逐条联网搜索验证（优先一手来源），把 `{原文, 查证结论(确认有误/确认正确/无法确定), 来源链接, 建议修改}` 交回对话由用户确认后再更新并运行 `export-clean.mjs` 落盘，禁止跳过确认直接覆写用户正文。

```markdown
## 校对摘要
- 采纳建议：X 处（已点绿）
- 保留原文：Y 处（点红驳回 M 处，未点保留 N 处）
- 人工手改：Z 处
- 事实核查：W 处修改，V 处确认无误，U 处无法确定
```

### Step 4: 轻量风格记忆

仅当本次出现**明确点红驳回的重复表达偏好**或**反复手改的同一替换模式**时，在摘要末尾轻问一次是否写入 [references/memory.md](references/memory.md)；无明显规律时不打扰。
