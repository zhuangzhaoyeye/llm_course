#!/usr/bin/env node
// 课程文章归集到三平台专栏(可重复执行,幂等)。
//
// 用法:
//   node column_collect.js 17 18             # 把第 17、18 课加入三平台专栏
//   node column_collect.js --platform csdn 39
//   node column_collect.js --all             # 把 registry 里所有已发布课程补进专栏
//
// 依赖:仓库根已 npm install(playwright),登录态在 ~/.llm_course_publish_profile。
// 规则:只做「加入专栏」这类可逆动作;不删除文章、不删专栏。已收录的会跳过。
const fs = require('fs');
const os = require('os');
const path = require('path');

function loadPlaywright() {
  const roots = [process.cwd(), path.resolve(__dirname, '../../../..')];
  for (const r of roots) {
    try { return require(require.resolve('playwright', { paths: [r] })); } catch (e) {}
  }
  console.error('找不到 playwright:先在仓库根执行 npm install');
  process.exit(2);
}
const { chromium } = loadPlaywright();
const PROFILE = process.env.PUBLISH_PROFILE || path.join(os.homedir(), '.llm_course_publish_profile');
const REPO = path.resolve(__dirname, '../../../..');
const REGISTRY = path.join(REPO, '.agents/skills/course-publish/registry.json');

// 三平台专栏坐标(建栏后回读得到;改名或重建时更新这里)
const COLUMNS = {
  csdn: { id: '13226264', url: 'https://mp.csdn.net/mp_blog/manage/column/columnManage/13226264' },
  zhihu: { id: 'c_2106423858467181214', url: 'https://www.zhihu.com/column/c_2106423858467181214' },
  juejin: { id: '7709318936995954726', url: 'https://juejin.cn/creator/content/column/edit/7709318936995954726' },
};
const TITLE_PREFIX = '第一性原理大模型课程';
const lessonTitle = (n) => `${TITLE_PREFIX} · 第 ${n} 课`;

const args = process.argv.slice(2);
const onlyPlatform = args.includes('--platform') ? args[args.indexOf('--platform') + 1] : null;
const all = args.includes('--all');
const numbers = args.filter((a) => /^\d+$/.test(a)).map(Number);

const reg = JSON.parse(fs.readFileSync(REGISTRY, 'utf-8'));
const lessons = all ? Object.keys(reg).filter((k) => /^\d+$/.test(k)).map(Number) : numbers;
if (!lessons.length) {
  console.error('用法:node column_collect.js 17 18  或  --all');
  process.exit(2);
}

// ---------- CSDN:批量操作 → 新增 → 按标题勾选 → 应用 ----------
async function csdnCollect(page, titles) {
  await page.goto(COLUMNS.csdn.url, { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForTimeout(6500);
  await page.evaluate(() => {
    const i = document.querySelector('.batch-select .el-select input');
    if (i) ['mousedown', 'click'].forEach((t) => i.dispatchEvent(new MouseEvent(t, { bubbles: true })));
  });
  await page.waitForTimeout(1200);
  await page.evaluate(() => {
    const li = [...document.querySelectorAll('.el-select-dropdown__item')].find((e) => (e.innerText || '').trim() === '新增' && e.offsetParent);
    if (li) ['mousedown', 'mouseup', 'click'].forEach((t) => li.dispatchEvent(new MouseEvent(t, { bubbles: true })));
  });
  await page.waitForTimeout(6000);
  const clicked = await page.evaluate(async (ts) => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const hit = [];
    for (const t of ts) {
      const li = [...document.querySelectorAll('li.showbody_li')].find((e) => (e.innerText || '').replace(/\s+/g, ' ').trim().startsWith(t));
      if (!li) continue;
      const p = li.querySelector('p.el-tooltip');
      if (p && !/iseleted/.test(li.querySelector('i')?.className || '')) {
        ['mousedown', 'mouseup', 'click'].forEach((x) => p.dispatchEvent(new MouseEvent(x, { bubbles: true })));
        hit.push(t);
        await sleep(150);
      }
    }
    return hit;
  }, titles);
  if (!clicked.length) return { platform: 'csdn', added: [], skipped: titles };
  await page.evaluate(() => {
    const e = [...document.querySelectorAll('*')].find((x) => (x.innerText || '').trim() === '应用' && x.children.length === 0);
    if (e) ['mousedown', 'mouseup', 'click'].forEach((t) => e.dispatchEvent(new MouseEvent(t, { bubbles: true })));
  });
  await page.waitForTimeout(2500);
  await page.evaluate(() => {
    const b = [...document.querySelectorAll('button,span')].find((x) => /^(确定|确认)$/.test((x.innerText || '').trim()) && x.offsetParent);
    if (b) b.click();
  });
  await page.waitForTimeout(5000);
  return { platform: 'csdn', added: clicked, skipped: titles.filter((t) => !clicked.includes(t)) };
}

// ---------- 知乎:收录内容 → 按文章 token 点「收录」 ----------
async function zhihuCollect(page, ids, titlesById) {
  await page.goto(COLUMNS.zhihu.url, { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForTimeout(4500);
  await page.evaluate(() => {
    const el = [...document.querySelectorAll('button,span[role=button],div[role=button]')].find((e) => (e.innerText || '').trim() === '收录内容');
    if (el) ['mousedown', 'mouseup', 'click'].forEach((t) => el.dispatchEvent(new MouseEvent(t, { bubbles: true })));
  });
  await page.waitForTimeout(4500);
  for (let i = 0; i < 12; i++) {
    const before = await page.evaluate(() => document.querySelectorAll('a.css-2x3tle').length);
    await page.evaluate(() => {
      [...document.querySelectorAll('*')].filter((d) => d.scrollHeight > d.clientHeight + 150 && d.clientHeight > 200).forEach((c) => { c.scrollTop = c.scrollHeight; });
      window.scrollTo(0, document.body.scrollHeight);
    });
    await page.waitForTimeout(800);
    const after = await page.evaluate(() => document.querySelectorAll('a.css-2x3tle').length);
    if (after === before) break;
  }
  const added = [];
  for (const id of ids) {
    const r = await page.evaluate((tok) => {
      for (const row of document.querySelectorAll('a.css-2x3tle')) {
        let t = '';
        try { t = JSON.parse(row.getAttribute('data-za-extra-module') || '{}')?.card?.content?.token || ''; } catch (e) {}
        if (String(t) !== tok) continue;
        const btn = row.querySelector('button');
        if (!btn) return { ok: false, label: 'no-button' };
        const label = (btn.innerText || '').trim();
        if (label !== '收录') return { ok: false, label };
        ['mousedown', 'mouseup', 'click'].forEach((x) => btn.dispatchEvent(new MouseEvent(x, { bubbles: true })));
        return { ok: true, label };
      }
      return { ok: false, label: 'not-in-picker' };
    }, String(id));
    if (r.ok) added.push(id);
    await page.waitForTimeout(1300);
  }
  return { platform: 'zhihu', added: added.map((i) => titlesById[i] || i), skipped: ids.filter((i) => !added.includes(i)).map((i) => titlesById[i] || i) };
}

// ---------- 掘金:专栏编辑页 → 添加文章(候选列表由平台给,空则说明尚不可加) ----------
async function juejinCollect(page, titles) {
  await page.goto(COLUMNS.juejin.url, { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForTimeout(7000);
  await page.evaluate(() => {
    const el = [...document.querySelectorAll('button,div,span')].find((e) => (e.innerText || '').trim() === '添加文章' && e.offsetParent);
    if (el) ['mousedown', 'mouseup', 'click'].forEach((t) => el.dispatchEvent(new MouseEvent(t, { bubbles: true })));
  });
  await page.waitForTimeout(5000);
  const hasCandidates = await page.evaluate(() => !(document.querySelector('[class*=modal__body]')?.innerText || '').includes('这里什么都没有'));
  if (!hasCandidates) return { platform: 'juejin', added: [], skipped: titles, note: '平台候选列表为空(专栏审核/可见性未就绪),需稍后重试' };
  const clicked = await page.evaluate(async (ts) => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const hit = [];
    for (const t of ts) {
      const row = [...document.querySelectorAll('[class*=modal] li, [class*=modal] [class*=item]')].find((e) => (e.innerText || '').includes(t));
      if (!row) continue;
      const box = row.querySelector('input[type=checkbox]');
      if (box && !box.checked) { box.click(); hit.push(t); await sleep(150); }
    }
    return hit;
  }, titles);
  if (clicked.length) {
    await page.evaluate(() => {
      const b = [...document.querySelectorAll('[class*=modal] button')].find((x) => /^(确定|移动|确认)$/.test((x.innerText || '').trim()));
      if (b) b.click();
    });
    await page.waitForTimeout(4000);
  }
  return { platform: 'juejin', added: clicked, skipped: titles.filter((t) => !clicked.includes(t)) };
}

(async () => {
  const titles = lessons.map(lessonTitle);
  const zhihuIds = lessons.map((n) => reg[String(n)]?.zhihu).filter(Boolean);
  const titlesById = {};
  lessons.forEach((n) => { if (reg[String(n)]?.zhihu) titlesById[String(reg[String(n)].zhihu)] = lessonTitle(n); });

  const ctx = await chromium.launchPersistentContext(PROFILE, { headless: true, viewport: { width: 1480, height: 1200 } });
  const page = ctx.pages()[0] || await ctx.newPage();
  const results = [];
  try {
    if (!onlyPlatform || onlyPlatform === 'csdn') results.push(await csdnCollect(page, titles));
    if (!onlyPlatform || onlyPlatform === 'zhihu') results.push(await zhihuCollect(page, zhihuIds, titlesById));
    if (!onlyPlatform || onlyPlatform === 'juejin') results.push(await juejinCollect(page, titles));
  } finally {
    await ctx.close();
  }
  console.log(JSON.stringify({ lessons, columns: COLUMNS, results }, null, 1));
})();
