---
description: "课程任务的开工门禁、按需检索、技能路由和交付条件。涉及内容、构建、验证、发布或统计时按任务范围读取。"
alwaysApply: true
---

# 课程任务前置检查

## 一、先定范围

- 只执行用户要求的任务，不把迁移、文档或纯配置工作扩大成课程内容修改。
- 开始课程内容、构建或交付任务前运行 `node tools/gate.js`。`GATE = BLOCKED` 时只清理已有 FAIL/WARN，不新增课程内容。
- 纯文档、规则或技能维护不受课程内容门禁阻塞，但仍须验证本轮修改。

## 二、按需联网

- 涉及当前事实、论文归属、版本、政策、平台行为或经验数字时必须联网，并优先采用论文、官方文档等一手来源。
- 算术用脚本独立复算；引用前确认来源原文确实支持断言。
- 本地路径迁移、格式修正和其他完全由仓库内容决定的机械任务无需为了流程而联网。
- 课程内容的逐条核验仍按 `.hermes/rules/20-content-rules.md` 与 `card-review` 执行，不因本节的按需原则而降级。

## 三、技能路由

| 触发信号 | 项目技能 |
|---|---|
| 新增课程、写卡片、改正文、补追问、加计算走查 | `.agents/skills/course-content/SKILL.md` |
| 检查、自检、质检、体检、评审卡片 | `.agents/skills/card-review/SKILL.md` |
| 独立盲审、交叉验证、交付前内容复核 | `.agents/skills/blind-audit/SKILL.md` |
| 构建、打包、课程入口、侧边栏或映射表 | `.agents/skills/course-build/SKILL.md` |
| 跑课程验证、交付前把关、缺陷防复发 | `.agents/skills/course-verify/SKILL.md` |
| 三平台草稿 / 用户明确授权的公开发布 | `.agents/skills/course-publish/SKILL.md` |
| 单平台草稿 / 用户明确授权的公开发布 | `.agents/skills/juejin-publish/SKILL.md`、`.agents/skills/csdn-publish/SKILL.md`、`.agents/skills/zhihu-publish/SKILL.md` |
| 课程统计 | `.agents/skills/stats-report/SKILL.md` |
| 会话交接 | `.agents/skills/session-handoff/SKILL.md` |

生成课程内容后必须串联 `card-review` 和独立盲审。发布技能默认只存草稿；公开发布必须获得用户对本次操作的明确授权。

## 四、课程内容交付线

课程内容变更只有同时满足以下条件才可交付：

```bash
node tools/gate.js                   # GATE = OPEN
node tools/provenance_check.js       # FAIL 0 / WARN 0
node tools/review_check.js --all     # FAIL 0 / WARN 0
node tools/claim_audit.js --all      # FAIL 0（未建档课显示 SKIP；60 课应全部已建档）
node tools/crossscope_check.js       # FAIL 0（口径冲突 0 条）
node tools/roadmap_check.js --strict # FAIL 0（推理链结构：节点/箭头/编号/标题声称一致）
node tools/content_verify.js --src   # FAIL 0 / WARN 0
node tools/coverage_check.js         # FAIL 0 / WARN 0
python3 scripts/build.py --check     # PASS
```

- 内容改动会使对应核验台账过期。重新逐条核验后才能更新指纹。
- `claim_audit` 是断言级防复发门禁（2026-11-26 起）：台账须有「绝对化措辞复核」与「本轮变更复核」两节；变更块一行一个（定位用 `卡号/块类#序号`）；类型为「事实」的行必须带原文摘录（引号内 ≥12 字）或 §/Table 锚点。给某课启用：先 `--seed <修复前备份目录>` 跑通，再 `--stamp` 建档；未建档的旧课显示 SKIP（迁移进度可见，不是豁免）。
- 禁止用放宽阈值、增加豁免或把 FAIL 降成 WARN 来清零，除非有负向自测证明原判定是误报。收紧正则同样要带负向自测：`node tools/crossscope_check.js --selftest` 必须 12/12 命中。
- 判断门禁必须看完整输出和退出码，不得用管道截取最后一行。

## 五、规则和技能维护

改动 `.hermes/rules/**` 或 `.agents/skills/**` 后，执行 `.hermes/rules/30-dev-rules.md` 第八节的规则卫生清单，并检查：

1. 活跃技能均有合法的 `name` 与 `description`。
2. 脚本、文档和规则不依赖兼容路径。
3. 支持文件仍随对应技能保留。
4. 归档技能不位于 `.agents/skills/` 活跃目录。
