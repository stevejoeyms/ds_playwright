# Proposal: Harden DSH Playwright Team Kit (`harden-playwright-team-kit`)

- **Threat Model**: `T2 企业内网受管终端`（受 IT 策略管控的 Windows x64 终端，普通用户权限运行 DSH Desktop，扩展 Token 属于本机敏感凭据，禁止明文记录或跨浏览器串用，不尝试绕过组织签名或脚本执行策略）。
- **Observable Outcome**:
  1. 在 DSH「设置 → 浏览器连接」中保存、替换或清除当前激活浏览器的 Token 时，Host 插件立即重挂 `playwright_me` MCP 服务以生效新凭据（无需重启 DSH）；更新非当前浏览器的 Token 不中断现有连接。
  2. Settings Card 在 `remote.credentials` IPC 异常时不会永久卡死在 `working` 状态，且支持剥离常见环境变量赋值前缀（`export ` / `set ` / `$env:`）。
  3. `Install-Team.ps1` 在 `Set-StrictMode -Version Latest` 下消除 `$PROFILE` 遮蔽、残缺 JSON 属性访问崩溃及失败解压残留 `.stage-*` 目录的问题。
  4. `intranet-browser/smoke.mjs` 在收到非 JSON 标准输出时显式失败而不静默挂起。
- **Out of Scope**:
  - 不接入微软无 Token 弹窗模式（留待后续独立变更）。
  - 不修改 `team-edition/release.lock.json` 或重新生成已发布的离线 ZIP 归档（需要 Windows 目标机与原始输入二进制）。
  - 不改变 DSH Desktop 上游 `mcpManager` 或 `credentials` 的底层存储格式。
