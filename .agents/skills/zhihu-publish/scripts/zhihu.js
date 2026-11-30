#!/usr/bin/env node
// 知乎:默认只存草稿;明确授权后可用 publish 模式公开发布并回读。
// 用法:
//   node zhihu.js check                         检查登录态(无头)
//   node zhihu.js login                         未登录则弹出可见窗口等你登录,登录后自动退出
//   node zhihu.js draft <file.md> [articleId]   存草稿;带 articleId 则覆盖该草稿,不带则新建
//   node zhihu.js publish <file.md> <articleId> 发布(填话题后点「发布」);需用户明确授权
// 约定:md 第一行 "# 标题" 是标题,其余是正文。正文按 Markdown 转 HTML 后粘贴。
const fs = require('fs');
const os = require('os');
const path = require('path');

function loadPlaywright() {
  const roots = [process.cwd(), path.resolve(__dirname, '../../../..')];
  for (const r of roots) {
    try { return require(require.resolve('playwright', { paths: [r] })); } catch (e) { /* try next */ }
  }
  console.error('找不到 playwright:先在仓库根执行 npm install');
  process.exit(2);
}
const { chromium } = loadPlaywright();

const PROFILE = process.env.PUBLISH_PROFILE || path.join(os.homedir(), '.llm_course_publish_profile');
const OUT = process.env.PUBLISH_OUT || os.tmpdir();
const HOME = 'https://www.zhihu.com/';
const NEED = ['z_c0']; // 登录标志 cookie(只比对名字,不打印值)

async function loggedIn(ctx) {
  const names = new Set((await ctx.cookies(HOME)).map((c) => c.name));
  return NEED.every((n) => names.has(n));
}

// ---- 最小 Markdown -> HTML:标题/表格/列表/段落/加粗/行内码/链接 ----
function esc(s) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
function inline(s) {
  return esc(s)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\*([^*]+)\*/g, '<em>$1</em>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2">$1</a>');
}
function cells(line) {
  return line.replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
}
function mdToHtml(md) {
  const lines = md.split('\n');
  const out = [];
  let i = 0;
  while (i < lines.length) {
    const l = lines[i];
    if (!l.trim()) { i++; continue; }
    const h = l.match(/^(#{1,6})\s+(.*)$/);
    if (h) { const n = h[1].length; out.push(`<h${n}>${inline(h[2])}</h${n}>`); i++; continue; }
    if (/^\|/.test(l) && /^\|[\s:|-]+\|?$/.test(lines[i + 1] || '')) {
      const head = cells(l);
      const body = [];
      i += 2;
      while (i < lines.length && /^\|/.test(lines[i])) { body.push(cells(lines[i])); i++; }
      const th = head.map((c) => `<th>${inline(c)}</th>`).join('');
      const trs = body.map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`).join('');
      out.push(`<table><thead><tr>${th}</tr></thead><tbody>${trs}</tbody></table>`);
      continue;
    }
    if (/^[-*]\s+/.test(l)) {
      const items = [];
      while (i < lines.length && /^[-*]\s+/.test(lines[i])) { items.push(lines[i].replace(/^[-*]\s+/, '')); i++; }
      out.push(`<ul>${items.map((t) => `<li>${inline(t)}</li>`).join('')}</ul>`);
      continue;
    }
    if (/^\d+\.\s+/.test(l)) {
      const items = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i])) { items.push(lines[i].replace(/^\d+\.\s+/, '')); i++; }
      out.push(`<ol>${items.map((t) => `<li>${inline(t)}</li>`).join('')}</ol>`);
      continue;
    }
    const buf = [];
    while (i < lines.length && lines[i].trim() && !/^(#{1,6}\s|\||[-*]\s|\d+\.\s)/.test(lines[i])) { buf.push(lines[i]); i++; }
    out.push(`<p>${inline(buf.join(''))}</p>`);
  }
  return out.join('\n');
}

// 解析 docs/csdn-优化方案.md：按文件名取该课的摘要与标签（数据源唯一，不在此处重造）。
function parsePlan(file) {
  const planPath = path.resolve(__dirname, '../../../..', 'docs', 'csdn-优化方案.md');
  if (!fs.existsSync(planPath)) return { summary: '', tags: [] };
  const text = fs.readFileSync(planPath, 'utf-8');
  const base = path.basename(file);
  const idx = text.indexOf('## ' + base);
  if (idx < 0) return { summary: '', tags: [] };
  const nextIdx = text.indexOf('\n## ', idx + 1);
  const section = text.slice(idx, nextIdx < 0 ? undefined : nextIdx);
  const sum = (section.match(/-\s*\*\*摘要\*\*：([^\n]*)/) || [])[1];
  const tagLine = (section.match(/-\s*\*\*标签\*\*：([^\n]*)/) || [])[1] || '';
  const tags = [...tagLine.matchAll(/`([^`]+)`/g)].map((m) => m[1]).filter(Boolean);
  return { summary: sum ? sum.trim() : '', tags };
}

// 发布后知乎可能另建一篇，ID 会变：先看 URL，再按标题到创作中心列表取最新一篇。
async function findArticleIdByTitle(ctx, title) {
  const p = await ctx.newPage();
  try {
    await p.goto('https://www.zhihu.com/creator/manage/creation/all', { waitUntil: 'domcontentloaded', timeout: 60000 });
    await p.waitForTimeout(7000);
    const want = (title || '').replace(/\s+/g, '');
    return await p.evaluate((want) => {
      let found = null;
      document.querySelectorAll('a[href*="/p/"]').forEach((a) => {
        const m = a.href.match(/\/p\/(\d+)/);
        const txt = (a.innerText || '').replace(/\s+/g, '');
        if (m && txt && txt === want) { if (!found || Number(m[1]) > Number(found)) found = m[1]; }
      });
      return found;
    }, want);
  } finally { await p.close(); }
}

// 发布：填话题后点「发布」，以公开页实际链接回写（ID 可能与草稿不同）。
async function publish(ctx, file, articleId) {
  if (!articleId) { console.error('用法: node zhihu.js publish <file.md> <草稿ID>'); process.exitCode = 2; return; }
  const raw = fs.readFileSync(file, 'utf-8').split('\n');
  const title = raw[0].replace(/^#\s*/, '').trim();
  const plan = parsePlan(file);
  console.log(`计划: 标题="${title}" | 话题=[${plan.tags.slice(0, 3).join(', ')}]`);

  const page = await ctx.newPage();
  await page.goto(`https://zhuanlan.zhihu.com/p/${articleId}/edit`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(9000);
  const before = await page.evaluate(() => ({
    title: (document.querySelector('textarea[placeholder*="请输入标题"]') || {}).value || '',
    chars: (document.querySelector('.public-DraftEditor-content') || {}).innerText ? document.querySelector('.public-DraftEditor-content').innerText.length : 0,
  }));
  console.log(`发布前正文: ${before.chars} 字符 | 标题${before.title === title ? '一致' : '不一致'}`);
  if (before.title !== title || before.chars < 500) {
    console.error('草稿标题或正文不正确，停止发布');
    process.exitCode = 1; await page.close(); return;
  }

  // 话题（知乎的「标签」）：能搜到的才加，最多 3 个
  const added = [];
  for (const tag of plan.tags) {
    if (added.length >= 3) break;
    try {
      const addBtn = page.getByText('添加话题', { exact: true }).first();
      if (await addBtn.count()) { await addBtn.click(); await page.waitForTimeout(900); }
      const box = page.locator('input[placeholder="搜索话题..."]').first();
      if (!(await box.count())) continue;
      await box.click();
      await page.keyboard.type(tag, { delay: 100 });
      await page.waitForTimeout(2500);
      const opt = page.locator('button').filter({ hasText: new RegExp('^' + tag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$') }).first();
      if (await opt.count()) { await opt.click(); added.push(tag); await page.waitForTimeout(1200); }
      else { await page.keyboard.press('Escape').catch(() => {}); console.log(`话题「${tag}」: 知乎无精确匹配，跳过`); }
    } catch (e) { console.log(`话题「${tag}」: ${e.message.split('\n')[0]}`); }
  }
  console.log('已添加话题:', JSON.stringify(added));

  // 点「发布」/「更新」（右下角 primary 按钮，不是工具栏里的图标按钮）；新版编辑器对已发布文章显示「更新」
  const pub = page.locator('button.Button--primary').filter({ hasText: /^(发布|更新)$/ }).last();
  if (!(await pub.count())) { console.error('未找到「发布」按钮'); process.exitCode = 1; await page.close(); return; }
  await pub.click();
  await page.waitForTimeout(6000);

  // 可能弹确认框
  const confirm = page.locator('button.Button--primary').filter({ hasText: /^(确认发布|发布|确定|更新)$/ }).last();
  const txt = await page.evaluate(() => document.body.innerText.slice(-400));
  if (/确认发布|确定发布/.test(txt) && (await confirm.count())) {
    await confirm.click();
    await page.waitForTimeout(8000);
  }
  await page.screenshot({ path: path.join(OUT, 'zhihu_published.png') });

  let publicId = null;
  for (let i = 0; i < 15; i++) {
    const m = page.url().match(/\/p\/(\d+)(?!\/edit)/);
    if (m && m[1] !== articleId) { publicId = m[1]; break; }
    if (m && !/\/edit/.test(page.url())) { publicId = m[1]; break; }
    await page.waitForTimeout(2000);
  }
  console.log('发布后 URL:', page.url());
  if (!publicId) publicId = await findArticleIdByTitle(ctx, title);
  if (!publicId) publicId = articleId;
  console.log('公开链接:', `https://zhuanlan.zhihu.com/p/${publicId}`);
  await page.close();

  // 回读公开页
  const p2 = await ctx.newPage();
  const resp = await p2.goto(`https://zhuanlan.zhihu.com/p/${publicId}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await p2.waitForTimeout(4000);
  const rb = await p2.evaluate(() => ({
    title: (document.querySelector('h1') || {}).innerText || document.title,
    chars: document.body.innerText.length,
  }));
  const status = resp ? resp.status() : 0;
  const ok = status === 200 && rb.chars > 1000;
  console.log(`回读: status=${status}, 标题="${(rb.title || '').trim().slice(0, 60)}", 正文 ${rb.chars} 字符 → ${ok ? '通过' : '未通过'}`);
  if (!ok) process.exitCode = 1;
  await p2.close();
}

async function draft(ctx, file, articleId) {
  const raw = fs.readFileSync(file, 'utf-8').split('\n');
  const title = raw[0].replace(/^#\s*/, '').trim();
  const body = mdToHtml(raw.slice(1).join('\n').trim());
  const page = await ctx.newPage();
  const url = articleId ? `https://zhuanlan.zhihu.com/p/${articleId}/edit` : 'https://zhuanlan.zhihu.com/write';
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(6000);

  const ti = page.locator('textarea[placeholder*="请输入标题"]').first();
  await ti.click();
  await ti.fill(title);
  await page.waitForTimeout(500);

  const ed = page.locator('.public-DraftEditor-content').first();
  await ed.click();
  if (articleId) {
    // 覆盖已有草稿:先清空编辑器,否则粘贴内容会追加到原文后面。
    // Draft.js 里第一次 Cmd+A 往往只选中当前块,需要连按两次再删除;删完回读长度确认真的空了。
    for (let i = 0; i < 3; i++) {
      await ed.click();
      await page.keyboard.press(process.platform === 'darwin' ? 'Meta+A' : 'Control+A');
      await page.waitForTimeout(300);
      await page.keyboard.press(process.platform === 'darwin' ? 'Meta+A' : 'Control+A');
      await page.keyboard.press('Backspace');
      await page.waitForTimeout(700);
      const left = await page.evaluate(() => (document.querySelector('.public-DraftEditor-content') || {}).innerText || '');
      if (!left.trim()) break;
      if (i === 2) {
        console.error(`清空失败:编辑器仍剩 ${left.trim().length} 字符,停止覆盖以免内容重复`);
        process.exitCode = 1; await page.close(); return;
      }
    }
  }
  // Draft.js 的粘贴走 onPaste,必须带 text/html 才会保留标题/表格/列表结构
  await page.evaluate((html) => {
    const el = document.querySelector('.public-DraftEditor-content');
    const dt = new DataTransfer();
    dt.setData('text/html', html);
    dt.setData('text/plain', el.innerText);
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  }, body);
  await page.waitForTimeout(3000);

  // 知乎自动保存:URL 会变成 /p/<id>/edit
  let id = null;
  const end = Date.now() + 40000;
  while (Date.now() < end) {
    const m = page.url().match(/\/p\/(\d+)/);
    if (m) { id = m[1]; break; }
    await page.waitForTimeout(2000);
  }
  await page.screenshot({ path: path.join(OUT, 'zhihu_draft.png'), fullPage: false });
  console.log('截图:', path.join(OUT, 'zhihu_draft.png'));
  if (!id) { console.log('警告:URL 里没有草稿 id,可能没保存成功。当前 URL:', page.url()); process.exitCode = 1; return; }

  console.log('草稿链接:', `https://zhuanlan.zhihu.com/p/${id}/edit`);

  // 回读:新开页面读服务器上的草稿
  const p2 = await ctx.newPage();
  await p2.goto(`https://zhuanlan.zhihu.com/p/${id}/edit`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await p2.waitForTimeout(8000);
  const r = await p2.evaluate(() => {
    const t = document.querySelector('textarea[placeholder*="请输入标题"]');
    const e = document.querySelector('.public-DraftEditor-content');
    return { title: t ? t.value.trim() : '', chars: e ? e.innerText.length : 0, lines: e ? e.innerText.split('\n').length : 0 };
  });
  const ok = r.title === title && r.chars > 500;
  console.log(`回读: 标题${r.title === title ? '一致' : '不一致'},${r.lines} 行 / ${r.chars} 字符 →`, ok ? '通过' : '未通过');
  if (!ok) process.exitCode = 1;
}

(async () => {
  const [mode, file, articleId] = process.argv.slice(2);
  if (mode === 'login') {
    let ctx = await chromium.launchPersistentContext(PROFILE, { headless: true });
    const ok = await loggedIn(ctx);
    await ctx.close();
    if (ok) { console.log('知乎 已登录,无需弹窗'); return; }
    ctx = await chromium.launchPersistentContext(PROFILE, { headless: false, viewport: null });
    const page = await ctx.newPage();
    await page.goto('https://www.zhihu.com/signin').catch(() => {});
    console.log('已弹出浏览器,请在窗口里登录知乎(最长等待 10 分钟)...');
    const end = Date.now() + 10 * 60 * 1000;
    while (Date.now() < end && !(await loggedIn(ctx))) await new Promise((r) => setTimeout(r, 3000));
    console.log((await loggedIn(ctx)) ? '登录成功' : '超时未登录');
    await ctx.close();
    return;
  }
  const ctx = await chromium.launchPersistentContext(PROFILE, { headless: true, viewport: { width: 1400, height: 900 } });
  try {
    if (mode === 'check') console.log('知乎', (await loggedIn(ctx)) ? '已登录' : '未登录');
    else if (mode === 'publish') {
      if (!file || !articleId) { console.error('用法: node zhihu.js publish <file.md> <草稿ID>'); process.exitCode = 2; }
      else if (!(await loggedIn(ctx))) { console.error('知乎 未登录,先运行: node zhihu.js login'); process.exitCode = 3; }
      else await publish(ctx, path.resolve(file), articleId);
    }
    else if (mode === 'draft') {
      if (!file) { console.error('用法: node zhihu.js draft <file.md> [articleId]'); process.exitCode = 2; }
      else if (!(await loggedIn(ctx))) { console.error('知乎 未登录,先运行: node zhihu.js login'); process.exitCode = 3; }
      else await draft(ctx, path.resolve(file), articleId);
    } else { console.error('模式应为 check | login | draft | publish'); process.exitCode = 2; }
  } catch (e) { console.error('ERR', e.message.split('\n')[0]); process.exitCode = 1; }
  await ctx.close();
})();
