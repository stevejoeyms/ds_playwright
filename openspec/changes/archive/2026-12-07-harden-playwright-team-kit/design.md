# Design: Harden DSH Playwright Team Kit

## 1. Threat Model & Trust Boundaries
- **Tier**: `T2 企业内网受管终端`。
- **Trust Boundary**: DSH Host/Client 插件与本机 `credentials` 服务、受控解压目录及 `mcpManager` 之间为受信任进程内/本机 IPC 边界；用户输入（Token 粘贴文本）与磁盘既有配置文件（`playwrightme.json`、`profiles/desktop/package.json`）视为不可信/可能残缺输入，需显式校验与 Fail-Closed 处理。

## 2. Invariants & Single Source of Truth (SSOT)
1. **Browser & Token Reference Mapping (SSOT)**:
   - `msedge -> PLAYWRIGHT_MCP_EXTENSION_TOKEN`、`chrome -> PLAYWRIGHT_MCP_EXTENSION_TOKEN_CHROME`、`PLAYWRIGHTME_USE_CHROME` 为唯一选择标记。
   - Host (`playwrightme-connection/plugin/lib/index.js`) 与 Client (`client.js`) 各自维持一致常量；任何变更必须同步两端契约测试 (`plugin/test/smoke.cjs`)。
2. **Active Registration Lifecycle**:
   - 同一时刻至多存在一个 `playwright_me` 注册实例；重新挂载前必须先同步调用旧的 `disposeServer()` 并置空引用，再调用 `ctx.mcpManager.register(...)`。
   - 串行化队列 `chain` 是唯一状态转换通道，保证启动初始化与 `credentials/reference-updated` 事件按序执行，不发生乱序重挂。
3. **Remount Trigger Rules**:
   - `USE_CHROME_REF` 变更：仅当解析出的目标浏览器与 `currentBrowser` 不同时重挂。
   - `EDGE_TOKEN_REF` / `CHROME_TOKEN_REF` 变更：仅当该引用属于 `currentBrowser`（或尚未挂载）时强制重挂（`force: true`）；非当前浏览器的 Token 变更不触发重挂（零副作用）。
4. **UI Working Lock Release**:
   - `client.js` 中所有异步操作（`refresh`、`onSave`、`onClear`、`onBrowser`）必须在 `try/catch/finally` 中释放 `working`/`loading` 状态，禁止因 IPC Reject 导致界面永久锁死。

## 3. Installer & Smoke Hardening
- **PowerShell StrictMode Safety (`team-edition/Install-Team.ps1`)**:
  - 禁止覆盖 `$PROFILE` 自动变量（改用 `$profilePkgPath`）；`Get-Desktop` 通过显式参数 `-ExpectedThumbprint` 接收指纹，消除隐式外层作用域耦合。
  - 读取 `playwrightme.json` 时使用 `try/catch` 解析 JSON 并显式检查 `PSObject.Properties['node']` 与 `['cli']`；若文件存在但格式损坏或缺少必需字段，Fail-Closed 抛出明确错误（不静默覆盖用户文件）。
  - 读取 `profiles/desktop/package.json` 时安全导航可选嵌套属性（`dsh.profile.bundles`、`dependencies`），缺失时视为未选中而非抛 StrictMode 异常。
  - 浏览器运行时解压使用 `try/catch` 包裹暂存目录 `$staging`，失败时清理残余 `.stage-*` 目录后再抛出原异常。
- **Fixture Smoke (`intranet-browser/smoke.mjs`)**:
  - `readline` 行回调包裹 `JSON.parse` 异常处理，遇到非 JSON 行立即拒绝所有待决请求并退出，避免 30s 静默超时。

## 4. Compatibility & Rollback
- **Backward Compatibility**: 不改变 `playwrightme.json`、`release.lock.json` 与 `credentials` 存储格式；旧版配置无需迁移即可工作。
- **Rollback**: 纯代码与脚本加固，直接 `git revert` 即可无损回退。
- **Exclusions**: 微软无 Token 弹窗模式、Windows 目标机实跑验收（受限于当前 macOS 环境，记为待目标机验证）。
