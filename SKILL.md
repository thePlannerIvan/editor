---
name: editor
description: 对中文文章执行字词标点、表达建议与事实存疑三层校对，保留个人文风并推送内联红绿修订与存疑标记至 Planners-note 审阅。用于校对中文成稿、核查疑似事实错误或承接校稿查证回流。
---

# 文章校对

> 来源：阿祖不看 TVC · [demyth.info](https://demyth.info) · `Lawyif@163.com`。保留 Skill 的来源识别；最终客户交付物的署名按项目约定处理。

分层校对中文文章：保留作者原意与文风，机械错误直标修订、表达问题轻推建议、存疑事实只标待查。术语与裁决见 [GLOSSARY.md](GLOSSARY.md) 与 [ADR-0001](docs/adr/0001-opt-in-inline-revisions.md)。

## 目标与判据（OKR）

- **目标（Objective）**：对中文成稿并行执行三层校对，将成对红绿修订建议（`replace`）与淡黄存疑标记（`flag`）推入 `Planners-note` 原位审阅，未点选修改一律保留原文，经作者点选与确认查证后直接在纯净文档落盘为干净版。
- **可观察判据（Key Results）**：
  - 校对结果通过 `proofread.mjs push` 校验（锚点非代码块内唯一、不重叠、无废除字段），原稿磁盘 `.md` 始终保持 100% 纯净文档、无私有注释锚点。
  - 审阅结束后通过 `proofread.mjs summary` 与 `verify-list` 读取采纳统计、被驳回表达与勾选存疑清单；事实修订须经用户确认后再推送建议落盘。
  - **边界**：专注文章分层校对与事实标疑；重组叙事结构归 `storytelling`，幻灯片逐页文案归 `planners-bypage`。

## 工具（Tools）

`<E>` 为本 Skill 根目录，`<P>` 为 `planners-note` 根目录，具体命令行参数统一以 `--help` 为准。

| 工具 | 用途与输入 | 调用时机（Seam） | 结果消费 |
|---|---|---|---|
| `node "<E>/scripts/proofread.mjs" push` | 校验三层校对 JSON 对原稿的锚点唯一性与非重叠，转换并推入 `Planners-note` 队列 | 完成三层检查写好校对 JSON 后 | 确认返回 `ok: true` 及推送数量，按宿主打开 `Planners-note` |
| `planners-note`（`open` / `surface` / `wait` / `suggest`） | 在本地或 DSH 侧栏呈现修订建议（`replace`）与存疑标记（`flag`） | `push` 成功后交付作者点选审阅，或回流推送查证修订 | 等待作者在编辑器采纳或派发 `flag_verify` 任务 |
| `node "<E>/scripts/proofread.mjs" summary` 与 `verify-list` | 直接从 `.planners-note/` 读取采纳/驳回统计与已勾选待查存疑清单 | 作者审阅完成或点击「查证选中存疑」回到对话时 | 提取 `verify_list` 联网核实，读取 `rejected_items` 判断风格记忆 |
| [校对方法论](references/proofreading-methodology.md) 与 [风格记忆](references/memory.md) | 中文三层校对高频雷区与个人风格记忆 | 步骤 1 校对前加载；步骤 4 仅出现重复偏好时追加 | 自动避让已知个人习惯，保持表达克制 |

## 执行路线（Playbook）

### 中途重入（Mid-stream resumption）

开始前先检查目标 `.md` 同目录 `.planners-note/` 是否已有校对建议或待办任务：
- 已有 `flag_verify` 任务或 `verify-list` 返回已勾选存疑项 → 直接从步骤 3 联网查证续接；
- 已有审阅完成通知 → 运行 `summary` 从步骤 3 输出摘要与风格记忆判断续接；
- 仅给出原稿或粘贴文本 → 从步骤 0 起步。

### 主线步骤

1. **Step 0：读入原稿**
   - 传入文件路径则读取全文并记录绝对路径；直接粘贴文本则先存为工作区 `.md` 文件再记录该路径。
   - **完成判据**：目标 `.md` 路径确定且文本完整读入。
2. **Step 1：三层并行检查**
   - 先读 [references/proofreading-methodology.md](references/proofreading-methodology.md) 与 [references/memory.md](references/memory.md)，同步扫描三层：
     1. **字词标点（`l1`）**：错别字、同音形近字、漏字、的/地/得误用、中英文标点混用、多余空白、书名号/引号配对（仅报确定错误）。
     2. **表达建议（`l2`）**：成分残缺、搭配不当、关联词错配、语义重复、逻辑断层；`severity` 取 `high|medium|low`，附纯文字理由 `note`，已知个人文风偏好自动跳过。
     3. **事实存疑（`l3`）**：数据、品牌拼写、人名头衔、时间线、书名引文、专业术语与前后矛盾；只标存疑与核查方向 `direction`，保持原文待核实。
   - **完成判据**：每条建议的 `before`（`l1`/`l2`）或 `context`（`l3`）均为非代码块内的字面原文、不跨段、不含行号等工程黑话与废除字段，重复出现标明 `all: true` 或 `nth`。
3. **Step 2：校验推送并在 Planners-note 中审阅**
   - 将 `{ article, l1, l2, l3 }` 写入临时或审阅 JSON，运行 `proofread.mjs push --data <json>`（DSH 侧栏加 `--surface` 并把返回的 `surface_path` 交给 `review_open`；本地使用 `planners-note open` + `wait`）。
   - **完成判据**：`push` 返回 `ok: true` 且原稿保持纯净文档、字节无改动；作者可在编辑器逐条点绿采纳、一键全部采纳、点红保留原文、手改或勾选存疑。
4. **Step 3：查证存疑与输出摘要**
   - 作者完成审阅或派发 `flag_verify` 后，运行 `proofread.mjs summary <原稿.md>` 与 `verify-list <原稿.md>`：
     - 若待查清单非空：逐条联网核查（优先一手来源），把 `{原文, 查证结论, 来源链接, 建议修改}` 交回对话，经用户明确确认后再通过 `planners-note suggest` 推入修订建议（`replace`）或清除存疑标记（`flag`）。
     - 输出简洁校对摘要（采纳 X 处、驳回 M 处、未点保留 N 处、存疑查证情况）；最终交付的干净版即为磁盘上已自动保存的纯净文档。
   - **完成判据**：所有勾选存疑项已核查并获确认，校对摘要完整呈现。
5. **Step 4：轻量风格记忆**
   - 仅当本次 `rejected_items` 中出现明确的重复表达偏好或反复手改规律时，在摘要末尾轻问一次是否写入 [references/memory.md](references/memory.md)。
   - **完成判据**：无明显规律时不打扰；用户同意后按 `[[proofread-style-profile]]` 格式追加。
