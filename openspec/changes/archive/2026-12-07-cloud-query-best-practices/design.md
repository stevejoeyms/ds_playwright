# Design: Cloud Console & Data Query Best Practices

## 1. Threat Model & Scope
- **Tier**: `T2 企业内网受管终端`。
- **Auth & CAPTCHA Boundary**: 遇到 SSO 重定向、MFA 或人机验证时立即停下报 `BLOCKED`，交由用户在已连接的本机浏览器标签页手动完成，严禁模型循环尝试绕过。

## 2. Core Patterns Added
1. **Snapshot 预算控制（解决 Token 爆炸与截断）**：初始定位后禁止每步拉全页 `browser_snapshot({})`，改用 `depth: 3` + `browser_find(text, maxResults)` + `browser_snapshot({ target })` 局部观察。
2. **云控制台上下文三锁定**：执行任何查询或测试前，先在顶栏核对 **环境 + 区域（Region）+ 项目/租户/账号**。
3. **异步查询同步协议**：查询前记录首行/总数基线 → 触发查询 → 等待骨架屏/loading 消失或 `network_requests` 完成/首行变化 → 仅对表格 `target` 做局部快照核对，防止将旧表当新结果。
4. **虚拟滚动与 Portal 弹窗**：虚拟列表未渲染行不代表无数据（必须用搜索/筛选条件核对）；抽屉/弹窗/下拉常挂载在 `body` Portal 下，打开后需用 `browser_find` 或从 `dialog`/`listbox` 根节点重新取 `target`。

## 3. Packaging Compatibility
- `team-edition/build.py` 的 `collect_skill_assets` 自动收录 `references/*.md` 并计算 SHA-256，无需修改打包脚本或安装器逻辑。
