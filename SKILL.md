---
name: editor
description: 对中文文章执行字词标点、表达建议与事实存疑三层校对，保留个人文风并推送内联红绿修订与存疑标记至 Planners-note 审阅。用于校对中文成稿、核查疑似事实错误或承接校稿查证回流。
---

# 文章校对

> 来源：阿祖不看 TVC · [demyth.info](https://demyth.info) · `Lawyif@163.com`。保留 Skill 的来源识别；最终客户交付物的署名按项目约定处理。

分层校对中文文章：保留作者原意与个人文风，确定机械差错直标修订、表达问题轻推建议、存疑事实只标待查。术语与裁决见 [GLOSSARY.md](GLOSSARY.md) 与 [ADR-0001](docs/adr/0001-opt-in-inline-revisions.md)。

## 目标与判据（OKR）

- **目标（Objective）**：对中文成稿全文执行三层校对，将成对红绿修订建议（`replace`）与淡黄存疑标记（`flag`）推入 `Planners-note` 原位审阅；未点选修改一律保留原文，经作者点选与确认查证后在纯净文档落盘为干净版。
- **核心边界与判据（Key Results）**：
  - 原稿磁盘 `.md` 全程保持 100% 纯净文档、无编辑器私有注释锚点；事实核查结论须经作者明确确认后再推送修订，不直接覆写原稿正文。
  - 仅报确定的字词标点差错与克制的表达建议，自动避让已记录的个人风格记忆。
  - **边界**：专注文章分层校对与事实标疑；重组叙事结构归 `storytelling`，幻灯片逐页文案归 `planners-bypage`。

## 工具（Tools）

`<E>` 为本 Skill 根目录；具体子命令选项与 `--data <json>` 严格必填字段契约统一以 `node "<E>/scripts/proofread.mjs" --help` 为准。

| 工具 | 用途与输入 | 调用时机（Seam） | 结果消费 |
|---|---|---|---|
| `node "<E>/scripts/proofread.mjs" push` | 校验校对 JSON 锚点唯一性与非重叠，转推 `replace`/`flag` 至 `Planners-note`（DSH 侧栏加 `--surface`） | 完成 Step 1 全文校对并写好 JSON 后 | 确认 `ok: true` 及推送数量；消费 `surface_path`（交 `review_open`）或 `next_cmds` 打开审阅 |
| `planners-note`（`open` / `wait` / `suggest`） | 本地打开编辑器、原子等待并认领审阅回流（本地模式无需再跑 `tasks --take`），或回流推送查证修订与单一规范消标（`suggest <原稿.md> --dismiss <id>`） | `push` 后交付本地审阅，或 Step 3 查证获确认后推修订/消标 | `wait` 唤醒即原子认领 `flag_verify` 或批注任务；`suggest` 按紧凑回执核对 `rejected` |
| `node "<E>/scripts/proofread.mjs" summary`（或 `status`） | 读取 `counts`、`rejected_items`、`verify_list`（已含勾选存疑清单）与 `tasks`（仅需单独导存疑时另跑 `verify-list`） | 作者审阅完成或点击「查证选中存疑」回到对话时 | 提取 `verify_list` 联网核实，读取 `rejected_items` 判断风格记忆 |
| [校对方法论](references/proofreading-methodology.md) 与 [风格记忆](references/memory.md) | 中文三层校对高频雷区与个人风格记忆 | Step 1 全文校对前必读；Step 4 仅出现重复偏好时追加 | 校准三层尺度并自动避让个人习惯 |

## 执行路线（Playbook）

### 中途重入（Mid-stream resumption）

开始前检查目标 `.md` 同目录 `.planners-note/` 是否已有校对建议或待办任务：
- 已有 `flag_verify` 任务、已勾选存疑项或审阅完成通知 → 直接运行 `proofread.mjs summary <原稿.md> --json`，从 Step 3 续接；
- 仅给出原稿路径或粘贴文本 → 从 Step 0 起步。

### 主线步骤

1. **Step 0：读入原稿**
   - 传入文件路径则完整读入全文并记录绝对路径；直接粘贴文本则先存为工作区 `.md` 文件再记录路径。
   - **完成判据**：目标 `.md` 路径确定且全文完整读入，无截断。
2. **Step 1：全文通读与三层并行检查**
   - 先读 [references/proofreading-methodology.md](references/proofreading-methodology.md) 与 [references/memory.md](references/memory.md)，再**从首段到末段逐段全文通读覆核**（覆盖标题、正文、引用、列表与表格，跳过围栏代码块，避免抽样或遗漏后半篇），同步产出三层结果：
     1. **字词标点（`l1`）**：仅报确定机械差错（错别字、漏字、的/地/得误用、中英文标点混用、多余空白、书名号/引号配对）。
     2. **表达建议（`l2`）**：仅报妨碍理解或明显失当的句法/搭配/重复/逻辑断层，标明 `severity` 并附纯文字理由 `note`，命中风格记忆直接跳过。
     3. **事实存疑（`l3`）**：对数据、品牌拼写、人名头衔、时间线、书名引文、专业术语与前后矛盾仅标疑与核查方向 `direction`，保持原文待核实。
   - 编写校对 JSON 前先核对 `node "<E>/scripts/proofread.mjs" --help` 的必填字段契约；系统统一默认保留原文，**不传已退役的 `default` 字段**。
   - **完成判据**：全文已逐段通读覆核完毕；每条锚点均为非代码块内的字面原文、不跨段、不含调试行号与已退役的 `default` 字段，重复出现标明 `all: true` 或 `nth`。
3. **Step 2：校验推送并在 Planners-note 中审阅**
   - 将校对 JSON 写入临时或审阅文件，运行 `node "<E>/scripts/proofread.mjs" push --data <json>`（DSH 侧栏宿主加 `--surface`）：
     - **DSH 侧栏宿主**：把 `push` 返回的 `surface_path` 交给宿主侧栏工具 `review_open` 打开审阅侧栏；
     - **本地宿主**：按 `push` 返回的 `next_cmds.open`（`planners-note open <原稿.md> --open`）与 `next_cmds.wait` 在本地浏览器打开 `Planners-note` 并等待审阅回流（本地 `wait` 唤醒时已原子认领任务，无需再执行 `tasks --take`）。
   - **完成判据**：`push` 返回 `ok: true`，原稿磁盘 `.md` 逐字节无改动，且作者已在 `Planners-note` 中看到内联修订与存疑标记。
4. **Step 3：查证存疑与输出摘要**
   - 作者完成审阅或派发 `flag_verify` 后，运行 `node "<E>/scripts/proofread.mjs" summary <原稿.md> --json`（或 `status`，输出已包含 `verify_list`、`counts` 与 `rejected_items`）：
     - 若 `verify_list` 非空：逐条联网核查（优先一手来源），把 `{原文, 查证结论, 来源链接, 建议修改}` 交回对话，**停顿等待作者明确确认**后再调用 `planners-note suggest <原稿.md> --file <json>` 推入修订建议（`replace`），或对已核实无误的条目用单一规范路径 `planners-note suggest <原稿.md> --dismiss <id>` 显式清除存疑标记（`flag`）。
     - 输出简洁校对摘要（采纳 X 处、驳回 M 处、未点保留 N 处、存疑查证情况）；最终交付的干净版即为磁盘上已自动保存的纯净文档。
   - **完成判据**：所有勾选存疑项已核查并获作者确认，校对摘要完整呈现。
5. **Step 4：轻量风格记忆**
   - 仅当本次 `rejected_items` 中出现明确的重复表达偏好或反复手改规律时，在摘要末尾轻问一次是否写入 [references/memory.md](references/memory.md)。
   - **完成判据**：无明显规律时不打扰；作者同意后按 `[[proofread-style-profile]]` 格式追加。
