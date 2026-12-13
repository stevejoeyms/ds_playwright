# Design: SSOT Client Entry, Owner Guard, Envelope Compatibility & Minimalist UI

## 1. Threat Model & Invariants
- 运行前提：`T2 内网受管终端`，DSH 宿主通过 Cordis Loader 与 Typert RPC 连接本插件；扩展 Token 仅存于 DSH 凭据存储，不写入日志或插件配置。
- 不变量：
  1. **Client 唯一权威源（SSOT）**：`playwrightme-connection/plugin/client.js` 为唯一客户端实现，`package.json` 的 `exports["./client"]` 与 `files` 均指向 `./client.js`，删除 `lib/client.js` 避免双份手工镜像漂移；同步更新 `team-edition/build.py` 的 `.tgz` 白名单与 `team-edition/release.lock.json`。
  2. **Owner 权限 Fail-Closed**：`playwrightme/check` 仅放行 `owner`；`ownerOf(invocation)` 当 `'peer' in invocation && invocation.peer && 'principal' in invocation.peer` 时严格读取 `invocation.peer.principal`（即使畸形/为空也不回退到陈旧 `invocation.principal`），否则回退 `invocation?.principal`。若 `invocation` 非空但两者均缺失，记录**仅一次**脱敏诊断告警（不含 Token/PII）并拒绝（返回 `unavailable`），防止未来协议字段迁移再次静默失效。
  3. **RPC 信封安全解包**：若 `response` 含 `'ok'` 或 `'value'` 键，则严格按信封处理：`response.ok === false ? 'unavailable' : response.value?.status`（绝不回退读取顶层 `response.status` 避免畸形冲突信封误报）；仅当两者均不存在（legacy 宿主）时读取 `response?.status`。未知状态与 `unavailable` 绝不映射为 `passed`。
  4. **极简 UI 与元数据完备**：面板保留核心操作（浏览器选择、单行聚合状态、Token 输入/保存/测试/清除）与 1 条精简 Token 安全说明（保留三要素：仅存本机 DSH 凭据存储、连接时随启动参数传递对本机管理员/EDR 可见、仅在受管设备使用）；移除重启/升级/内部探活说明。`locale/zh.json` 与 `locale/en.json` 提供 `meta.title` / `meta.description` 并通过 `./locale/*.json` 导出。

## 2. Consumers & Compatibility
- `dsh-app://app/plugins/??@local/playwrightme-connection/client.js`（DSH 0.3.0-rc.1）与 `exports["./client"]`（DSH 0.2.2-rc.5）统一消费包根 `client.js`。
- `engines.dsh` 设为 `">=0.2.2-rc.5 <0.3.0 || >=0.3.0-rc.1"`，在标准 semver（无论是否开启 `includePrerelease`）下同时兼容 `0.2.2-rc.5` 与 `0.3.0-rc.1`。
- 已知消费点：`lib/policy.js`、`client.js`、`package.json`、`test/smoke.cjs`、`test/guard.cjs`、`team-edition/build.py`、`team-edition/release.lock.json`、`team-edition/test_build_skill.py`。
- 排除项（左移边界）：不修改 `lib/controls.js` 与 `lib/policy.js` 中已通过 `0.1.8` 审查的 `Consent`/`Probe`/`admitted`/`busy` 写入授权状态机。
