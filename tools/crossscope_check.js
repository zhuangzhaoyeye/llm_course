#!/usr/bin/env node
/**
 * tools/crossscope_check.js —— 跨课数值口径一致性检查（离线，零依赖）
 *
 * 为什么有它：第 6 方盲审在 28 课里查出**最高频的一类 P1 是跨课/课内数值口径冲突**
 * （第 9 课记 512 张、第 13 课记 576 张；同一量两课取值相反）。这类冲突**判据唯一**，
 * 属于"有唯一正确答案 → 该固化成脚本"（见 30-dev-rules §8.1）。
 *
 * 事实源是 `docs/scope-table.json`（人维护的数据，不是代码）：
 *   新增一个口径 = 往表里加一条，不改本脚本。
 *
 * 用法：
 *   node tools/crossscope_check.js              # 全课扫描
 *   node tools/crossscope_check.js --list       # 只列出各口径在每课的取值集合（发现用）
 *   node tools/crossscope_check.js --selftest   # 负向自测：喂错值，证明正则没被收紧成失明
 *   exit 1 表示存在口径外取值
 *
 * 负向自测的存在理由（2026-11-30）：本轮为消除误配收紧了 6 条正则，
 * 而 30-dev-rules 规定「放宽判定必须附负向自测」。--selftest 给每条口径喂一句
 * 「口吻正常、数值错」的假句子，要求正则仍能捕获到口径外取值——否则说明收紧过了头。
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const table = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/scope-table.json'), 'utf8'));
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/lessons/manifest.json'), 'utf8'));
const listOnly = process.argv.includes('--list');
const selfTest = process.argv.includes('--selftest');

// 关键：先剥掉 HTML 标签再匹配。
// 教训（本轮实测）：口径短语常被 <b>/<span> 包住（如「75 个 <b>Kaggle</b> 竞赛」），
// 直接对原始 HTML 用正则会**失配**或**误配**——检查器失明比没有检查更糟。
const strip = (s) => s.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ');

// 每条口径一句假句子：措辞仿真、只有数值错。要求正则仍能捕获到该错值。
const FAKES = {
  'Llama 2 预训练语料量': 'Llama 2 用了 3T token 做预训练。',
  'GPT-3 参数量': 'GPT-3 有 177B 参数。',
  '405B 配置的并行卡数': 'Llama 3.1 405B 的推荐配置是 2048 张卡。',
  'MLE-bench 竞赛题数': 'MLE-bench 收集了 90 个 Kaggle 竞赛。',
  'Llama 2 7B 参数量': 'Llama 2 7B 的总参数约 6.9B。',
  '7B 全参微调训练状态显存': '7B 全参微调需要 96 GB 显存。',
  'H100 SXM 显存': 'H100 SXM 有 96 GB 显存。',
  'H100 SXM 显存带宽': 'H100 SXM 的带宽是 8 TB/s。',
  'Llama 2 70B 层数': 'Llama 2 70B 有 96 层。',
  'ToT 在 Game of 24 的准确率': 'ToT（b = 5，每步留 5 条）在 Game of 24 上做到 60% 的成功率。',
  'InstructGPT 1.3B 与 175B 的偏好对比': '1.3B 的 PPO 模型在偏好上胜过 200B 的 GPT-3。',
  '多智能体相对普通对话的 token 倍数': '多智能体比普通对话多消耗 30× 的 token。',
};

if (selfTest) {
  let pass = 0;
  const miss = [];
  for (const sc of table.scopes) {
    const fake = FAKES[sc.name];
    if (!fake) { miss.push(`「${sc.name}」缺假句子`); continue; }
    const re = new RegExp(sc.re, 'g');
    const s = strip(fake);
    let m; const vals = [];
    while ((m = re.exec(s)) !== null) vals.push(m[1]);
    const caught = vals.some((v) => v && !sc.allowed.includes(v));
    console.log(`${caught ? 'CATCH' : 'MISS '}  ${sc.name}  → [${vals.join(',')}]`);
    caught ? pass++ : miss.push(sc.name);
  }
  console.log(`\n=== 负向自测 ===\n  ${pass}/${table.scopes.length} 命中，${miss.length} 条失明`);
  miss.forEach((x) => console.log('  [失明] ' + x));
  process.exit(miss.length ? 1 : 0);
}

const fail = [];
for (const sc of table.scopes) {
  const re = new RegExp(sc.re, 'g');
  const perLesson = new Map();
  for (const { id } of manifest.lessons) {
    const html = strip(fs.readFileSync(path.join(ROOT, `src/lessons/lesson-${id}.html`), 'utf8'));
    const vals = [];
    let m;
    while ((m = re.exec(html)) !== null) vals.push(m[1]);
    if (!vals.length) continue;
    perLesson.set(id, vals);
    if (listOnly) continue;
    const bad = vals.filter((v) => !sc.allowed.includes(v));
    if (!bad.length) continue;
    const exempted = sc.exempt.some((w) => html.includes(w));
    if (exempted) continue;
    // 逐条报准位置：给出出现的课号与取值
    fail.push(`[FAIL] 口径「${sc.name}」— 第${id}课出现口径外取值 ${[...new Set(bad)].join('/')}（允许：${sc.allowed.join('/')}；豁免词：${sc.exempt.join('/') || '无'}）`);
  }
  if (listOnly) {
    const all = new Set();
    for (const v of perLesson.values()) v.forEach((x) => all.add(x));
    const tag = [...all].every((v) => sc.allowed.includes(v)) ? 'OK' : '⚠ 有口径外取值';
    console.log(`${tag}  ${sc.name}（允许 ${sc.allowed.join('/')}）`);
    for (const [id, vals] of [...perLesson].sort((a, b) => a[0] - b[0])) console.log(`     第${id}课: ${[...new Set(vals)].join(', ')}`);
  }
}

if (listOnly) process.exit(0);
console.log(`\n=== 跨课口径一致性 ===`);
console.log(`  口径表条目：${table.scopes.length}   违规：${fail.length}`);
fail.forEach((f) => console.log('  ' + f));
process.exit(fail.length ? 1 : 0);
