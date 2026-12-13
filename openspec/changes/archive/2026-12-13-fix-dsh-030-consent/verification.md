## 独立 1+1 评审

- 编码前预审通过。确认 DSH 0.3.0-rc.1 的审批限制、可信回答校验和现有 engines 范围。采纳取消期间不得留下会话许可的边界，增加 AC-10。
- 实现后独立只读盲审通过。核对三选项请求、高风险单独审批、无效回答和取消。采纳界面 E2E 使用 0.3.0-rc.1 中文新用户流程的说明。

## 封板验证

| 环境和命令 | 结果 |
| --- | --- |
| `node --test playwrightme-connection/plugin/test/controls.cjs` | 10 项通过。无效/拒绝回答零授权，单次许可不复用，普通许可不覆盖高风险，取消复查不留授权 |
| `node playwrightme-connection/plugin/test/smoke.cjs` 及 Node 语法检查 | 14 项通过，源码和测试语法检查通过 |
| `python3.13 playwrightme-connection/plugin/test/host.py --with-browser` | macOS DSH 0.3.0-rc.1 headless 通过。Playwright MCP 0.0.85 和隔离 Chrome 搜索、清理及跨站表单识别通过 |
| `python3.13 playwrightme-connection/plugin/test/host.py --web-ui` | macOS DSH 0.3.0-rc.1 的真实网页授权界面通过。显示三项，两次同站写入获准，跨站拒绝无写入 |
| 插件目录 `npm pack --dry-run --offline --json` | 0.1.8 包清单 6 项，包含策略和宿主/客户端代码，排除测试 |
| `python3.13 -m unittest discover -s team-edition` | 3 项通过 |
| `openspec validate --all --strict` | 封板时 6 项通过 |

归档后再次执行严格校验，5 项通过。主规格和归档增量一致，E2E 引用存在。校验发现团队 Skill 主规格中两个场景使用 AC-01，将云查询场景编号修为 AC-04，场景内容和历史归档不变。

授权 E2E 使用本机模拟模型和合成浏览器工具。真实浏览器测试单独运行。DSH 0.2.2-rc.5 的兼容性基于既有通用问答接口，未重跑该版本。Windows 桌面、扩展和 DSH 0.3.0 正式版本次未验证。团队 Windows 构建输入、插件版本和发布流程未动。
