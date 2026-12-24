# Playwright 浏览器助手

让 DeepSeek Harness（DSH）直接复用你**已经登录好的 Edge 或 Chrome**，用来核对业务流程、做网页批量测试、或者从网页报表/控制台里取数。

> ⚠️ **注意**：操作会直接作用在真实浏览器和业务系统上。查看和打开网页不询问；其他操作（包括运行脚本）在每个对话中按网站询问一次，选项为「仅允许本次」「本对话允许」「拒绝」。换网站、新对话或重启 DSH 后重新询问。详见 [playwrightme-connection/plugin/README.md](playwrightme-connection/plugin/README.md) 的「已知限制」。

---

## 快速上手（Edge 首次配置）

只需配置一次，后续工作配置和凭据不变即可直接使用：

使用 DSH 便携包 rc.13 可直接加载 `extensions/playwright`。单独安装可下载 [Playwright Extension 0.5.0 离线包](https://github.com/stevejoeyms/ds_playwright/releases/download/extension-v0.5.0/playwright-extension-0.5.0.zip)，解压并保留目录。已有可用扩展无需重复加载。

1. **加载扩展**：在工作配置打开 `edge://extensions` 或 `chrome://extensions`，按组织政策开启开发者模式，点击「加载解压缩的扩展」，选择 IT 批准的扩展目录（直接包含 `manifest.json`，之后不要移动该目录）。
2. **复制并保存 Token**：在浏览器扩展里点击复制 Token，回到 DSH 左侧栏「**浏览器连接**」，选择对应浏览器粘贴保存即可。
3. **开始使用**：在对话中直接让助手读取当前页面或执行核验任务（侧栏也支持手动连通性测试）。

---

**示例**  「在已登录的报表页按地区汇总订单量，只返回统计结果。」也可通过网页数据库控制台运行只读查询。测试连接通过只表示浏览器可用，业务系统仍需登录。请避免读取无关客户信息。同站点切换账号后请新开对话。

<details><summary>运行环境与开发测试</summary>


`@local/playwrightme-connection`（`0.1.13`）需要读取运行时描述文件才会挂载浏览器 MCP 服务：

- **配置方式**：设置环境变量 `PLAYWRIGHTME_RUNTIME` 指向 JSON 描述文件，或在 `%DSH_HOME%` / `%USERPROFILE%\.dsh` 下放置 `playwrightme.json`。
- **描述文件格式**（支持绝对路径或相对描述文件的路径）：
  ```json
  {
    "node": "runtime/node/node.exe",
    "cli": "runtime/vendor/node_modules/@playwright/mcp/cli.js"
  }
  ```
- Windows 上可通过 `playwrightme-connection/setup-connection.ps1` 自动生成该配置。
- 侧栏保存的 Token 仅用于连接本地扩展，**不等同于**已登录内网业务系统或通过 SSO。

---

## 测试与仓库说明

本仓库只保留源码、配置说明与校验记录，不包含原版安装器、二进制依赖或个人凭据。

```bash
# 插件冒烟测试
node playwrightme-connection/plugin/test/smoke.cjs
```

</details>

| 相关内容 | 查看 |
| --- | --- |
| 团队版单 ZIP 部署与升级 | [团队版部署说明](team-edition/README.md) |
| Playwright 固定运行时说明 | [Playwright 运行时](intranet-browser/README.md) |
| 团队版构建锁定清单 | [release.lock.json](team-edition/release.lock.json) |
| 对话授权与浏览器连接 E2E | [E2E 用例与待验项](E2E.md) |
