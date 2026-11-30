# 掘金 / CSDN 创作后台：接口、字段与坑

只读取数用的落地细节；口径硬规则在 SKILL.md「铁律」。

## 一、调用方式

- **CSDN `bizapi.csdn.net` 不能裸 fetch**：请求带 `x-ca-key` / `x-ca-nonce` / `x-ca-signature`，签名由页面 JS 计算，裸 fetch 会鉴权失败。做法：用 UI 触发（打开文章管理页、点「下一页」「近1月」「数据列表」、改日期区间），同时 `page.on('response')` 抓返回体。
- **掘金大部分 `content_api` 可在页面上下文直接 fetch**：`fetch(url, { credentials: 'include' })`，只读 POST 即可（带 `aid=2608&uuid=0&spider=0`）。例外见下节 `data/trend`：它带风控校验，直接 fetch 与快速重复点击都会 `403 鉴权失败`，只能靠 UI 单次触发后抓响应。
- 两者共用发布 profile（`~/.llm_course_publish_profile`），`headless: true` 足够；带桌面 UA 更稳。
- 同一 profile 与任何 `*-publish` 脚本**串行**：先跑完一个再跑另一个，否则 Chromium 配置目录被锁。

## 二、掘金

| 接口 | 给什么 | 关键字段 |
|---|---|---|
| `content_api/v1/author_center/count` | 篇数 | `data.article_cnt`：`all_cnt` `audit_pass_cnt` `auditing_cnt` `audit_fail_cnt` |
| `content_api/v1/author_center/data/card` | 看板合计（截至昨日结算） | `data.datas`：`all_article` `all_article_display`(展现) `all_article_view`(阅读) `all_article_digg` `all_article_collect` `all_article_comment`，每项 `{cnt, than_before}` |
| `content_api/v1/article/list_by_user` | 逐篇 | POST `{page_no, page_size, category_id:'', sort_type:0}`；`data[].article_info`：`title` `ctime` `view_count`(阅读) `display_count`(展现) `digg_count` `collect_count` `status` `audit_status` |
| `content_api/v1/author_center/data/trend` | 名义上是逐日增量 | POST `{date_range:1\|2\|3, item_type:1, datas:['incr_article_display','incr_article_view','incr_article_digg','incr_article_comment','incr_article_collect']}`；`date_range` 1=7 天 / 2=14 天 / 3=30 天；`data.date` 是结算日，`data.datas.<key>[]` 形如 `{date, cnt, unixdate}` |

要点：

- `page_size` 默认 10，不传只拿到 10 条；显式 20 并翻页，用「返回条数 < page_size」判结束。
- 发布判定 `status=1 && audit_status=2`；`audit_status=-1` 是未通过（列表标「未通过」，可能仍有 2–5 次无意义展现）。同一篇文章多次重投会产生多条记录，**篇数统计含重复稿**，报数时要折算成「多少篇不同文章」。
- **`data/trend` 不可盲信**：实测出现过 7 天 `cnt` 全为 0，而同页 `data/card` 写「较前日 展现 +48 / 阅读 +71」——两者矛盾时以 `data/card` + `list_by_user` 为准，并明确告诉用户「掘金逐日拿不到」。重试还会升级成 `403 鉴权失败`，所以不要靠连点 7/14/30 天刷数据。
- 掘金**没有逐篇逐日接口**：单篇「详情」面板只给 7/14/30 天的曲线，实测常显示「暂无数据，请加油创作～」。逐篇只能给累计。
- 页面 `creator/data/content/article/single` 能读表格但只渲染当前页（`1234` 分页）；`creator/content/article/statistics` 是草稿相关，别当数据页。
- 标签/分类上限等发布约束属于发布类 skill，这里不重复。

## 三、CSDN

| 接口 | 给什么 | 关键字段 |
|---|---|---|
| `blog/phoenix/console/v1/article/list?status=all_v3&pageSize=20&page=<n>` | 逐篇 + 各状态计数 | `data.count`：`all` `db_new_publish` `draft` `audit` `all_v3`；`data.list[]`：`articleId` `title` `postTime` `viewCount` `totalExposures` `diggCount` `collectCount` `commentCount` `status` |
| `blog/phoenix/console/v1/data/blog-statistics` | 全站合计 | 数组按 `enName` 取 `num`：`article` `exposure` `view` `digg` `collect` `comment` `quality` `articleFinishReadCnt` `interactDepth` |
| `blog/phoenix/console/v1/data/all-article?start=<unix秒>&end=<unix秒>&type=date&action=down` | **按日聚合**（不是逐篇）+ 单日也支持 | `data.dateList[]`、`data.chartData.view[]` / `.collect[]` / `.comment[]`（字符串数组）、`data.list[]` 形如 `{pdate, viewCount, favoriteCount, commentCount, fanCount}` |

要点：

- **字段是 `viewCount`，不是 `readCount`**；展现是 `totalExposures`（看板的「展现量」按 `enName=exposure`）。
- 逐篇展现极度不均：多数文章 `totalExposures` 只有 0–3（未进推荐流），阅读却上百（来自搜索/站外/主页）。篇均阅读除以展现当 CTR 会得到荒谬数字。
- 趋势的「近7天 / 近1月 / 最近3个月」只是换 `start`/`end` 两个 Unix 秒参数。要自定义区间就填日期选择器：`input.el_mcm-range-input[0]`=开始日期、`[1]`=结束日期（placeholder「开始日期 / 结束日期」），`fill('2026-11-14')` + `Enter` + 点空白处提交；**开始=结束即为单日区间**（接口回 `start=end`，`dateList` 只剩那一天）。
- 单日区间是「旧文是否还有流量」的唯一硬证据：查一个新文上线之前的空窗口（例如课程首篇发布前 15 天），合计≈0 就说明之后的日序列等于新文数据，可以直接这么写进报告。
- **没有逐篇逐日**：页面上的「单篇文章分析」pill 实测渲染为空（它旁边出现的下拉是「平台」选择器：全部/CSDN/微信/知乎/掘金…，不是文章选择器），文章管理页每行的「数据」是 `<a>` 无 `href`、不导航。逐篇只能给 `article/list` 的累计。
- 数据延迟：日序列每天中午更新前一日，所以**当天永远缺行**；报「逐日」要写明「截至昨天」。
- 管理页是虚拟表格，`<tr>` 抓不到行；以接口为准。
- 看板合计与逐篇求和可能差 1–2（结算时点不同），两个都报。

## 四、`page.evaluate` 返回值会被截断

在浏览器里 `await (await fetch(...)).text()` 后把整段 JSON 回传给 Node，超过约 6 万字符就会被切开，`JSON.parse` 报 `Unterminated string`。三条做法：

1. 在 `evaluate` 内部就投影成需要的字段（`{id, view, disp, status, audit}`），只回传紧凑数组；
2. 分页循环放在浏览器里，Node 只收最终数组；
3. 确实需要原文时写 `/tmp/*.json`，由 Node 读文件，不走返回值。

## 五、探页面时的省时顺序

先 `page.on('response')` 抓接口、再动 UI：CSDN 的每个 tab / 日期控件都要靠 UI 触发才发请求，但**先 dump 一次页面上的 `button.data-tab-pill` 和 `input` 列表**（`evaluate` 里枚举 tag/class/placeholder）比盲点坐标省好几轮；pill 的文案是「趋势图 / 数据列表 / 单篇文章分析」，日期控件是 `input.el_mcm-range-input`。掘金的「整体分析 / 单篇分析」在同一页，切 tab 后再点「最近7天 / 14天 / 30天」。
