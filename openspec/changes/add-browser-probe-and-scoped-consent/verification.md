## macOS 定向验收
- Node 下运行 playwrightme-connection/plugin/test/smoke.cjs 14 项和 node --test 同目录 controls.cjs 8 项通过。PROBE-01/02 覆盖保存、清除、代次、拒绝凭据、错误文本、超时、释放和清理失败。CONSENT-01–04 覆盖会话、精确主机、拒绝、并发、脚本、目标变化和高风险。
- 以 ds_tmp/offline-mcp/package-lock.json 安装 0.0.85，用 MCP_CLI 指向 cli.js 执行 node test/live.cjs。隔离 Chrome + 原生 stdio，临时标签真实点击并回读，原测试标签未关闭。模拟路由验证跨域 POST、批量删除、外发与只读 GET 查询的识别。首版测试 HTML 未声明编码，中文按钮被归为未知，补 UTF-8 后通过。无法判明时仍单独确认。
- python test/host.py 在真实 DSH 0.2.2-rc.5 隔离 HOME 中挂载策略与 RPC，使用模拟工具、问答和 SSE 服务。读不提示，同站两次写入一次确认，跨站拒绝后收到错误且无写入结果。该测试不验证桌面弹窗或真实扩展。
- python -m unittest discover -s team-edition 3 项通过。检查插件 0.1.8 的 npm pack 清单及哈希，更新本仓构建白名单。未制作 Windows 整包。openspec validate add-browser-probe-and-scoped-consent --strict 通过。

## 交付前待验
Windows DSH 分别测试 Edge 与 Chrome 扩展保存重连、Token 失效、清除、网络离线、策略受限、旧标签不变和手动测试。核对 owner RPC、确认卡三种按钮、上下文压缩、长批次、自动保存、iframe、跨域重定向和真实外发拒绝。记录版本、清理与零写入证据。异步脚本、独立客户端、其他工具不保证拦截。未进行独立界面专家评审、1+1 盲审、封板 Gate、发布或归档。

## 0.1.12 候选复核
授权前置检查被拒或异常时，即使没有 tools/result 也必须释放占用。已复现下一次只读请求被拒，修复后仍要求执行许可单次消费，并保持实际执行期间的互斥。macOS 在 playwrightme-connection/plugin 运行 node --test test/controls.cjs（11 项）、node test/guard.cjs（16 项）、node test/smoke.cjs（16 项）均通过。npm pack 后在根目录运行 python3.13 team-edition/test_build_skill.py（4 项通过）。Windows 实际浏览器连接及授权仍需复测。
