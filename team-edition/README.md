# DSH 团队版 · Windows x64

**试装候选，尚未在干净的内网目标机完成验收。**

1. 从 IT 受控渠道取得 ZIP 和 SHA-256，校验后**全部解压**。
2. 双击 **Install-Team.cmd**。已有指定版本不重装；未安装时，按官方安装窗口完成安装。第一次打开 DSH 仅为初始化，可暂不配置模型。根据提示从 Windows 托盘退出 DSH，再按 Enter。不要提前关掉安装窗口。
3. 脚本安装团队 Skill、Playwright 运行时和 DSH 插件，再打开 DSH。在左侧栏直接点击 **浏览器连接**；如果原来手工禁用了插件，脚本保留该状态，可到 **插件** 页面启用。

## 连接日常浏览器（可跳过）

1. 在要连接的 Edge 或 Chrome 的**工作配置**里，通过 IT 批准的方式安装 [微软 Playwright 官方扩展](https://chromewebstore.google.com/detail/playwright-extension/mmlmfjhmonkocbjadbfplnigmagldckm)。这个 ZIP 不含浏览器或扩展；商店被封时请找 IT，不要下载不明 CRX。
2. 扩展页面点复制。回 DSH 的「浏览器连接」，选刚才的浏览器，粘贴并保存。整行 `PLAYWRIGHT_MCP_EXTENSION_TOKEN=…` 也可直接粘贴，不必手抄。不要发到对话里。
3. 先用批准的测试页验证。连接会获得已授权页面的操作能力；只为当前工作授权。0.1.6+ 支持左侧栏直达并在保存/切换时自动重连，仍待目标机验收。

安装程序不会访问浏览器资料、剪贴板、Token 或 Cookie。插件保存的 Token 位于本机 DSH 凭据存储，当前为明文文件；上游建立连接时也可能在本机进程参数中看到 Token。不要共享 Token。微软还提供本地弹窗选标签页授权的无 Token 模式；**本版卡片尚未接入该模式**。随包运行时含隔离 Edge 启动器，但**此版没有默认登记隔离模式**。

## 升级

- 新团队 ZIP：解压到新目录，再双击安装入口。只接受清单的 Desktop 版本，不自动覆盖其他 Desktop 版本；相同团队插件版本可重复运行。不会主动改其他插件或读取账号凭据。
- 只升插件：由 IT 发通过审批的新 `.tgz`，可在「插件 → 添加插件」导入；保留持久位置的包，不要从临时目录导入后删除。只升级 Skill 或运行时，可由维护侧更新版本清单、重新组包。没有后台更新任务或任意 ZIP 导入器。
- 安装后，运行时和插件包在该用户的 LocalAppData；不依赖原解压路径。团队 Skill 装入 DSH 的个人 Skills 目录；已有非团队同名 Skill 时停止，不覆盖。已有自备运行时配置时保留。
- 企业阻止运行脚本、签名链无法验证或安装提示异常时，请交 IT。不要修改脚本策略或关闭安全防护。模型账号/密钥、模型联网和业务系统登录仍需按团队规范配置。

## 维护与验收

先清空测试环境缓存、阻断公网，用普通用户在目标 Windows x64 验证：带空格和中文路径、首次启动/托盘退出、插件自动启用、Skill 识别、删除原解压目录后仍可使用、第二次部署保留个人设置、升级与回滚。另在 IT 允许的浏览器环境验证扩展安装、Edge/Chrome 授权、断开和换 Token。已有插件的旧机器可能因其他依赖缺缓存而安装失败；脚本不在线回退。签名信任链也须在内网环境可验证。

参考：[DSH rc.5 Desktop 自带 CLI](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.2.2-rc.5/apps/desktop/README.md#bundled-command-runtime)；[Playwright MCP 0.0.85](https://github.com/microsoft/playwright-mcp/tree/v0.0.85)。
