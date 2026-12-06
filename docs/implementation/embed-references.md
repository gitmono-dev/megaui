# 文档块嵌入的引用次数与删除

文档编辑器将 `mega-embed` 块节点保存到文档正文。右上角的数字表示当前用户**可读取的来源中**指向该目标块的引用出现次数；同一来源文档引用两次计为两次。块引用 `mega-block-ref` 与块嵌入 `mega-embed` 都参与计数。页面嵌入不显示块引用次数。新粘贴但尚未完成自动保存的嵌入会暂时显示至少 `1`，保存成功后刷新目标块的解析数据，显示索引中的次数。

`GET /api/mega/embed/resolve?doc=<文档 ID>&block=<块 ID>` 在成功解析块嵌入时增加 `referenceCount` 数字。计数从 `mega_content_links` 的复合目标 ID（`<文档 ID>:<块 ID>`）读取，并与 `listDocBacklinks`、`listBacklinks`（含 `doc`/`issue`/`cl` 目标）共用同一来源资格过滤：文档来源在来源文档不存在、已软删除或当前用户不可读时整条丢弃，文档评论来源按所属父文档同样判定（评论记录查不到时亦丢弃），无权限或已软删除的来源不会影响数字、出现在反向链接中或泄露其存在；Issue、CL 及其评论等非文档来源沿用既有放行规则。失败、无权限、循环和页面嵌入响应不承诺此字段。

`0003_embed_block_references.sql` 回填升级前保存的块嵌入。迁移递归读取现有文档正文，比较每个来源与目标的应有引用次数和已建立的索引行数，仅补缺少的行；新保存的文档仍由原有原子索引重建流程维护。部署时应先执行数据库迁移，再切换 Web 应用版本。

`0032_content_link_source_block.sql` 为 `mega_content_links` 新增可空且无默认值的文本列 `source_block_id`（前向只滚，不新增索引），用于记录文档引用的来源大纲块 ID；升级前既有链接行与未提供 `source_block_id` 的旧写入路径保持 `NULL`。包根导出的具名行类型 `MegaContentLink` 将 `sourceBlockId` 设为可选（`string | null | undefined`），兼容不携带该键的旧形状对象（插入类型 `NewMegaContentLink` 亦为可选）；直接从表对象推导的行类型（`typeof megaContentLinks.$inferSelect`）则按实际表结构包含该列。

重建链接索引（`replaceLinksForSourceOnTx` / `LinksRepo.rebuildForSource`）沿原有单次正文遍历在 `links.ts` 内部追踪包含每条 `mega-ref`、`mega-block-ref` 与 `mega-embed`（含 `embed` 对象与 `text`+`targetDocId` 两种已保存表示）的最近一层 `mega-block` ID：仅当来源类型为 `doc` 时写入 `source_block_id`，无外层 `mega-block` 的根级引用（含根级 `mega-table-block` 单元格内引用）及全部非文档容器类型一律写为 `NULL`。既有排序规则、行 ID 序号及公开导出的 `extractRefsFromEditorState` / `ExtractedContentLink` / `LinksRepo.rebuildForSource` 三键返回形状保持不变；提供 `body` 的保存或因 `body_format_version` 过旧/正文需规范化触发的读取期惰性升级会补齐既有文档的 `source_block_id`，仅改标题等省略 `body` 且无需升级的保存不改写已有链接行。

`blocks.ts` 提供包内函数 `listBlockAncestorPaths(database, keys)`（不加入 `BlocksRepo` 接口，也不从包根导出），用于按复合键 `(source_type, source_id, block_id)` 批量读取块的祖先非空摘要路径（外层到内层顺序）。单次调用最多接受 200 个键（超限抛出 `RangeError`），以单条无显式事务的递归 CTE SQL 仅沿同一 `(source_type, source_id)` 向上追溯至多 64 层祖先（取回结果大小不随无关兄弟块增长）；根块或所有祖先摘要为空的非根块返回空数组 `[]`，块缺失、父链中断、父链成环或祖先超过 64 层时该键返回 `null` 且不影响同批其它键的结果。

反向链接服务（`listDocBacklinks` 与 `listBacklinks` 的 `doc`/`issue`/`cl` 目标，对应 `/api/mega/docs/:id/backlinks` 与 `/api/mega/links/backlinks`）在 `BacklinkItem` 上增加可选字段 `sourceBlockId?: string` 与 `sourcePath?: string[]`（不改动 `LinksRepo`、`LinkTargetRow` 与 `ExtractedContentLink`）。默认 `createLinksRepo(database).listByTarget` 在同一次 `mega_content_links` SQL 读取中一并取回 `source_block_id`，对外仍返回纯四键对象并经模块私有 `WeakMap` 绑定行对象身份（块引用展开复制时同步传播绑定，全程仅使用调用方传入的 `database` 句柄且不二次查链接表）。在来源资格过滤之后，仅对可读文档来源中非空的 `(doc, sourceId, sourceBlockId)` 键去重并按每批至多 200 键调用 `listBlockAncestorPaths`（全为空时不调用）；可定位条目返回 `sourceBlockId`、`sourcePath` 及 `/docs/<编码后的来源文档 ID>?block=<编码后的来源块 ID>`，否则回落为文档级地址并省略两字段，非文档来源逐字保留既有 `href` 且不含两字段。

编辑器中的嵌入预览可通过悬停出现的“删除嵌入”按钮移除；点选预览后也可按 Backspace 或 Delete。若整个大纲块只含该嵌入，则一并删除该块；若还含文字或子块，则只删除嵌入节点。删除沿用文档自动保存，并在保存成功后刷新引用次数。

## 分代房间名对齐（ADR-BOT-04 / BOT-43）

`resolveEmbed` 在既有 `loadDocSnapshot` 查询中一并读取并返回目标文档的 `botWriteEpoch`（缺省回退 `1`），经 `EmbedRenderer` 与 `EmbedLiveSlotArgs` 透传至 `EmbedLiveContent`；`use-doc-presence.ts` 与 `embed-live.tsx` 均移除内联拼接并统一复用 `@megaui/core` `buildDocContainerRoomName(docId, botWriteEpoch)`（`epoch === 1` 为 `container:doc:{id}`，`epoch >= 2` 为 `container:doc:{id}:e{N}`），避免 Bot 编辑推进分代后在线头像列表或 live embed 错连旧房间而被 `collab-server` 拒绝。
