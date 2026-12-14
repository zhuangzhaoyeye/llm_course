#!/usr/bin/env node
/**
 * tools/term_first_use.js —— 术语首现基线（离线，零依赖）
 *
 * 为什么有它：2026-11-30 归因显示，**术语无定义占缺陷的 10.4%（72 条）**，排第三。
 * 而 `20-content-rules.md` 第七节 #2「术语首次出现必须紧跟白话定义」此前**既无门禁、也无人判行**
 * ——按项目自己的判据（`20-content-rules.md` 第九节），这就是一条**声明式要求**，必然漂移。
 * 本脚本把这条要求变成**可复现的读数 + 可 diff 的基线**：
 *   · 按课号顺序算**全局首现**（跨课重复不算首现，避免"第 40 课又说一次 token"被误计）；
 *   · 首现处后 30 字内是否有白话标记（即/就是/指的是/称为/——/（ 等）；
 *   · 标记首现落在**课程头部**（学习目标 / 知识点标签 / 推理链，正文之前）还是**卡片正文**——
 *     2026-10-04 审计的结论正是"首现位置本身就在正文之前"，这是最容易被忽略的一类。
 *
 * 用途（不改任何内容）：
 *   node tools/term_first_use.js                 # 打印全局首现统计 + 裸用清单
 *   node tools/term_first_use.js --baseline      # 生成/刷新基线 docs/term-first-use.json
 *   node tools/term_first_use.js --lesson 49     # 只查某课（新课用：首现在本课且未解释即报出）
 *   node tools/term_first_use.js --json          # 机器可读
 *
 * 判据边界：这是**发现工具**，不是 FAIL 门禁。旧 48 课的首现问题登记为基线（grandfather），
 * 不追溯改文案；新课（49 起）只要有裸用就必须在写卡前补上白话定义，由人据清单确认。
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const man = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/lessons/manifest.json'), 'utf8'));
const argv = process.argv.slice(2);
const LESSON = (() => {
  const eq = argv.find((a) => a.startsWith('--lesson='));
  if (eq) return eq.split('=')[1];
  const i = argv.indexOf('--lesson');
  return i >= 0 ? argv[i + 1] : null;
})();
const BASELINE = argv.includes('--baseline');
const JSONOUT = argv.includes('--json');

// 词表只收「本课程真的会讲到的机制 / 缩写」；强制 \b 边界（否则 orm 会命中 transform）。
const TERMS = [
  'self-attention', 'cross-attention', 'attention', 'multi-head', 'softmax', 'argmax',
  'embedding', 'logits', 'temperature', 'gradient', 'backpropagation',
  'layer norm', 'layernorm', 'rmsnorm', 'ffn', 'residual', 'rope', 'rotary',
  'gqa', 'mqa', 'moe', 'kv cache', 'pagedattention', 'speculative decoding',
  'quantization', 'lora', 'qlora', 'distillation', 'pruning',
  'rlhf', 'dpo', 'grpo', 'ppo', 'sft', 'rlvr', 'orm', 'prm', 'rlaif', 'constitutional ai',
  'reward model', 'reward hacking', 'rag', 'rerank', 'react',
  'mcp', 'a2a', 'harness', 'guardrail', 'subagent', 'workflow', 'state machine',
  'perplexity', 'ppl', 'pass@k', 'flops', 'zero-1', 'zero-2', 'zero-3', 'fsdp',
  'tensor parallel', 'pipeline parallel', 'data parallel', 'context parallel', 'expert parallel',
  'activation recomputation', 'continuous batching', 'prefill', 'decode',
  'ttft', 'tpot', 'throughput', 'latency',
  'agent', 'chain-of-thought', 'cot', 'tree of thoughts', 'tot',
  'vlm', 'mllm', 'multimodal', 'clip', 'vit', 'tokenization', 'tokenizer', 'token',
];
const esc = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const TERM_RE = new RegExp(`\\b(${TERMS.map(esc).join('|')})\\b`, 'gi');
// 白话标记：术语之后 30 字内出现即视为已解释
const GLOSS = /即|就是|指的是|意思是|称为|也就是|换句话说|相当于|又叫|叫做|是指|表示|——|（|\(|＝|=/;
// 「释义在前」的同位语：如「首字延迟 TTFT」「对每一步打分的奖励模型 PRM」——中文名在前、术语在后
const APPOSITION_BEFORE = /[\u4e00-\u9fa5]{4,}[^，。；、]{0,2}$/;

const strip = (s) => s
  .replace(/<script[\s\S]*?<\/script>/gi, ' ')
  .replace(/<style[\s\S]*?<\/style>/gi, ' ')
  .replace(/<[^>]+>/g, ' ')
  .replace(/&nbsp;/g, ' ')
  .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/\s+/g, ' ');

/** 扫全课，返回全局首现表：term -> { lesson, term, glossed, region, snippet } */
function scan(lessons) {
  const first = new Map();
  for (const L of lessons) {
    const raw = fs.readFileSync(path.join(ROOT, `src/lessons/lesson-${L.id}.html`), 'utf8');
    const text = strip(raw);
    // 卡片正文起点：第一个 data-card= 出现的位置（之前是 lesson-intro）
    const cardStart = raw.indexOf('data-card=');
    const cardStartText = cardStart < 0 ? 0 : strip(raw.slice(0, cardStart)).length;
    let m;
    TERM_RE.lastIndex = 0;
    while ((m = TERM_RE.exec(text)) !== null) {
      const k = m[0].toLowerCase().replace(/\s+/g, ' ');
      if (first.has(k)) continue;
      const after = text.slice(m.index + m[0].length, m.index + m[0].length + 30);
      const before = text.slice(Math.max(0, m.index - 20), m.index);
      first.set(k, {
        lesson: L.id,
        term: m[0],
        glossed: GLOSS.test(after) || APPOSITION_BEFORE.test(before),
        region: m.index < cardStartText ? 'intro' : 'card',
        snippet: text.slice(Math.max(0, m.index - 15), m.index + m[0].length + 30).trim(),
      });
    }
  }
  return first;
}

if (LESSON) {
  // 只查一课：把这课作为起点（之前的课视为已建立），但首现仍按全局口径
  const idx = man.lessons.findIndex((L) => String(L.id) === String(LESSON));
  if (idx < 0) { console.log(`未找到第 ${LESSON} 课`); process.exit(1); }
  const first = scan(man.lessons.slice(0, idx + 1));
  const inThis = [...first.values()].filter((v) => String(v.lesson) === String(LESSON));
  const bare = inThis.filter((v) => !v.glossed);
  console.log(`第 ${LESSON} 课：首现术语 ${inThis.length} 个，其中裸用 ${bare.length} 个`);
  for (const b of bare) console.log(`  [${b.region}] ${b.term}  ← ${b.snippet.slice(0, 90)}`);
  process.exit(bare.length ? 0 : 0); // 发现工具，不设 FAIL
}

const first = scan(man.lessons);
const all = [...first.values()];
const bare = all.filter((v) => !v.glossed);

if (JSONOUT) {
  console.log(JSON.stringify(all, null, 2));
  process.exit(0);
}

console.log(`全局术语首现 ${all.length} 个；首现处带白话标记 ${all.length - bare.length}，裸用 ${bare.length}（${(bare.length / all.length * 100).toFixed(1)}%）`);
const intro = bare.filter((b) => b.region === 'intro');
const card = bare.filter((b) => b.region === 'card');
console.log(`  其中「首现在课程头部（正文之前）」${intro.length} 个 —— 这类最隐蔽：学生还没看到正文就先撞上术语`);
console.log(`  其中「首现在卡片正文」${card.length} 个\n`);

if (BASELINE) {
  const out = {
    _comment: '术语首现基线（2026-11-30 建立）。旧 48 课的裸用登记为基线，不追溯改文案；新课（49 起）首现必须有白话定义。由 tools/term_first_use.js --baseline 生成。',
    generated: '2026-11-30',
    terms: all.sort((x, y) => x.lesson - y.lesson).map((v) => ({
      term: v.term, lesson: v.lesson, glossed: v.glossed, region: v.region,
    })),
  };
  const p = path.join(ROOT, 'docs/term-first-use.json');
  fs.writeFileSync(p, JSON.stringify(out, null, 2) + '\n');
  console.log(`基线已写入 docs/term-first-use.json（${all.length} 条）`);
} else {
  console.log('裸用清单（术语 → 首现课 → 区域 → 上下文）：');
  for (const b of bare.sort((x, y) => x.lesson - y.lesson)) {
    console.log(`  L${b.lesson}\t[${b.region}]\t${b.term}\t${b.snippet.slice(0, 70)}`);
  }
}
