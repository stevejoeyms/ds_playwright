# DSH Playwright 归档

这是 Windows x64 / DeepSeek Harness Desktop 0.2.2-rc.5 的源码和构建记录，不是已验收的离线发布版。

- [团队版部署与升级](team-edition/README.md)：单 ZIP 试装方案。官方 EXE 的签名与归档完整性已验证；未签名的 PowerShell 入口被本机策略拦截，尚待 IT 签名和内网目标机验收。
- [Playwright 运行时](intranet-browser/README.md)：固定 Node 和 Playwright MCP 版本；隔离 Edge 启动器独立，不由团队版默认登记。
- [DSH 插件](playwrightme-connection/plugin/package.json)：0.1.6，左侧栏「浏览器连接」面板，Edge/Chrome 分开保存凭据。测试：`node playwrightme-connection/plugin/test/smoke.cjs`。

## Edge 首次设置

在要使用的工作配置打开 `edge://extensions`，选择「加载解压缩的扩展」，选 IT 批准的、直接包含 `manifest.json` 的目录；之后保留目录不移动。公司策略不允许时交 IT。然后在扩展里点复制，到 DSH 左侧栏「浏览器连接」选择 Edge，粘贴保存一次。不要提交或分享 Token。同一工作配置、凭据不变时日常无需重复设置。

## 归档范围

这里只保留源码、说明、固定来源和校验记录；不含原版安装器、构建二进制、扩展副本、个人配置或凭据。团队版构建需按 [锁定清单](team-edition/release.lock.json) 准备对应输入；本地试装 ZIP 的 SHA-256 为 `ce846321f0dbb0d75ccb3195bc1535b7b77a143f503ab4efd876b45480630b6b`。工具包及脚本不得用于绕过组织安全策略。
