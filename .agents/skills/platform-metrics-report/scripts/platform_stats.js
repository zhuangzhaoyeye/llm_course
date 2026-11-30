#!/usr/bin/env node
// 只读：掘金 / CSDN 后台发布与展现(曝光)/阅读数据。绝不点发布 / 保存 / 更新 / 删除。
// 用法：node platform_stats.js csdn | juejin | both [--json]
const os = require('os');
const path = require('path');

function loadPlaywright() {
  for (const r of [process.cwd(), path.resolve(__dirname, '../../../..')]) {
    try { return require(require.resolve('playwright', { paths: [r] })); } catch (e) { /* next */ }
  }
  console.error('找不到 playwright：先在仓库根执行 npm install');
  process.exit(2);
}
const { chromium } = loadPlaywright();
const PROFILE = process.env.PUBLISH_PROFILE || path.join(os.homedir(), '.llm_course_publish_profile');
const TARGET = process.argv[2] || 'both';
const AS_JSON = process.argv.includes('--json');

const num = (x) => { const n = Number(x); return Number.isFinite(n) ? n : 0; };
const sum = (a) => a.reduce((s, x) => s + num(x), 0);

function open() {
  return chromium.launchPersistentContext(PROFILE, {
    headless: true,
    viewport: { width: 1440, height: 1000 },
    userAgent:
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  });
}

async function csdn() {
  const ctx = await open();
  const page = ctx.pages()[0] || (await ctx.newPage());
  const cap = [];
  page.on('response', async (res) => {
    const u = res.url();
    if (!/bizapi\.csdn\.net/.test(u)) return;
    if (!/(article\/list|blog-statistics|all-article)/.test(u)) return;
    try { cap.push({ u, j: await res.json() }); } catch (e) { /* 非 JSON */ }
  });

  // 1) 文章管理页：逐篇 + 各状态计数（翻页靠 UI 点，签名由页面算）
  await page
    .goto('https://mp.csdn.net/mp_blog/manage/article', { waitUntil: 'domcontentloaded', timeout: 60000 })
    .catch(() => {});
  await page.waitForTimeout(9000);
  for (let i = 0; i < 5; i++) {
    const clicked = await page.evaluate(() => {
      const b = Array.from(document.querySelectorAll('button, a, li, span')).find(
        (el) => /下一页/.test((el.innerText || '').trim()) && !el.disabled
      );
      if (b) { b.click(); return true; }
      return false;
    });
    if (!clicked) break;
    await page.waitForTimeout(4000);
  }

  // 2) 作品数据：累计 + 近 1 月日趋势
  await page
    .goto('https://mp.csdn.net/mp_blog/analysis/article/all', { waitUntil: 'domcontentloaded', timeout: 60000 })
    .catch(() => {});
  await page.waitForTimeout(10000);
  for (const label of ['近1月', '数据列表']) {
    await page.evaluate((t) => {
      const el = Array.from(document.querySelectorAll('span,div,button,li,a')).find(
        (x) => (x.innerText || '').trim() === t
      );
      if (el) el.click();
    }, label);
    await page.waitForTimeout(8000);
  }

  const out = { platform: 'csdn', counts: null, totals: {}, perArticle: [], trend: {} };
  const seen = new Set();
  for (const c of cap) {
    if (/article\/list/.test(c.u)) {
      const d = (c.j && c.j.data) || {};
      if (d.count) out.counts = d.count;
      for (const it of d.list || []) {
        if (seen.has(it.articleId)) continue;
        seen.add(it.articleId);
        out.perArticle.push({
          id: it.articleId,
          title: it.title,
          postTime: it.postTime,
          view: num(it.viewCount),
          exp: num(it.totalExposures),
          digg: num(it.diggCount),
          col: num(it.collectCount),
          cmt: num(it.commentCount),
          status: it.status,
        });
      }
    } else if (/blog-statistics/.test(c.u)) {
      for (const x of (c.j && c.j.data) || []) out.totals[x.name] = x.num;
    } else if (/all-article/.test(c.u)) {
      const d = (c.j && c.j.data) || {};
      const days = d.dateList || [];
      const ch = d.chartData || {};
      out.trend[days.length >= 28 ? 'month' : 'week'] = {
        from: days[0],
        to: days[days.length - 1],
        days: days.length,
        view: sum(ch.view || []),
        collect: sum(ch.collect || []),
      };
    }
  }
  out.perArticle.sort((a, b) => String(b.postTime || '').localeCompare(String(a.postTime || '')));
  await ctx.close();
  return out;
}

async function juejin() {
  const ctx = await open();
  const page = ctx.pages()[0] || (await ctx.newPage());
  const cap = [];
  page.on('response', async (res) => {
    const u = res.url();
    if (!/api\.juejin\.cn\/content_api\/v1\/author_center\/(data\/card|count)/.test(u)) return;
    try { cap.push({ u, j: await res.json() }); } catch (e) { /* 非 JSON */ }
  });

  await page.goto('https://juejin.cn/creator/home', { waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => {});
  await page.waitForTimeout(9000);

  // 逐篇：必须显式 page_size 并翻页（默认 10 条）；字段在浏览器内投影，避免返回值被截断
  const articles = await page.evaluate(async () => {
    const all = [];
    for (let p = 1; p <= 8; p++) {
      const res = await fetch('https://api.juejin.cn/content_api/v1/article/list_by_user?aid=2608&uuid=0&spider=0', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ page_no: p, page_size: 20, category_id: '', sort_type: 0 }),
      });
      const j = await res.json();
      const list = j.data || [];
      for (const it of list) {
        const a = it.article_info || {};
        all.push({
          id: a.article_id,
          title: a.title,
          ctime: Number(a.ctime) || 0,
          view: a.view_count || 0,
          disp: a.display_count || 0,
          digg: a.digg_count || 0,
          col: a.collect_count || 0,
          cmt: a.comment_count || 0,
          status: a.status,
          audit: a.audit_status,
        });
      }
      if (list.length < 20) break;
    }
    return all;
  });

  const out = { platform: 'juejin', dashboard: null, counts: null, articles, published: [], failed: [] };
  for (const c of cap) {
    if (/data\/card/.test(c.u)) out.dashboard = ((c.j && c.j.data) || {}).datas || null;
    if (/author_center\/count/.test(c.u)) out.counts = ((c.j && c.j.data) || {}).article_cnt || null;
  }
  // status=1 且 audit_status=2 才是已发布；audit_status=-1 是未通过
  out.published = articles.filter((a) => a.status === 1 && a.audit === 2);
  out.failed = articles.filter((a) => a.audit === -1);
  await ctx.close();
  return out;
}

function printCsdn(r) {
  console.log('== CSDN ==');
  if (r.counts) {
    console.log(
      `全部 ${r.counts.all}｜已发布 ${r.counts.db_new_publish}｜草稿箱 ${r.counts.draft}｜审核中/未通过 ${r.counts.audit}`
    );
  }
  console.log('累计：', Object.entries(r.totals).map(([k, v]) => `${k}=${v}`).join('  '));
  for (const [k, t] of Object.entries(r.trend)) {
    console.log(`趋势(${k}) ${t.from}~${t.to}：阅读 ${t.view}｜收藏 ${t.collect}`);
  }
  console.log(`逐篇 ${r.perArticle.length} 篇（阅读/展现）：`);
  for (const a of r.perArticle) {
    console.log(`  ${a.postTime} | v=${a.view} exp=${a.exp} 赞=${a.digg} 藏=${a.col} | ${String(a.title || '').slice(0, 48)}`);
  }
}

function printJuejin(r) {
  console.log('== 掘金 ==');
  if (r.counts) {
    console.log(
      `全部 ${r.counts.all_cnt}｜已发布 ${r.counts.audit_pass_cnt}｜审核中 ${r.counts.auditing_cnt}｜未通过 ${r.counts.audit_fail_cnt}`
    );
  }
  if (r.dashboard) {
    const g = (k) => (r.dashboard[k] ? r.dashboard[k].cnt : '-');
    console.log(
      `看板（截至昨日）：篇数 ${g('all_article')}｜展现 ${g('all_article_display')}｜阅读 ${g('all_article_view')}｜赞 ${g('all_article_digg')}｜藏 ${g('all_article_collect')}｜评 ${g('all_article_comment')}`
    );
  }
  console.log(
    `逐篇 ${r.articles.length} 条：已发布 ${r.published.length}｜未通过 ${r.failed.length}｜展现 ${sum(r.published.map((a) => a.disp))}｜阅读 ${sum(r.published.map((a) => a.view))}`
  );
  for (const a of r.articles.slice().sort((x, y) => y.ctime - x.ctime)) {
    const tag = a.status === 1 && a.audit === 2 ? '已发布' : a.audit === -1 ? '未通过' : `st=${a.status}/audit=${a.audit}`;
    console.log(
      `  ${new Date(a.ctime * 1000).toISOString().slice(0, 10)} ${tag} | 展现=${a.disp} 阅读=${a.view} | ${String(a.title || '').slice(0, 44)}`
    );
  }
}

(async () => {
  const res = {};
  if (TARGET === 'csdn' || TARGET === 'both') res.csdn = await csdn();
  if (TARGET === 'juejin' || TARGET === 'both') res.juejin = await juejin();
  if (AS_JSON) { console.log(JSON.stringify(res, null, 1)); return; }
  if (res.csdn) printCsdn(res.csdn);
  if (res.juejin) printJuejin(res.juejin);
})();
