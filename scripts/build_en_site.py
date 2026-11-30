#!/usr/bin/env python3
"""Build the English pilot into site/en/ without changing the Chinese site build."""
from __future__ import annotations

import argparse
import html
import json
import re
import sys
from html.parser import HTMLParser
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "src_en"
OUT = ROOT / "site" / "en"
BASE = "https://zhuangzhaoyeye.github.io/llm-course/en/"
ZH_BASE = "https://zhuangzhaoyeye.github.io/llm-course/"
COURSE = "LLM Course from First Principles"


class TextCollector(HTMLParser):
    def __init__(self):
        super().__init__()
        self.parts: list[str] = []

    def handle_data(self, data: str) -> None:
        self.parts.append(data)

    def text(self) -> str:
        return " ".join(self.parts)


def visible_text(source: str) -> str:
    parser = TextCollector()
    parser.feed(source)
    return parser.text()


def cards(source: str) -> dict[str, str]:
    found: dict[str, str] = {}
    for chunk in source.split('<div class="card" data-card="')[1:]:
        card_id = chunk.split('"', 1)[0]
        found[card_id] = chunk.split('<div class="tab-bar">', 1)[0]
    return found


def calc_numbers(card_html: str) -> set[str]:
    parts = card_html.split('<div class="calc-block">')[1:]
    calculation = " ".join(parts).split('<div class="highlight-box">', 1)[0]
    text = visible_text(html.unescape(calculation)).replace(",", "")
    # The Chinese source writes these section labels with Chinese numerals (第一笔账…); do not treat translated "Cost 1…6" labels as lesson-data numbers.
    text = re.sub(r"\bCost\s+\d+\b", "Cost", text)
    pattern = r"(?<![A-Za-z])\d+(?:\.\d+)?%?(?:\s*[–-]\s*\d+(?:\.\d+)?%?)?"
    return {m.group(0).replace(" ", "") for m in re.finditer(pattern, text)}


def css_asset() -> str:
    matches = sorted((ROOT / "site").glob("site.*.css"))
    if len(matches) != 1:
        raise SystemExit(f"Expected exactly one generated shared CSS asset in site/, found {len(matches)}")
    return "../" + matches[0].name


def head(title: str, description: str, canonical: str, zh_url: str, css: str, page_type: str) -> str:
    e = html.escape
    structured = {
        "@context": "https://schema.org",
        "@type": "LearningResource" if page_type == "lesson" else "Course",
        "name": title,
        "description": description,
        "inLanguage": "en",
        "url": canonical,
        "isAccessibleForFree": True,
        "provider": {"@type": "Person", "name": "zhuangzhaoyeye", "url": "https://github.com/zhuangzhaoyeye"},
    }
    ld = json.dumps(structured, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")
    return f'''<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>{e(title)}</title>
<meta name="description" content="{e(description, quote=True)}">
<meta name="robots" content="index,follow">
<meta name="author" content="zhuangzhaoyeye">
<meta property="og:type" content="article">
<meta property="og:locale" content="en_US">
<meta property="og:site_name" content="{e(COURSE)}">
<meta property="og:title" content="{e(title, quote=True)}">
<meta property="og:description" content="{e(description, quote=True)}">
<meta property="og:url" content="{canonical}">
<link rel="canonical" href="{canonical}">
<link rel="alternate" hreflang="en" href="{canonical}">
<link rel="alternate" hreflang="zh-Hans" href="{zh_url}">
<link rel="alternate" hreflang="x-default" href="{zh_url}">
<link rel="stylesheet" href="{css}">
<script type="application/ld+json">{ld}</script>'''


def wrap_page(title: str, description: str, canonical: str, zh_url: str, css: str, body: str, page_type: str) -> str:
    return f'''<!doctype html>
<html lang="en">
<head>
{head(title, description, canonical, zh_url, css, page_type)}
<style>
.header a, .footer-nav a {{ color: var(--accent); text-decoration: none; }}
.header a:hover, .footer-nav a:hover {{ text-decoration: underline; }}
.pilot-note {{ margin: 0 0 20px; padding: 12px 16px; border: 1px solid var(--border); border-radius: var(--radius-sm); background: #fff; color: var(--text-secondary); font-size: 13px; }}
.card-q[role="button"]:focus-visible {{ outline: 3px solid var(--accent); outline-offset: -3px; }}
.progress-track {{ width: 120px; height: 4px; border-radius: 2px; background: var(--border); overflow: hidden; }}
.progress-track span {{ display: block; width: 0; height: 100%; background: var(--accent); transition: width .2s; }}
.prob-demo-visual {{ display:grid; gap:12px; padding:16px; }}
.prob-demo-row {{ display:grid; grid-template-columns:28px minmax(0,1fr) 44px; align-items:center; gap:10px; font-size:13px; color:var(--text-secondary); }}
.prob-track {{ height:12px; border-radius:8px; overflow:hidden; background:var(--border); }}
.prob-bar {{ display:block; height:100%; width:var(--prob); border-radius:8px; background:#A5B4FC; transition:background .2s,filter .2s; }}
.prob-demo-row.winner .prob-bar {{ background:var(--accent); }}
.prob-total {{ display:none; margin:4px auto 0; padding:8px 14px; border:1px solid var(--border); border-radius:8px; font-weight:700; text-align:center; }}
.prob-demo-argmax {{ display:none; color:var(--success); font-weight:700; text-align:center; padding:0 12px 16px; }}
@media (max-width: 700px) {{ .header {{ padding: 12px 16px; }} .header h1 {{ font-size: 15px; }} .header-right {{ gap: 8px; }} .header-right .progress-text, .header-right .progress-track {{ display:none; }} .main-container {{ min-width: 0; }} }}
</style>
</head>
<body>
{body}
</body>
</html>
'''


def landing(css: str, lessons: list[dict], total: int) -> str:
    count = len(lessons)
    lesson_links = "".join(
        f'<a class="nav-item" href="lesson-{item["id"]}.html">Lesson {item["id"]}: {html.escape(item["title"])}</a>'
        for item in lessons
    )
    cards_html = "".join(
        f'''<div class="card"><div class="card-q"><div class="card-num">{item["id"]}</div><div class="card-q-content"><div class="card-q-text"><a href="lesson-{item["id"]}.html">Lesson {item["id"]}: {html.escape(item["title"])}</a></div><div class="card-q-hint">{html.escape(item.get("summary", "Six worked cards with concrete numerical examples"))}</div></div></div></div>'''
        for item in lessons
    )
    body = f'''<header class="header"><div class="header-left"><span class="lesson-badge">English pilot</span><h1>{html.escape(COURSE)}</h1></div><div class="header-right"><a href="{ZH_BASE}">Chinese course</a><a href="https://github.com/zhuangzhaoyeye/llm_course">GitHub</a></div></header>
<main class="main-container">
  <section class="lesson-intro">
    <h2>Learn large language models by working through the numbers</h2>
    <p class="subtitle">A free, open course for engineers who want to derive how LLM systems work—not only memorize the names.</p>
    <div class="lesson-goal"><div class="goal-label">Pilot status</div><div class="goal-text"><strong>{count} of {total} lessons translated.</strong> This is an early English pilot. The remaining lessons are still available in Chinese and have not yet been translated.</div></div>
    <div class="meta-tags"><span class="meta-tag">Worked examples</span><span class="meta-tag">Transformers</span><span class="meta-tag">Training and inference</span><span class="meta-tag">Agents</span></div>
  </section>
  <div class="pilot-note">This pilot localizes lesson narratives, numerical examples, tables, selected step-by-step visuals, and card controls. Some original canvas animations, preset follow-up Q&amp;A, and AI tutoring are not yet localized.</div>
  <h2 style="font-size:20px;margin:0 0 14px;">Available in English</h2>
  {cards_html}
  <div class="footer-nav"><p style="font-size:14px;">Want to help improve the translation?</p><a href="https://github.com/zhuangzhaoyeye/llm_course/issues/new/choose">Open an issue on GitHub</a><a href="{ZH_BASE}">Browse the Chinese course</a></div>
</main>'''
    return wrap_page(f"English pilot | {COURSE}", f"A free, open LLM course taught through first-principles reasoning and worked examples. {count} of {total} lessons are currently translated.", BASE, ZH_BASE, css, body, "course")


def lesson_page(item: dict, source_body: str, css: str, translated: int, total: int) -> str:
    lesson_id = item["id"]
    url = BASE + f"lesson-{lesson_id}.html"
    zh_url = ZH_BASE + f"lesson-{lesson_id}.html"
    content = source_body
    content = content.replace('class="card-q" onclick="toggleCard(this)"', 'class="card-q" role="button" tabindex="0" aria-expanded="false" onclick="toggleCard(this)" onkeydown="if(event.key===\'Enter\'||event.key===\' \'){event.preventDefault();toggleCard(this)}"')
    body = f'''<header class="header"><div class="header-left"><a class="lesson-badge" href="./">English pilot</a><h1>Lesson {lesson_id}: {html.escape(item["title"])}</h1></div><div class="header-right"><span class="progress-text" id="progressText">0 of {len(cards(source_body))} cards complete</span><div class="progress-track"><span id="progressFill"></span></div><a href="{zh_url}">Chinese original</a></div></header>
<main>
  <div class="main-container">
    <div class="pilot-note">Translated pilot lesson · {translated} of {total} lessons currently available in English. Preset follow-up Q&amp;A, AI tutoring, and some original canvas animations are not yet localized.</div>
  </div>
  {content}
</main>
<script>
(() => {{
  const key = 'llm-course-en-card-checks';
  let state = {{}};
  try {{ state = JSON.parse(localStorage.getItem(key) || '{{}}'); }} catch (_) {{ state = {{}}; }}
  const all = [...document.querySelectorAll('.card[data-card]')];
  function updateProgress() {{
    const done = all.filter(card => state[card.dataset.card]).length;
    const text = document.getElementById('progressText');
    const fill = document.getElementById('progressFill');
    if (text) text.textContent = `${{done}} of ${{all.length}} cards complete`;
    if (fill) fill.style.width = `${{all.length ? done / all.length * 100 : 0}}%`;
  }}
  window.toggleCard = (header) => {{
    const card = header.closest('.card');
    if (!card) return;
    card.classList.toggle('active');
    header.setAttribute('aria-expanded', String(card.classList.contains('active')));
  }};
  window.toggleCardCheck = (box) => {{
    const card = box.closest('.card');
    if (!card) return;
    state[card.dataset.card] = box.checked;
    try {{ localStorage.setItem(key, JSON.stringify(state)); }} catch (_) {{}}
    updateProgress();
  }};
  for (const card of all) {{
    const box = card.querySelector('.card-check');
    if (box) box.checked = Boolean(state[card.dataset.card]);
  }}
  updateProgress();
  const demo = document.getElementById('probabilityDemo');
  if (demo) {{
    const captions = [
      'Step 1: One forward pass produces a probability for each option.',
      'Step 2: The probabilities add to 1.00, satisfying the distribution constraint.',
      'Step 3: 0.72 is the largest probability, so argmax selects B.',
      'Step 4: The model exposes probabilities directly; it does not need to generate a sentence and parse it.'
    ];
    const caption = document.getElementById('probCaption');
    const total = document.getElementById('probTotal');
    const answer = document.getElementById('probArgmax');
    const stepbar = document.getElementById('probStepbar');
    const prev = document.getElementById('probPrev');
    const next = document.getElementById('probNext');
    let step = 0;
    function showStep() {{
      caption.textContent = captions[step];
      total.style.display = step >= 1 ? 'block' : 'none';
      answer.style.display = step >= 2 ? 'block' : 'none';
      demo.querySelectorAll('.prob-demo-row').forEach(row => row.classList.toggle('winner', step >= 2 && row.dataset.option === 'B'));
      stepbar.innerHTML = '';
      captions.forEach((_, i) => {{
        const dot = document.createElement('div');
        dot.className = 'stepdot' + (i === step ? ' on' : (i < step ? ' done' : ''));
        stepbar.appendChild(dot);
      }});
      prev.disabled = step === 0;
      next.disabled = step === captions.length - 1;
    }}
    prev.addEventListener('click', () => {{ if (step > 0) {{ step -= 1; showStep(); }} }});
    next.addEventListener('click', () => {{ if (step < captions.length - 1) {{ step += 1; showStep(); }} }});
    showStep();
  }}
}})();
</script>'''
    return wrap_page(f"Lesson {lesson_id}: {item['title']} | {COURSE}", item.get("description", "A worked lesson with concrete numerical examples."), url, zh_url, css, body, "lesson")


def render() -> dict[str, bytes]:
    manifest = json.loads((SRC / "manifest.json").read_text(encoding="utf-8"))
    lessons = manifest["lessons"]
    total = int(manifest["totalLessons"])
    if manifest.get("language") != "en" or not lessons:
        raise SystemExit("src_en/manifest.json must declare English lessons")
    if len(lessons) != int(manifest["translatedLessons"]):
        raise SystemExit("translatedLessons must equal the lesson entries")
    if any(item["id"] != item["display"] for item in lessons):
        raise SystemExit("English lesson id and display must match")

    css = css_asset()
    files: dict[str, bytes] = {"index.html": landing(css, lessons, total).encode("utf-8")}
    for item in lessons:
        source_path = SRC / item["file"]
        source_body = source_path.read_text(encoding="utf-8")
        if not source_body.strip():
            raise SystemExit(f"Empty English lesson source: {source_path}")
        zh_path = ROOT / "src" / "lessons" / f"lesson-{item['id']}.html"
        zh_source = zh_path.read_text(encoding="utf-8")
        zh_cards = cards(zh_source)
        en_cards = cards(source_body)
        if len(zh_cards) != 6 or set(en_cards) != set(zh_cards):
            raise SystemExit(f"Lesson {item['id']} must preserve all six source card IDs; EN={sorted(en_cards)} ZH={sorted(zh_cards)}")
        for card_id in sorted(zh_cards):
            source_values = calc_numbers(zh_cards[card_id])
            translated_values = calc_numbers(en_cards[card_id])
            missing = source_values - translated_values
            added = translated_values - source_values
            if missing or added:
                raise SystemExit(f"Lesson {item['id']} Card {card_id}: calculation number mismatch; missing={sorted(missing)} added={sorted(added)}")
        if re.search(r"[\u3400-\u9fff]", visible_text(source_body)):
            raise SystemExit(f"Chinese text remains in English lesson {item['id']}")
        page = lesson_page(item, source_body, css, len(lessons), total)
        files[f"lesson-{item['id']}.html"] = page.encode("utf-8")

    urls = [BASE]
    urls += [BASE + f"lesson-{item['id']}.html" for item in lessons]
    sitemap_urls = "\n".join(f"  <url><loc>{u}</loc></url>" for u in urls)
    files["sitemap.xml"] = (f'<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n{sitemap_urls}\n</urlset>\n').encode()
    return files


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--check", action="store_true", help="verify generated site/en/ matches sources")
    args = parser.parse_args()
    files = render()
    if args.check:
        errors = []
        existing = {p.name for p in OUT.iterdir() if p.is_file()} if OUT.exists() else set()
        for name, content in files.items():
            target = OUT / name
            if not target.exists():
                errors.append(f"missing {name}")
            elif target.read_bytes() != content:
                errors.append(f"stale {name}")
        for extra in sorted(existing - set(files)):
            errors.append(f"unexpected {extra}")
        if errors:
            print("FAIL English site: " + "; ".join(errors))
            return 1
        print(f"PASS English pilot source/build match ({len(files)} files)")
        return 0
    OUT.mkdir(parents=True, exist_ok=True)
    for old in OUT.iterdir():
        if old.is_file():
            old.unlink()
    for name, content in files.items():
        (OUT / name).write_bytes(content)
    print(f"OK built {len(files)} English pilot files in {OUT.relative_to(ROOT)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
