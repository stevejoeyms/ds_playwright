# 对话授权与真实浏览器连接 E2E

在仓库根目录使用 Python 3.13 和已安装的 DSH CLI。另需 Node.js、Chrome 和 @playwright/mcp 0.0.85。把环境变量 `MCP_CLI` 设为该包 cli.js 的绝对路径。脚本默认使用 macOS 的 DeepSeek Harness.app。其他安装位置请把环境变量 `DSH_BIN` 设为可执行 CLI 的绝对路径。

```sh
python playwrightme-connection/plugin/test/host.py --with-browser
python playwrightme-connection/plugin/test/host.py --web-ui
```

脚本使用临时 DSH 目录、回环服务、合成样本和模拟模型，无需真实客户数据或密钥。请允许本机回环连接，保持 Python 断言开启。以整个命令退出码为准，只有 0 表示通过。

## 验收步骤

1. 真实 DSH 配合模拟工具和授权回答。读取不询问，首次写入授权，同站第二次写入复用，跨站拒绝。应显示 `PASS DSH read, write consent, reuse and cross-host denial`。
2. 独立启动真实 MCP 和隔离 Chrome，在临时页执行搜索并检查结果，关闭测试页后原标签仍在。通过本地拦截的表单核对跨域目标及保存、删除、发送、查询分类，不向业务站点提交。
3. 应显示 `PASS real MCP search, cleanup, cross-host form inspection`。缺少 MCP、进程提前退出或超时应失败。省略 `--with-browser` 只验证第一段。
4. `--web-ui` 用 DSH 0.3.0-rc.1 的中文 Web 界面和隔离 Chrome，从新用户的「继续」页开始。脚本点击「本对话允许」，应有两次同站合成写入。换站点击「拒绝」后应没有第三次写入，并显示 `PASS DSH Web UI consent, reuse and cross-host denial`。

## 验证边界

已在 macOS、DSH 0.3.0-rc.1 验证。0.2.2-rc.5 的记录来自此前的 headless 回归。界面使用模拟模型和合成浏览器工具，真实 MCP 测试另行运行。Windows 仍需用测试账号验证扩展、真实令牌、侧栏按钮和换会话重新授权。动态页面的实际副作用需单独核实。
