#!/usr/bin/env node
/**
 * tools/roadmap_check.js —— 推理链（.roadmap）结构自检（离线，零依赖）
 *
 * 为什么有它：`20-content-rules.md` §8 维度 1 的「推理链第一性原理 / 正交插入 / 空白纸重建」
 * 此前**没有任何机械执行者**，全靠人判。其中三件事**其实有唯一答案**，不该再占用人的注意力：
 *   ① 结构完整性：节点数 = 箭头数 + 1（链是连通的，不是并列卡片堆）
 *   ② 编号连续性：rn-num 必须是 1..N，不重不漏（读者按编号复述，跳号即断链）
 *   ③ 标题声称与事实一致：标题写"6 步"就必须真有 6 个节点；写"X 步 + Y 条支链"
 *      就必须真的有"支链"节点。**这一条曾经真的错过**（第 1 课标题写"主线 4 步 +2 支链"，
 *      若只数主线会误判；而若标题写错步数，读者拿到的地图就是错的）。
 *
 * 明确**不做**（需语义，硬造会误报——见 30-dev-rules §8.1）：
 *   · 正交插入检测（"这一步是不是上一步逼出来的"）
 *   · 空白纸重建（节点之间是否真的可复述）
 *   · 连接词是否恰当（"所以"用得对不对）
 *   这三项仍由 `card-review` 第 3 步与盲审「语义与逻辑」视角人判。
 *
 * 用法：
 *   node tools/roadmap_check.js                # 全课检查（只报 WARN，不设 FAIL，避免旧课全红）
 *   node tools/roadmap_check.js --lesson 49    # 单课
 *   node tools/roadmap_check.js --strict       # 结构错误升为 FAIL（新课交付前用）
 *   node tools/roadmap_check.js --selftest     # 负向自测：证明坏结构能被抓到
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const argv = process.argv.slice(2);
const STRICT = argv.includes('--strict');
const SELFTEST = argv.includes('--selftest');
const LESSON = (() => {
  const eq = argv.find((a) => a.startsWith('--lesson='));
  if (eq) return eq.split('=')[1];
  const i = argv.indexOf('--lesson');
  return i >= 0 ? argv[i + 1] : null;
})();

const plain = (s) => String(s || '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

/** 解析一课的 roadmap，返回结构信息；解析失败返回 { error } */
function parseRoadmap(html) {
  const tM = html.match(/<div class="roadmap-title">([\s\S]*?)<\/div>/);
  const start = html.indexOf('class="roadmap-flow"');
  if (start < 0) return { error: '找不到 .roadmap-flow' };
  let end = html.indexOf('class="meta-tags"', start);
  if (end < 0) end = html.indexOf('class="card ', start);
  if (end < 0) end = Math.min(html.length, start + 20000);
  const flow = html.slice(start, end);

  const nodes = [...flow.matchAll(/<span class="rn-num">([\s\S]*?)<\/span>([\s\S]*?)(?=<span class="rn-num">|$)/g)]
    .map((m) => ({ numRaw: plain(m[1]), text: plain(m[2]) }));
  const arrows = (flow.match(/class="roadmap-arrow"/g) || []).length;
  const title = tM ? plain(tM[1]) : '';
  return { title, nodes, arrows };
}

/** 结构判定：返回 { level: 'OK'|'WARN', issues: [] } */
function judge(r) {
  const issues = [];
  if (r.error) return { level: 'WARN', issues: [r.error] };
  const n = r.nodes.length;
  if (n === 0) return { level: 'WARN', issues: ['未解析到任何 roadmap 节点'] };

  // ① 连通性：箭头 = 节点 - 1
  if (r.arrows !== n - 1) issues.push(`箭头 ${r.arrows} ≠ 节点 ${n} - 1（链不连通或有并列未标注）`);

  // ② 编号连续 1..N
  const nums = r.nodes.map((x) => Number(x.numRaw));
  const bad = nums.filter((v, i) => v !== i + 1);
  if (bad.length) issues.push(`rn-num 不是 1..${n} 连续：实际 [${nums.join(',')}]`);

  // ③ 标题声称 vs 事实
  const branchCount = r.nodes.filter((x) => /支链/.test(x.text)).length;
  const stepM = r.title.match(/(\d+)\s*步/);
  if (stepM) {
    const claimed = Number(stepM[1]);
    // 标题可能称"主线 X 步"或"N 步"；合法值：节点总数，或（节点总数 - 支链数）
    const ok = claimed === n || claimed === n - branchCount;
    if (!ok) issues.push(`标题称「${stepM[0]}」，但节点 ${n}、支链 ${branchCount}（应等于 ${n} 或 ${n - branchCount}）`);
  }
  const branchClaim = /(\d+)\s*条支链/.test(r.title);
  if (branchClaim) {
    const cm = r.title.match(/(\d+)\s*条支链/);
    if (Number(cm[1]) !== branchCount) issues.push(`标题称「${cm[1]} 条支链」，实际含"支链"字样节点 ${branchCount} 个`);
  }
  return { level: issues.length ? 'WARN' : 'OK', issues };
}

if (SELFTEST) {
  const cases = [
    {
      name: '正常：6 节点 5 箭头、编号连续、标题 6 步',
      html: '<div class="roadmap-title">🗺 本节推理链（6 步：a→b）</div><div class="roadmap-flow">'
        + Array.from({ length: 6 }, (_, i) => `<div class="roadmap-node"><span class="rn-num">${i + 1}</span><span class="rn-text">因为所以</span></div>`).join('<div class="roadmap-arrow">↓</div>')
        + '</div><div class="meta-tags"></div>',
      expect: 'OK',
    },
    {
      name: '坏：箭头少一个（链断了）',
      html: '<div class="roadmap-title">6 步</div><div class="roadmap-flow">'
        + Array.from({ length: 6 }, (_, i) => `<div class="roadmap-node"><span class="rn-num">${i + 1}</span><span class="rn-text">x</span></div>`).join('<div class="roadmap-arrow">↓</div>')
        + '</div><div class="meta-tags"></div>',
      // 6 节点之间只有 5 个箭头是合法的；这里 join 产生 5 个箭头 → OK。构造断开需人为少一个：
      inject: (h) => h.replace('<div class="roadmap-arrow">↓</div>', ''),
      expect: 'WARN',
    },
    {
      name: '坏：编号跳号 1,2,4',
      html: '<div class="roadmap-title">3 步</div><div class="roadmap-flow">'
        + ['1', '2', '4'].map((n) => `<div class="roadmap-node"><span class="rn-num">${n}</span><span class="rn-text">x</span></div>`).join('<div class="roadmap-arrow">↓</div>')
        + '</div><div class="meta-tags"></div>',
      expect: 'WARN',
    },
    {
      name: '坏：标题称 6 步但只有 4 节点',
      html: '<div class="roadmap-title">6 步</div><div class="roadmap-flow">'
        + ['1', '2', '3', '4'].map((n) => `<div class="roadmap-node"><span class="rn-num">${n}</span><span class="rn-text">x</span></div>`).join('<div class="roadmap-arrow">↓</div>')
        + '</div><div class="meta-tags"></div>',
      expect: 'WARN',
    },
    {
      name: '坏：标题称 2 条支链但实际 0 个',
      html: '<div class="roadmap-title">4 步 + 2 条支链</div><div class="roadmap-flow">'
        + ['1', '2', '3', '4'].map((n) => `<div class="roadmap-node"><span class="rn-num">${n}</span><span class="rn-text">x</span></div>`).join('<div class="roadmap-arrow">↓</div>')
        + '</div><div class="meta-tags"></div>',
      expect: 'WARN',
    },
  ];
  let pass = 0;
  for (const c of cases) {
    const html = c.inject ? c.inject(c.html) : c.html;
    const r = judge(parseRoadmap(html));
    const ok = r.level === c.expect;
    console.log(`${ok ? 'PASS' : 'MISS'}  ${c.name} → ${r.level}${r.issues.length ? ' | ' + r.issues[0] : ''}`);
    if (ok) pass++;
  }
  console.log(`\n=== 负向自测 ===\n  ${pass}/${cases.length} 符合预期`);
  process.exit(pass === cases.length ? 0 : 1);
}

const man = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/lessons/manifest.json'), 'utf8'));
const targets = LESSON ? man.lessons.filter((L) => String(L.id) === String(LESSON)) : man.lessons;
let warn = 0, ok = 0;
console.log('\n推理链结构检查 roadmap_check.js\n');
for (const L of targets) {
  const html = fs.readFileSync(path.join(ROOT, 'src/lessons', L.file), 'utf8');
  const r = judge(parseRoadmap(html));
  const label = `第${L.display}课 id=${L.id}`;
  if (r.level === 'OK') { ok++; console.log(`  [PASS] ${label}`); }
  else {
    warn++;
    console.log(`  [${STRICT ? 'FAIL' : 'WARN'}] ${label} — ${r.issues.join('；')}`);
  }
}
console.log(`\nPASS ${ok}   ${STRICT ? 'FAIL' : 'WARN'} ${warn}`);
console.log('说明：本脚本只查「结构完整性 / 编号连续 / 标题声称一致」；正交插入与空白纸重建仍需人判（20-content-rules §8 维度1）。');
process.exit(STRICT && warn ? 1 : 0);
