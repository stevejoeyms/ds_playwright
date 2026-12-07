# Design: Integrate Playwright Best Practices into Team Skill Pack

## 1. Threat Model & Placement Rationale
- **Tier**: `T2 企业内网受管终端`。
- **Why Skill Pack (`$dshHome/skills/team-browser-workflow/`) rather than Cordis Plugin `.tgz`**:
  - `@local/playwrightme-connection` 负责 `mcpManager.register('playwright_me', ...)` 与 Settings Card UI，不承担模型提示词注入；且 `team-edition/build.py` 严格锁定插件 `.tgz` 仅含 `package.json`、`cordis.patch.yml`、`lib/index.js`、`lib/client.js`。
  - DSH Agent 原生从 `$dshHome/skills/team-browser-workflow/SKILL.md` 加载团队 Skill，且按需读取同目录下的 `references/*.md`，既不污染常规对话上下文，又无需修改 DSH 核心代码。

## 2. Content Adaptation Boundary (SSOT)
- **Removed from `ds_tmp`**: `rc.1` 后台 HTTP Server、`dsh-client.example.yml`、`start-mcp.ps1`、`启动Harness.cmd`、`tools.cmd python`、以及 `mcp__playwright__*` 旧前缀假设。
- **Adapted for `ds_playwright` (`0.2.2-rc.5`)**:
  - 工具前缀统一说明为 `mcp__playwright_me__*`（扩展接管模式）或 `mcp__intranet-edge__*`（隔离 Edge 模式）。
  - 保留 MCP `0.0.85` 真实 schema 约束（`target` 非 `ref`、`scale: "css"`、`level`、`static`、无 `browser_run_code` / `browser_verify_text_visible`）、三层状态校验（输入层 → 提交层 → 业务生效层）、`wait_for` `Promise.race` 陷阱、故障预算与五态判定表（`PASS/FAIL/BLOCKED/NOT_TESTED/INCONCLUSIVE`）。

## 3. Packaging & Installation Contract (`build.py` & `Install-Team.ps1`)
1. **Skill Reference Files (SSOT)**:
   - `team-edition/build.py` 将 `SKILL.md`（`id='skill'`）与 `references/*.md`（`id='skill_ref'` 或 `skill_files` 列表）全部纳入 `release.json` 的 SHA-256 校验，打包到 `components/skill/`（或平铺 `components/team-browser-workflow-*.md`），并在 `build.py` 构造阶段校验编码与文件名白名单 `[A-Za-z0-9][A-Za-z0-9._-]+`。
   - 为保持 `Install-Team.ps1` 对 `release.json` 组件模型的最小侵入性：`parts.Count` 仍校验 4 个核心组件（`desktop`、`browser`、`plugin`、`skill`），而在 `skill` 组件元数据中可选附带 `references: [{ file, target, sha256 }]` 数组。这样既有 `release.json` 消费者兼容，又能对每个参考文档做独立的 SHA-256 校验与部署。
2. **Conflict & Atomic Install**:
   - `Install-Team.ps1` 在覆盖 `SKILL.md` 前仍执行原有的用户同名 Skill 冲突检测（对比 `skill.sha256` 印章）。
   - 部署 `references/*.md` 到 `$skillDir/references/` 前逐个校验 `Assert-Hash`；`skill.sha256` 继续记录 `SKILL.md` 的摘要。

## 4. Compatibility & Rollback
- **Compatibility**: 若 `skill` 元数据不含 `references` 字段，安装器仍可正常安装单文件 `SKILL.md`；`references/*.md` 均为纯 Markdown，不影响插件运行时与现有测试。
- **Rollback**: `git revert` 即可恢复单文件 Skill。
