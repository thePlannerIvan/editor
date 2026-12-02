# 0002: 干净版原地覆写原稿与审阅过程收归 `_reviews/`

- **Status**: superseded by `Planners-md` (`02-skills-library/docs/adr/0008-planners-md-pure-markdown-and-inline-suggestions.md`)

> **收敛说明**：随着 `editor` 校稿界面融合进 `Planners-md`，磁盘 `.md` 自始至终保持 100% 纯净无锚点、由作者在编辑器点选采纳后经本地编辑事务自动落盘（`Cmd+Z` 可撤销），不再需要独立静态审阅页生成与单独干净导出步骤；过程建议与待查证清单统一由 `.planners-md/<bucket>/` 旁路管理。

我们决定将审阅过程产物（`review-data.json`、`index.html`、`review-surface.json`、`review-feedback.json` 与原稿备份 `source.orig<扩展名>`）统一收归 `<原稿同目录>/_reviews/<文章名>-校对确认/`，并在未显式传入 `--out` / `article.clean` 时，由 `export-clean.mjs` 在首次导出前自动备份原稿至 `source.orig<扩展名>`，再以干净版原子覆写原稿路径。

- **Considered Options**: 曾考虑维持「同目录生成 `<文章名>-校对确认/` + 同目录并行产出 `<文章名>-校对版.md>`」的平行模式。但多轮使用后，文章目录顶层同时堆叠原稿、校对版与多个审阅 HTML/文件夹，人类翻找最新成稿与下游检索（如个人认知库收录）均易被双胞胎文件与过程碎片干扰。
- **Consequences**: 文章目录顶层始终保持「一篇一文件」且即为最新校对终稿；历次审阅记录与校对前原稿完整留存在 `_reviews/<文章名>-校对确认/` 中（二次导出时不再覆盖 `source.orig<扩展名>`，结构对照始终锚定最初原稿）；确需另存副本时仍可通过 `--out` 或 `article.clean` 显式指定。
