---
name: juejin-publish
description: 用独立浏览器配置将 Markdown 存为掘金草稿并回读校验。新建或更新掘金草稿时使用；公开操作需单独明确授权。
---

# 掘金草稿发布

## 描述

掘金没有官方的发文章 MCP(官方 `@juejin-team/mcp-server` 只能部署 HTML/CSS/JS 静态页)。本 skill 用 Playwright 驱动网页编辑器，默认存草稿；用户明确授权公开后可用 `publish` 模式发布并回读。

## 使用场景

触发:把文章发到掘金、存/更新掘金草稿。
不触发:CSDN(`csdn-publish`);写文章内容本身(先把稿子写成 `docs/*.md`)。

## 铁律

1. **默认只存草稿。** 仅在用户明确指定课程与平台、明确授权公开时使用 `publish`；发布前核对草稿标题、正文与分类/标签/摘要，发布后回读公开页并报告「已公开」或「审核中」。
2. **不碰用户的日常浏览器 cookie。** 登录态保存在独立目录 `~/.llm_course_publish_profile`(可用环境变量 `PUBLISH_PROFILE` 覆盖),仓库之外,不会被提交。凭证不写进任何文件,日志里不打印 cookie 值。
3. **以回读为准。** 编辑器的"保存成功"提示不可靠:内容没变时不会出现。脚本会新开页面读服务器上的草稿,校验标题和行数。
4. **操作按授权范围执行。** 新建/更新草稿前先提供待存内容；对已回读校验的现有草稿，用户明确授权公开后无需重复确认，可直接发布。若发布前改了内容或元数据，先核对最终值。
5. **链接随状态提供。** 存草稿后给 `https://juejin.cn/editor/drafts/<ID>`；公开后给 `https://juejin.cn/post/<ID>` 与发布状态，拿不到 ID 就明说。
6. **需要用户在网页上操作时(登录、点发布、查看草稿箱),先代填,再给网址。** 见 `project_rules.md` 第 19 条与第六节地址登记。

## 指令

脚本:`scripts/juejin.js`(依赖仓库根的 `playwright`,已在 `package.json` 里)。

```bash
node .agents/skills/juejin-publish/scripts/juejin.js check                      # 查登录态
node .agents/skills/juejin-publish/scripts/juejin.js login                      # 未登录则弹窗,登录后自动退出
node .agents/skills/juejin-publish/scripts/juejin.js draft docs/文章.md          # 新建草稿
node .agents/skills/juejin-publish/scripts/juejin.js draft docs/文章.md <草稿ID>  # 覆盖已有草稿
```

约定:md 第一行 `# 标题` 是标题,其余是正文。

流程:
1. `check`。未登录就跑 `login`(后台运行,告诉用户去弹出的窗口里登录,验证码和扫码由用户完成)。
2. `draft`。**已有草稿就带上草稿 ID 覆盖**,否则每跑一次会在草稿箱里多一篇。
3. 看输出的"回读"一行是否"通过",并读截图确认预览(表格、链接)渲染正常。
4. 按实际状态给链接：草稿用 `https://juejin.cn/editor/drafts/<ID>`；公开稿用 `https://juejin.cn/post/<ID>`，并注明公开页回读结果。用户自己登录的浏览器才能打开这些链接。

### 更新已发布文章（必须用 draft_id）

`registry.json` 只存 article_id，而更新接口只认 **draft_id**：`article_draft/detail` 不接受 article_id，`article_draft/create` 会忽略它，`/editor/drafts/<article_id>` 是空白页，`/spost/<article_id>` 会跳回公开页。唯一可靠入口是创作中心的「…」→「编辑」：

```bash
node .agents/skills/juejin-publish/scripts/find-draft.js 36 37 39   # 按课号取 draft_id（也可传 "第 42 课"）
PUBLISH_SUMMARY="50–100 字摘要" PUBLISH_TAGS="LLM,NLP" \
  node .agents/skills/juejin-publish/scripts/juejin.js publish docs/文章.md <draft_id>
```

`find-draft.js` 用正确的列表路由 `/creator/content/article/essays?status=all`（`/creator/content/article/all` 不渲染正文），逐页按标题定位行、点该行「…」、再点「编辑」，从新标签页读 `/editor/drafts/<id>` 并回读标题校验。发布按钮文案是「确定并更新」。

## 平台细节(踩过的坑)

| 项 | 做法 |
|---|---|
| 登录判断 | cookie 里有 `sessionid`。访客只有 `s_v_web_id` 等,登录后才多出 `sessionid`、`uid_tt` 等 |
| 标题 | `.title-input`,`fill` 即可 |
| 正文 | CodeMirror 5,`document.querySelector('.CodeMirror').CodeMirror.setValue(text)`,换行保留 |
| 保存 | 自动保存,等约 10 秒;新建后 URL 变成 `/editor/drafts/<ID>` |
| 草稿箱 | `https://juejin.cn/creator/content/article/draft`。**页面默认停在"文章"标签**,看顶部"草稿箱(N)"计数,不要用页面文字匹配标题来判断 |

## 同一个登录目录不能并发

`login` 和 `draft` 用同一个 Chromium 配置目录,同一时间只能跑一个。需要和 `csdn-publish` 一起用时**串行执行**。
