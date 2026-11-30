# 参与方式

最有价值的贡献是**指出错误和读不懂的地方**，不需要会写代码。

## 提 Issue

到 [Issues](../../issues/new/choose) 选模板：

- **内容纠错**：数字、论文归属、年份、版本、跨课口径不一致。请写清位置（如"第 4 课第 2 张卡片，追问 3"）、原文和理由，最好附一手来源或你的复算过程。我会逐条核实。
- **学习反馈**：哪一步推不下去、哪个类比干扰了你、推理链哪一步想不通。

## 提 Pull Request

- 课程正文在 `src/lessons/lesson-<id>.html`，`dist_course.html` 是构建产物，不要手改。
- 改完运行 `python3 scripts/build.py` 和 `node tools/content_verify.js --src`，两者都需通过。
- 涉及论文、年份、数字的改动，请在 PR 描述里附一手来源链接。
- 课程设计规则见 `.hermes/rules/`（因果链、计算走查、术语先释义）。新内容请遵守，否则无法合并。
