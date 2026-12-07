# Proposal: Integrate Playwright MCP Best Practices into Team Skill Pack (`integrate-playwright-best-practices`)

- **Threat Model**: `T2 企业内网受管终端`（普通用户在 IT 受管 Windows x64 终端运行 DSH Desktop `0.2.2-rc.5`；所有手册/Skill 内容仅作模型只读操作约束，不读取或回显 Token/Cookie，不绕过组织安全策略）。
- **Observable Outcome**:
  1. 将 `ds_tmp/best-practices/` 中针对 Playwright MCP `0.0.85`（Playwright `1.66.0-alpha-2026-11-09`）的实战约束（短规则、工具参数配方、常见坑、状态与断言分层方法论）去旧适配为 `DSH 0.2.2-rc.5` stdio 插件模式（`mcp__playwright_me__*` 与 `mcp__intranet-edge__*`），移除已废弃的 `rc.1`/后台 HTTP/CMD 启动假设。
  2. 封装进团队版 Skill 包：`team-edition/SKILL.md` 作为精简主入口，配套 `team-edition/references/{TOOL-RECIPES,PITFALLS,STATE-AND-ASSERTIONS}.md` 按需查阅，避免每轮上下文膨胀。
  3. `team-edition/build.py` 与 `team-edition/Install-Team.ps1` 支持按哈希锁定并打包/安装 `SKILL.md` 及 `references/*.md` 到 `$dshHome/skills/team-browser-workflow/`，同时保留既有非团队同名 Skill 冲突保护。
- **Out of Scope**:
  - 不修改 `@local/playwrightme-connection` 插件的 `.tgz` 内容结构（仍保持 `package.json`/`cordis.patch.yml`/`lib/`，不依赖未文档化的插件内嵌 Skill 加载器）。
  - 不引入 `ds_tmp` 的 `best-practices/examples.json` 或 `tool-catalog-0.0.85.json`（避免上下文与打包体积膨胀，且工具 schema 以当前会话 `tools/list` 为准）。
  - 不重建已签名的 Windows 发布 ZIP 产物（需要 `.inputs/` 下的官方桌面安装器与离线运行时）。
