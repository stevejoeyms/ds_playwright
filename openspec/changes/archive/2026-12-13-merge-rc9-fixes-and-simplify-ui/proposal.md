# Proposal: Merge DSH 0.3.0-rc.1 / rc.9 Playwright Fixes, Minimalist Panel UI, and Plugin Metadata

**Threat Model & Scope**: `T2 内网受管终端`（本地 DSH 宿主与受管本机已登录 Edge/Chrome 扩展通信）。
**Observable Outcome**:
1. Upstream `dsh_package` `review/1.1.0-rc.9` 中针对 `@local/playwrightme-connection` 的真机修复（包根 `client.js`、`engines.dsh` 兼容 0.3.0、`lib/policy.js` 的 `peer.principal` owner 判定、`client.js` 的 `response.value.status` 解包及 `test/guard.cjs`）合并回 `ds_playwright` 主线，并消除 `client.js` 双份镜像漂移。
2. 浏览器连接侧栏面板精简为极简 UI/UX：移除对用户无意义的“重启/升级/内部探活”冗长文案，保留清晰的 Token 存储与安全边界说明，合并重复状态行。
3. 补齐插件页描述元数据（`locale/zh.json`、`locale/en.json` 及 `package.json` 导出），解决插件列表页描述为空的问题。

**Out of Scope**:
- `dsh_package` `review/1.1.0-rc.9` 中非 Playwright 插件（`ds_analysis`、`ds_aimem`、`ds_privacy`、`ds_plugin`）及 Windows ZIP 打包脚本改动。
- DSH 0.3.0-rc.1 真机扩展配对与 SSO 业务系统回归（本机无 Windows DSH 0.3.0-rc.1 桌面环境，记录为 target-machine 待验项）。
