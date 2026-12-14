#!/usr/bin/env node
/**
 * claim_audit.js —— 断言级防复发门禁（2026-11-26 起）
 *
 * 解决的真实故障（第 36–43 课审查实测）：
 *   1) 事实行只贴一个 arXiv 链接就判 PASS，**根本没打开原文**，于是"动机/归属"写错也照样过关；
 *   2) 修复时改写出的**新句子没有任何核验行**，改完就跑绿；
 *   3) 为把因果链凑顺，大量使用「必须/唯一/永远/没法」等绝对化措辞，从不核对原文是否这么讲。
 *
 * 三条检查（针对"本轮改动"，旧行不追溯，避免一次性补几百行）：
 *   E2 绝对化措辞复核：抽出所有含「必须/唯一/永远/绝不/没法/不可能/一定/只能/毫无」的句子，
 *     台账须有「绝对化措辞复核」表：行数 ≥ 检出数、逐句覆盖；判 保留 须给摘录或链接，
 *      判 改写 须写出改写后的说法。
 *      **2026-11-30 分层**：E2 的原始意图是"核对原文是否真的这么讲"，所以只有**同时带
 *      归属/来源线索**（论文/原论文/研究/实验/官方/arXiv/Table/指南/文档/提出/发表/版本…）
 *      的绝对化句才是高危必修项。纯教学语境的绝对化（如「信息必须跨过这 12 个位置」
 *      「RNN 只能一个一个算」）没有"原文"可核对，纳入只会逼人写 386 行空台账——那是
 *      误报驱动的负担（实测：1–32 课 386 句里仅 34 句带归属，8.8%）。
 *      → 高危句必须逐句进表；语境句**按块抽样**，抽样结果写在同一节末尾即可。
 *   E3 本轮变更复核：与基线（上次核验时的内容）按**块**比对（正文段 / 计算块 /
 *      表格行 / 追问条），每一个改动过的块都必须在台账「本轮变更复核」表里有一行，
 *      定位用 `卡号/块类#序号`（如 `36-1/正文#2`），由 --draft 直接打印。
 *   E1 变更中的事实断言必须给出**原文摘录**（引号内 ≥12 字）或**可定位锚点**
 *      （§ / Table N / Figure N / Appendix / 附录）：只贴链接 = 没读原文。
 *
 * 为什么 E3 用块级而 review_check H4 用句子级：H4 是"全量台账"的覆盖要求（每张卡每句
 * 可核验断言都要有行）；E3 是"本轮增量"的复查要求，块级足以拦住"改了却没看"，
 * 又不会把一次措辞微调放大成几十行文书。
 *
 * 能力边界：本脚本只保证"该核的都留了证据"，不保证"证据支持结论"。语义仍靠人判。
 *
 * 用法：
 *   node tools/claim_audit.js --lesson 36 --seed tmp/backup-before-fix-20261126
 *        # 首次建档：用修复前的备份作为基线
 *   node tools/claim_audit.js --lesson 36            # 检查
 *   node tools/claim_audit.js --all                  # 检查所有已建档的课（未建档显示 SKIP）
 *   node tools/claim_audit.js --lesson 36 --draft    # 打印本轮变更块清单（用于补台账行）
 *   node tools/claim_audit.js --lesson 36 --stamp    # 检查通过后把当前内容写成新基线
 *   node tools/claim_audit.js --root <dir>           # 负向自测：换一个根目录
 *
 * 退出码：0 = 无 FAIL；1 = 有 FAIL。
 */
'use strict';

const fs = require('fs');
const path = require('path');

const argv = process.argv.slice(2);
const ROOT = argv.includes('--root')
  ? path.resolve(argv[argv.indexOf('--root') + 1])
  : path.resolve(__dirname, '..');
const ALL = argv.includes('--all');
const DRAFT = argv.includes('--draft');
const STAMP = argv.includes('--stamp');
const SEED = argv.includes('--seed') ? path.resolve(argv[argv.indexOf('--seed') + 1]) : null;
const LESSON = (() => {
  const eq = argv.find((a) => a.startsWith('--lesson='));
  if (eq) return eq.split('=')[1];
  const i = argv.indexOf('--lesson');
  return i >= 0 ? argv[i + 1] : null;
})();

const BASE_DIR = path.join(ROOT, 'reports', 'claim-baseline');
const REPORT_DIR = path.join(ROOT, 'reports');

// 绝对化措辞是"候选生成器"，不是完备检测器：命中即要求逐条核对原文，不命中不等于没问题。
const ABS = /必须|唯一|永远|绝不|没法|不可能|一定|只能|毫无/;
// 归属/来源线索：命中才构成"可核对原文"的绝对化断言（E2 高危项）。否则是教学语境句。
const ATTRIB = /论文|原论文|研究|实验|证明|报告|披露|官方|arXiv|Table|§|附录|指南|文档|提出|发表|首次|出自|版本/;
// 可核验信号（与 review_check H4 口径一致）
const CLAIM_SIGNAL = /[0-9０-９]|提出|发表|首次|出自|原论文|论文|版本|这就是/;
const ANCHOR = /§|Table\s*\d|Figure\s*\d|Fig\.\s*\d|Appendix|附录|表\s*\d|图\s*\d|Sec(tion)?\.?\s*\d/i;
const QUOTE = /["“”「『]([^"“”」』]{12,})["”」』]/;

const norm = (s) => String(s || '')
  .replace(/<[^>]+>/g, ' ')
  .replace(/&nbsp;|&amp;|&lt;|&gt;|&quot;/g, ' ')
  .replace(/[\s`*_|>#·、，。；：！？（）()【】\[\]“”"'「」『』—\-–…｜→←↑↓]/g, '')
  .toLowerCase();
const keyOf = (s, n = 40) => norm(s).slice(0, n);
const plain = (s) => String(s || '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
  .replace(/\s+/g, ' ').trim();

function loadQnA(shellPath) {
  if (!fs.existsSync(shellPath)) return null;
  const shell = fs.readFileSync(shellPath, 'utf8');
  const at = shell.indexOf('const allHardcodedQnA');
  if (at < 0) return null;
  const brace = shell.indexOf('{', at);
  let depth = 0, i = brace, quote = null;
  for (; i < shell.length; i++) {
    const c = shell[i];
    if (quote) { if (c === '\\') { i++; continue; } if (c === quote) quote = null; continue; }
    if (c === '"' || c === "'" || c === '`') { quote = c; continue; }
    if (c === '{') depth++;
    else if (c === '}' && --depth === 0) break;
  }
  try {
    // eslint-disable-next-line no-new-func
    return new Function('return ' + shell.slice(brace, i + 1) + ';')();
  } catch {
    return null;
  }
}

// ── 块抽取 ───────────────────────────────────────────────────────────────
const BLOCK_SPLIT = /(?=<tr\b|<[a-z][^>]*class="(?:content-section|calc-block|highlight-box|card-bg|analogy-block|compare-table|step)\b)/i;
const BLOCK_TYPE = [
  [/^<tr\b/i, '表格行'],
  [/class="content-section"/i, '正文'],
  [/class="calc-block"/i, '计算'],
  [/class="highlight-box"/i, '冲突'],
  [/class="card-bg"/i, '背景'],
  [/class="analogy-block"/i, '类比'],
  [/class="compare-table"/i, '对比'],
  [/class="step"/i, '步骤'],
];

/** 返回 [{pos, text}]；pos 形如 `36-1/正文#2` */
function contentBlocks(html) {
  const marks = [...html.matchAll(/<div class="card" data-card="([^"]+)"/g)];
  const out = [];
  marks.forEach((m, idx) => {
    const cardId = m[1];
    let s = html.slice(m.index, idx + 1 < marks.length ? marks[idx + 1].index : html.length);
    const at = s.indexOf('class="card-a"');
    if (at >= 0) s = s.slice(at);
    for (const mk of ['tab-bar', 'footer-nav']) {
      const k = s.indexOf(mk);
      if (k >= 0) s = s.slice(0, k);
    }
    const counter = {};
    s.split(BLOCK_SPLIT).forEach((part) => {
      const text = plain(part);
      if (text.length < 8 || !CLAIM_SIGNAL.test(text)) return;
      const type = (BLOCK_TYPE.find(([re]) => re.test(part)) || [, '正文'])[1];
      counter[type] = (counter[type] || 0) + 1;
      out.push({ pos: `${cardId}/${type}#${counter[type]}`, text, key: norm(text) });
    });
  });
  return out;
}

/** 追问按"条"作为块；pos 形如 `36-1/追问#3` */
function qnaBlocks(qna, id) {
  const out = [];
  const per = (qna && qna[String(id)]) || {};
  for (const card of Object.keys(per)) {
    (per[card] || []).forEach((item, i) => {
      const text = plain(item.a || '');
      if (!text) return;
      out.push({ pos: `${card}/追问#${i + 1}`, text, key: norm(text) });
    });
  }
  return out;
}

/** 从块里切出句子，用于绝对化措辞检查 */
function sentencesOf(blocks) {
  const out = [];
  for (const b of blocks) {
    const raw = b.text;
    raw.split(/[。！？；;]/)
      .map((s) => s.replace(/^(?:Step|第)\s*[0-9０-９]+\s*(?:步|：|:)?\s*/i, '').replace(/\s+/g, ' ').trim())
      .filter((s) => s.length > 5)
      .forEach((s) => out.push({ pos: b.pos, text: s }));
  }
  return out;
}

// ── 台账解析 ─────────────────────────────────────────────────────────────
function parseRows(md) {
  const lines = md.split('\n').map((l) => l.trim());
  const start = lines.findIndex((l) => /^\|\s*#\s*\|/.test(l));
  if (start < 0) return [];
  const out = [];
  for (let i = start; i < lines.length; i++) {
    const l = lines[i];
    if (!l.startsWith('|') || !l.endsWith('|')) break;
    const cells = l.slice(1, -1).split('|').map((c) => c.trim());
    if (cells[0] === '#' || /^-{2,}$/.test(cells[0])) continue;
    out.push(cells);
  }
  return out;
}

const verdictOf = (cell) => {
  const m = /^(PASS|WARN|ERROR)\b/i.exec(cell || '');
  return m ? m[1].toUpperCase() : null;
};

// ── 结果收集 ─────────────────────────────────────────────────────────────
let fail = 0, pass = 0, skip = 0;
const lines = [];
function rec(status, msg) {
  if (status === 'FAIL') fail++;
  else if (status === 'PASS') pass++;
  else skip++;
  lines.push(`  [${status}] ${msg}`);
}

function sectionOf(report, title) {
  const at = report.indexOf(title);
  return at < 0 ? null : report.slice(at);
}

function checkLesson(item, qna) {
  const id = String(item.id);
  const label = `第${item.display}课 id=${id}`;
  const reportPath = path.join(REPORT_DIR, `${id}-逐条核验.md`);
  const basePath = path.join(BASE_DIR, `${id}.json`);
  const htmlPath = path.join(ROOT, 'src/lessons', item.file);

  if (!fs.existsSync(reportPath)) { rec('FAIL', `${label} 缺 reports/${id}-逐条核验.md`); return; }
  const report = fs.readFileSync(reportPath, 'utf8');
  const html = fs.readFileSync(htmlPath, 'utf8');
  const blocks = [...contentBlocks(html), ...qnaBlocks(qna, id)];
  const sents = sentencesOf(blocks);

  // 建档（baseline）是启用条件：未建档的旧课不参与 E1/E2/E3，显示 SKIP。
  // 这不是豁免已发现的缺陷，而是"新一代标准从本课下次复核开始生效"的迁移口径；
  // 迁移进度本身是可见的（SKIP 计数会随建档逐课减少）。
  let base = null;
  if (SEED) {
    base = {
      blocks: contentBlocks(fs.readFileSync(path.join(SEED, item.file), 'utf8')),
      qna: qnaBlocks(loadQnA(path.join(SEED, 'shell.html')), id),
    };
  } else if (fs.existsSync(basePath)) {
    base = JSON.parse(fs.readFileSync(basePath, 'utf8'));
  }
  if (!base) {
    rec('SKIP', `${label} 未建档（无 reports/claim-baseline/${id}.json，且未给 --seed）→ E1/E2/E3 跳过`);
    return;
  }

  // ── E2 绝对化措辞复核 ─────────────────────────────────────────────────
  // 分层（2026-11-30）：只有"绝对化 + 带归属/来源线索"才是可核对原文的高危句，必须逐句进表；
  // 纯教学语境的绝对化没有原文可核，按块抽样即可（否则 1–32 课要补 386 行空台账）。
  const absAll = sents.filter((s) => ABS.test(s.text));
  const abs = absAll.filter((s) => ATTRIB.test(s.text));
  const contextOnly = absAll.length - abs.length;
  const sec = sectionOf(report, '绝对化措辞复核');
  if (!abs.length) {
    rec('PASS', `${label} E2 未检出高危绝对化（带归属/来源）句${contextOnly ? `；语境句 ${contextOnly} 句按块抽样` : ''}`);
  } else if (!sec) {
    rec('FAIL', `${label} E2 检出 ${abs.length} 句高危绝对化（带归属/来源），但台账无「绝对化措辞复核」一节${contextOnly ? `；另语境句 ${contextOnly} 句` : ''}`);
  } else {
    const rows = parseRows(sec).filter((c) => c.length >= 5);
    const secNorm = norm(sec);
    const missing = abs.filter((s) => !secNorm.includes(keyOf(s.text, 14)));
    const badVerdict = rows.filter((c) => !/^(保留|改写)/.test(c[3] || ''));
    const keepNoEvidence = rows.filter((c) => /^保留/.test(c[3] || '')
      && !/https?:\/\//.test(c[4] || '') && !QUOTE.test(c[4] || '')
      && !/本课定义|教学定义|示意|规则条款|定义式/.test(c[4] || ''));
    const rewriteEmpty = rows.filter((c) => /^改写/.test(c[3] || '') && norm(c[4]).length < 4);
    const bad = [];
    if (rows.length < abs.length) bad.push(`表行 ${rows.length} < 高危 ${abs.length}`);
    if (missing.length) bad.push(`未逐句覆盖：${missing.slice(0, 3).map((s) => `「${s.text.slice(0, 22)}…」`).join('、')}`);
    if (badVerdict.length) bad.push(`${badVerdict.length} 行判定不是 保留/改写`);
    if (keepNoEvidence.length) bad.push(`${keepNoEvidence.length} 行判「保留」却无摘录/链接`);
    if (rewriteEmpty.length) bad.push(`${rewriteEmpty.length} 行判「改写」却没写改写后的说法`);
    rec(bad.length ? 'FAIL' : 'PASS',
      `${label} E2 高危绝对化复核（${abs.length} 句${contextOnly ? `；语境 ${contextOnly} 句` : ''}）${bad.length ? ' — ' + bad.join('；') : ''}`);
  }

  // ── 变更块 ────────────────────────────────────────────────────────────
  const oldKeys = new Set([...(base.blocks || []), ...(base.qna || [])].map((b) => b.key));
  const changed = blocks.filter((b) => !oldKeys.has(b.key));

  if (DRAFT) {
    lines.push(`\n  —— ${label} 本轮变更块 ${changed.length} 个 ——`);
    changed.forEach((b, i) => lines.push(`  | ${i + 1} | ${b.pos} | ${b.text.slice(0, 80)} |  |  |  |`));
  }

  if (!changed.length) {
    rec('PASS', `${label} E3 本轮无变更块`);
  } else {
    const sec3 = sectionOf(report, '本轮变更复核');
    if (!sec3) {
      rec('FAIL', `${label} E3 本轮有 ${changed.length} 个变更块，但台账无「本轮变更复核」一节`);
    } else {
      const rows = parseRows(sec3).filter((c) => c.length >= 5);
      const secNorm = norm(sec3);
      const uncovered = changed.filter((b) => !secNorm.includes(norm(b.pos)));
      rec(uncovered.length ? 'FAIL' : 'PASS',
        `${label} E3 本轮变更块覆盖（${changed.length} 个）`
        + (uncovered.length
          ? ` — ${uncovered.length} 个未进台账，例：${uncovered.slice(0, 4).map((b) => `${b.pos}「${b.text.slice(0, 22)}…」`).join('、')}`
          : ''));

      // E1：变更表里判为"事实"的行必须带原文摘录或可定位锚点
      const factRows = rows.filter((c) => c.length >= 6 && c[3] === '事实');
      const noEvidence = factRows.filter((c) => !/https?:\/\//.test(c[5]) || !(QUOTE.test(c[5]) || ANCHOR.test(c[5])));
      rec(noEvidence.length ? 'FAIL' : 'PASS',
        `${label} E1 变更事实行带原文摘录/锚点（${factRows.length} 行）`
        + (noEvidence.length ? ` — ${noEvidence.length} 行证据不足，例：第 ${noEvidence[0][0]} 行（${noEvidence[0][1]}）` : ''));
    }
  }

  if (STAMP) {
    fs.mkdirSync(BASE_DIR, { recursive: true });
    fs.writeFileSync(basePath, JSON.stringify({
      lesson: id,
      note: '核验通过时的内容快照；下次改动据此比对"本轮变更块"',
      blocks: contentBlocks(html),
      qna: qnaBlocks(qna, id),
    }, null, 1));
    rec('PASS', `${label} 基线已更新（reports/claim-baseline/${id}.json）`);
  }
}

function main() {
  const manPath = path.join(ROOT, 'src/lessons/manifest.json');
  if (!fs.existsSync(manPath)) { console.error('找不到 manifest.json'); return 1; }
  const manifest = JSON.parse(fs.readFileSync(manPath, 'utf8'));
  const qna = loadQnA(path.join(ROOT, 'src/shell.html'));
  if (!qna) { console.error('无法解析 src/shell.html 的 allHardcodedQnA'); return 1; }

  let targets;
  if (ALL) targets = manifest.lessons;
  else {
    if (!LESSON) { console.error('用法：node tools/claim_audit.js --lesson <id> | --all'); return 1; }
    const L = manifest.lessons.find((x) => String(x.id) === String(LESSON));
    if (!L) { console.error(`manifest 中没有 id=${LESSON}`); return 1; }
    targets = [L];
  }

  console.log(`\n断言级防复发检查 claim_audit.js   范围: ${ALL ? '全部课程' : `id=${LESSON}`}${SEED ? `  基线来自 ${SEED}` : ''}\n`);
  for (const item of targets) checkLesson(item, qna);
  lines.forEach((l) => console.log(l));
  console.log('\n' + '─'.repeat(56));
  console.log(`PASS ${pass}   FAIL ${fail}   SKIP ${skip}`);
  if (fail) console.log('FAIL：变更块未复核 / 绝对化措辞未逐条核对 / 事实行没有原文摘录。');
  console.log('');
  return fail ? 1 : 0;
}

process.exit(main());
