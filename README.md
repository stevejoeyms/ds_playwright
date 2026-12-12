# Playwright 浏览器助手

复用已登录的 Edge 或 Chrome，核验业务流程、执行批量功能测试、从网页报表和数据库控制台查询数据。

**操作可能直接修改真实业务数据。** 普通浏览和可识别的只读查询无需写入授权。首次常规写入按完整主机名选择仅本次、本对话或拒绝。对话授权覆盖同主机全部路径和端口，无法区分账号。删除、外发和脚本等需单独核实。拒绝或超时后禁止自动重放。

保存 Token → 测试临时标签输入和点击 → 回读结果并关闭 → 业务操作前核对目标与授权

侧栏也可手动测试。测试不访问外网，不证明业务系统已登录。宿主策略仅覆盖插件已挂载时的两组 DSH 浏览器 MCP 工具。页面脚本可能改变提交目标，无法保证识别所有自动保存和跨站请求。勿把普通查询权限当作客户隐私授权。优先选择聚合字段，防止截图、下载、日志和对话暴露明细。


这是 Windows x64 / DeepSeek Harness Desktop 0.2.2-rc.5 的源码和构建记录，不是已验收的离线发布版。

- [团队版部署与升级](team-edition/README.md)：单 ZIP 试装方案。官方 EXE 的签名与归档完整性已验证；未签名的 PowerShell 入口被本机策略拦截，尚待 IT 签名和内网目标机验收。
- [Playwright 运行时](intranet-browser/README.md)：固定 Node 和 Playwright MCP 版本；隔离 Edge 启动器独立，不由团队版默认登记。
- [DSH 插件](playwrightme-connection/plugin/package.json)：0.1.8，左侧栏「浏览器连接」面板，Edge/Chrome 分开保存凭据。测试：`node playwrightme-connection/plugin/test/smoke.cjs`。

## Edge 首次设置

在要使用的工作配置打开 `edge://extensions`，选择「加载解压缩的扩展」，选 IT 批准的、直接包含 `manifest.json` 的目录；之后保留目录不移动。公司策略不允许时交 IT。然后在扩展里点复制，到 DSH 左侧栏「浏览器连接」选择 Edge，粘贴保存一次。不要提交或分享 Token。同一工作配置、凭据不变时日常无需重复设置。

## 归档范围

这里只保留源码、说明、固定来源和校验记录；不含原版安装器、构建二进制、扩展副本、个人配置或凭据。团队版构建需按 [锁定清单](team-edition/release.lock.json) 准备对应输入；本地试装 ZIP 的 SHA-256 为 `ce846321f0dbb0d75ccb3195bc1535b7b77a143f503ab4efd876b45480630b6b`。工具包及脚本不得用于绕过组织安全策略。

### Browser connection runtime

`@local/playwrightme-connection` 0.1.8 registers the browser MCP server only when it can read a runtime descriptor. Set `PLAYWRIGHTME_RUNTIME` to a JSON descriptor, or place `playwrightme.json` under `%DSH_HOME%` / `%USERPROFILE%\\.dsh`. The descriptor accepts absolute `node` and `cli` paths, or paths relative to the descriptor file, for example `{"node":"runtime/node/node.exe","cli":"runtime/vendor/node_modules/@playwright/mcp/cli.js"}`. On Windows, `playwrightme-connection/setup-connection.ps1` writes the descriptor from an extracted browser runtime. If the runtime is moved, relative descriptors remain valid when the descriptor moves with it; absolute descriptors need regeneration.

The sidebar stores the extension token locally as a credential. A registered MCP server means only that the runtime was configured and launched by DSH; it does not confirm an Edge/Chrome extension connection or intranet SSO. Real browser and SSO behavior remains target-machine validation.

## 测试与验收

[对话授权与真实浏览器连接 E2E 用例、运行命令和待验项](E2E.md)
