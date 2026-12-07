# Proposal: Cloud Console & Data Query Best Practices (`cloud-query-best-practices`)

- **Threat Model**: `T2 企业内网受管终端`（在已授权的云控制台/企业 SaaS 页面执行功能测试与数据查询；严禁尝试绕过 SSO/MFA/CAPTCHA，严禁未授权触碰计费、删除、变更配置等高危操作）。
- **Observable Outcome**:
  1. 针对社区与工程调研中高频反馈的 Playwright MCP 痛点（Token 爆炸/全页快照截断、云控制台多区域/多租户错配、异步查询竞态读旧表、虚拟滚动漏行、Portal 抽屉/弹窗失焦、SSO/人机验证死循环），补充实战最佳实践。
  2. 新增 `team-edition/references/CLOUD-AND-DATA-QUERY.md`，并精炼更新 `team-edition/SKILL.md` 与 `team-edition/references/PITFALLS.md`，让团队成员在云页面做功能测试与数据查询时一次走顺。
- **Out of Scope**:
  - 不修改 `build.py` / `Install-Team.ps1` 核心机制（已自动扫描并校验 `references/*.md`）。
  - 不引入绕过反爬/验证码的任何脚本或插件代码。
