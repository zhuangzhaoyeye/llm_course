# LLM Course 项目指令

本文件是 Hermes Agent 的项目入口。详细规则以 `.hermes/rules/` 为唯一事实源，项目技能以 `.agents/skills/` 为唯一事实源。

## 开工

1. 先判断任务范围，只读取与任务相关的规则；不要把文件名索引当作已读正文。
2. 所有项目任务先读 `.hermes/rules/project_rules.md` 与 `.hermes/rules/30-dev-rules.md`。
3. 内容生成或评审再读 `.hermes/rules/10-course-design.md`、`.hermes/rules/15-naming.md`、`.hermes/rules/20-content-rules.md`。
4. AI 助教改动再读 `.hermes/rules/40-ai-tutor.md`；分步动画改动再读 `.hermes/rules/50-animation-spec.md`。
5. 交付门禁、技能路由和联网核验边界见 `.hermes/rules/00-preflight.md`。

## 技能

- 按任务语义匹配 `.agents/skills/*/SKILL.md` 的 `description`，命中后加载正文及所需的 `references/`、`scripts/`、`assets/`。
- 课程内容走 `course-content` → `card-review` → `blind-audit`；构建走 `course-build`；交付验证走 `course-verify`。
- 三平台草稿或用户明确授权公开发布走 `course-publish`；单平台走 `juejin-publish`、`csdn-publish` 或 `zhihu-publish`。统计走 `stats-report`，会话交接走 `session-handoff`。
- 项目技能只作用于本仓库，不安装或修改全局技能。

## 路径与兼容

- `.hermes/rules/` 和 `.agents/skills/` 是可编辑的规范路径。
- `.trae/rules`、`.trae/skills`、`.chengxiaobang/skills` 仅为旧工具兼容符号链接。不得在规则、脚本或文档中把它们作为运行路径或事实源。
- `dist_course.html` 是构建产物，禁止手改。保留已有未提交工作，不擅自 commit、push、发布或调用会改变外部系统的命令。
