---
name: course-publish
description: 串行处理课程文章到掘金、CSDN、知乎；默认存草稿，用户明确授权时可公开发布，并回读状态、登记文章 ID。
---

# 课程发布（一课三平台）

## 描述

用户说「发布第 X 课」时的**唯一入口**：把 `docs/第X课文章.md` 串行处理到三个平台（掘金 / CSDN / 知乎）。默认存草稿并回读校验；用户明确要求公开发布时，才调用对应平台的发布流程，并在发布后回读公开状态。

## 使用场景

触发:
- 「发布第 5 课」「把第 4 课发一下」「这课发到三个平台」
- 「文章写好了，发出去」
- 单个平台失败后要重试

不触发:只写文章(`course-content`);只发某一个平台且用户点名了平台 → 可直接用对应的单平台 skill。

## 铁律

1. **默认草稿。** 没有本次明确授权时绝不公开发布。用户明确指定课程与平台并要求发布，即可直接发布这些已存在且回读核验通过的草稿；如果发布流程会改变标题、正文或元数据，先核对拟提交值。
2. **同一课只覆盖、不重复。** 草稿 ID 存在 `registry.json` 里,重跑必须带 ID,否则草稿箱会堆重复稿。
3. **串行执行。** 三个脚本共用 `~/.llm_course_publish_profile`,并发会抢目录锁。
4. **以回读为准。** 只看脚本输出的「回读: … 通过」,不看"点了保存"就报成功。
5. **必须给链接。** 存草稿时列出三条草稿链接与回读结果；公开发布时列出公开链接、平台状态（已公开 / 审核中 / 未公开）及公开页回读结果。

## 指令

```bash
node .agents/skills/course-publish/scripts/publish.js 4              # 第 4 课发三平台
node .agents/skills/course-publish/scripts/publish.js 4 --only csdn  # 只补一个平台
node .agents/skills/course-publish/scripts/publish.js --list         # 看已登记的草稿 ID
```

脚本会：读 `docs/第<中文数字>课文章.md` → 查 `registry.json` 里该课已有的平台 ID → 依次调三个单平台脚本（带 ID 则覆盖）→ 从输出里解析草稿链接 → 写回 `registry.json` → 打印三行结果。

## 用户明确授权「直接发布」时

默认只存草稿。只有用户明确指定课程与平台并要求公开时，才使用对应平台的 `publish` 流程。使用已存在草稿前先核对草稿标题与正文；若正文或发布元数据会变化，核对拟提交值后再发。发布后回读公开页；若平台进入审核，明确报告「已提交审核、尚未公开」，不得把提交成功说成公开成功。

```bash
# 掘金：填分类/标签/摘要后点「确定并发布」
PUBLISH_SUMMARY="50–100 字摘要" PUBLISH_TAGS="LLM,NLP" \
  node .agents/skills/juejin-publish/scripts/juejin.js publish docs/第N课文章.md [draftId]

# CSDN：用户明确授权公开时，可对现有草稿执行 update（打开草稿 → 重贴正文 → 发布设置填摘要/标签 → 确认）；未授权时只走 draft
node .agents/skills/csdn-publish/scripts/csdn.js update docs/第N课文章.md <articleId> [CSDN标题]

# 知乎：填话题后点「发布」
node .agents/skills/zhihu-publish/scripts/zhihu.js publish docs/第N课文章.md <draftId>
```

发布前脚本会核对标题与正文行数；发布后回读。掘金实测约束（2026-11-13）：

- **标签不可自建**：只能选平台已有标签；`大模型课程`、`大模型入门` 不存在，本账号上限 2 个，用 `LLM`、`NLP` 等已有标签。
- **摘要必须 50–100 字**：低于 50 字会被前端静默拦截（控制台报「摘要不满足最低50字的要求」），页面无提示。
- **发布后 URL 跳 `/published`**：文章 ID 从草稿详情接口 `article_data.article_id` 补取。
- **新稿先进入审核中**：公开页短暂 404 属正常，不代表失败；以创作中心「审核中」列表为准。

CSDN 实测约束（2026-11-13）：

- 新稿首发用 `update`：摘要/标签在点「发布文章」之后的弹窗里填。
- 首发后可能直接进「已发布」，也可能进「审核中/未通过 → 待审核」；**不能凭脚本回读通过判定已公开**，必须看管理页状态。

知乎实测约束（2026-11-13）：

- 话题（＝标签）只能精确匹配已有话题，匹配不到就跳过；
- 发布后 ID 一般不变，若另建新篇以公开页实际 `/p/<id>` 为准回写；
- 匿名 curl 回读会 403，要用浏览器看 status 200。
- 2026-11-19 起无头浏览器打开公开页和 `api/v4/articles/<id>` 也会 403（「请升级客户端」），`zhihu.js publish` 因此报「回读未通过」、退出码 1，但文章其实已发布。以创作中心 `https://www.zhihu.com/creator/manage/creation/article` 列表里的「发布于 N 分钟前」为准，别据此重发。


## 发布后必须归集到专栏

三平台各有一个课程专栏，新文章发布后要归进去（用户 2026-11-18 明确要求：以后每课都要进专栏）。

```bash
node .agents/skills/course-publish/scripts/column_collect.js 19        # 第 19 课进三平台专栏
node .agents/skills/course-publish/scripts/column_collect.js --platform zhihu 19
node .agents/skills/course-publish/scripts/column_collect.js --all     # 补全历史遗漏
```

| 平台 | 专栏 | 归集方式 |
|---|---|---|
| CSDN | 第一性原理大模型课程（`13226264`） | 专栏管理 → 批量操作 → 新增 → 按标题勾选 → 应用 |
| 知乎 | 第一性原理大模型课程（`c_2106423858467181214`） | 专栏页 → 收录内容 → 按 `registry.json` 的 zhihu id 点「收录」 |
| 掘金 | 第一性原理大模型课程（`7709318936995954726`） | 专栏编辑页 → 添加文章（**候选列表可能为空**，脚本会显式报 `note`，隔天重试） |

脚本幂等：已在专栏里的课会报在 `skipped`，不会重复添加。归集后回读专栏篇数（CSDN 专栏管理页标题列表、知乎 `篇内容`、掘金专栏页 `共 N 篇文章`），数量对得上再报完成。

## 文章不存在时

脚本会以退出码 3 结束。此时按 `course-content` 的标准写文章：从 `src/lessons/lesson-<N>.html` 提取 6 张卡片的问题、正文和计算块，改写成「问题 → 表格 → 一句话结论」的连载格式，数字用 `python3` 独立复算，事实类逐条联网核验，经验数字标「估算」。写完再跑本脚本。

## 平台差异（必须知道）

| 项 | 掘金 | CSDN | 知乎 |
|---|---|---|---|
| 登录判断 | cookie `sessionid` | cookie `UserToken` | cookie `z_c0` |
| 保存方式 | 自动保存，URL 变 `/editor/drafts/<ID>` | 点「保存草稿」菜单项 | 自动保存，URL 变 `/p/<ID>/edit` |
| 正文格式 | CodeMirror `setValue`，保留 Markdown 原文 | contenteditable，`paste` 纯文本 | Draft.js，必须 `paste` **text/html**（脚本内置 Markdown→HTML，不支持图片） |
| 覆盖入口 | `draft <file> <ID>` | `draft <file> <articleId>` | `draft <file> <ID>` |
| 草稿箱 | `https://juejin.cn/creator/content/article/draft` | `https://mp.csdn.net/mp_blog/manage/article` | `https://www.zhihu.com/creator/manage/creation/all` |
| 平台限制 | — | 每天有发文额度，误发布会消耗 | — |

## 发布后回复里必须包含

1. 三个平台的对应链接：存草稿时给草稿链接；公开发布时给公开链接。
2. 每个平台的回读结果（标题 / 正文字符数或行数 / HTTP 状态）。
3. 明确状态：草稿待用户发布、已公开、审核中或未公开。
4. 若某个平台失败：失败原因 + 可重试命令。
