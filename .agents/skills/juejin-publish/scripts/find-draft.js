#!/usr/bin/env node
/**
 * find-draft.js —— 取「已发布文章」的 draft_id（掘金）
 *
 * 为什么需要：掘金更新已发布文章必须走 /editor/drafts/<draft_id>，而 registry 只存 article_id，
 * API 也不提供 article_id → draft_id 的映射（article_draft/detail 不接受 article_id，
 * article_draft/create 忽略它）。唯一可靠入口是创作中心的「…」下拉 →「编辑」，打开后地址栏里就是 draft_id。
 *
 * 做法：打开正确的列表路由 /creator/content/article/essays?status=all（注意不是 /all，那个路由不渲染正文），
 * 逐页找标题 → 用坐标点该行的「…」→ 点菜单里的「编辑」→ 从新标签页取 /drafts/<id>，并回读标题校验。
 *
 * 用法：
 *   node find-draft.js 36 37 39          # 按课号
 *   node find-draft.js "第 42 课"         # 按标题片段
 * 输出：{ "第 36 课": {draft, url, title}, ... }（JSON，一行）
 */
'use strict';
const path = require('path');
const os = require('os');
const { chromium } = require(require.resolve('playwright', { paths: [process.cwd()] }));

const PROFILE = process.env.PUBLISH_PROFILE || path.join(os.homedir(), '.llm_course_publish_profile');
const LIST = 'https://juejin.cn/creator/content/article/essays?status=all';
const KEYS = process.argv.slice(2).map((k) => (/^\d+$/.test(k) ? `第 ${k} 课` : k));
if (!KEYS.length) { console.error('用法：node find-draft.js 36 37 ... 或 "第 42 课"'); process.exit(1); }

(async () => {
  const ctx = await chromium.launchPersistentContext(PROFILE, {
    headless: process.env.HEADLESS === '0' ? false : true,
    viewport: { width: 1500, height: 1100 }, locale: 'zh-CN',
  });
  const p = await ctx.newPage();
  await p.goto(LIST, { waitUntil: 'load', timeout: 60000 });
  await p.waitForTimeout(7000);
  const out = {};
  for (let pageNo = 1; pageNo <= 6 && Object.keys(out).length < KEYS.length; pageNo++) {
    if (pageNo > 1) {
      const btn = p.getByText(String(pageNo), { exact: true }).last();
      if (!(await btn.count())) break;
      await btn.click().catch(() => {});
      await p.waitForTimeout(6000);
    }
    for (const key of KEYS) {
      if (out[key]) continue;
      const box = await p.evaluate((key) => {
        const t = [...document.querySelectorAll('span.title')]
          .find((e) => e.innerText.includes(key) && e.getBoundingClientRect().width > 0);
        if (!t) return null;
        const r = t.getBoundingClientRect();
        const dd = [...document.querySelectorAll('.byte-dropdown')]
          .map((e) => { const b = e.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; })
          .find((d) => Math.abs(d.y - (r.top + r.height / 2)) < 20);
        return dd || null;
      }, key).catch(() => null);
      if (!box) continue;
      await p.mouse.click(box.x, box.y);
      await p.waitForTimeout(1200);
      const item = await p.evaluate((box) => {
        const c = [...document.querySelectorAll('li,div,span,button')]
          .filter((e) => e.innerText.trim() === '编辑')
          .map((e) => { const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width, h: r.height }; })
          .filter((x) => x.w > 0 && x.h > 0);
        c.sort((a, b) => Math.hypot(a.x - box.x, a.y - box.y) - Math.hypot(b.x - box.x, b.y - box.y));
        return c[0] || null;
      }, box);
      if (!item) { await p.keyboard.press('Escape').catch(() => {}); continue; }
      const seen = ctx.pages().map((x) => x.url());
      await p.mouse.click(item.x, item.y);
      await p.waitForTimeout(7000);
      const ed = ctx.pages().find((x) => /drafts\/\d+/.test(x.url()) && !seen.includes(x.url()));
      if (ed) {
        const title = await ed.locator('.title-input').inputValue().catch(() => '');
        const m = ed.url().match(/drafts\/(\d+)/);
        out[key] = { draft: m[1], url: ed.url(), title };
        if (!title.includes(key)) console.error(`警告：${key} 打到的草稿标题是「${title}」，请人工确认`);
        await ed.close().catch(() => {});
      }
      await p.bringToFront().catch(() => {});
    }
  }
  console.log(JSON.stringify(out, null, 0));
  await ctx.close();
})();
