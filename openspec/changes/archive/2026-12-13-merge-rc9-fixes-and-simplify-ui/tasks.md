# Tasks

Impact Categories: `browser-runtime`, `ui-ia`, `cross-repo`

## Adversarial & Boundary Test Matrix
1. **Owner 判定正反例 (`test/guard.cjs`)**：`peer.principal` owner 放行、legacy `principal` owner 放行、`peer.principal` 覆盖陈旧 `principal`、畸形/空 `peer.principal` 即使并存 legacy owner 也拒绝、`member`/空对象/`undefined` 拒绝、`remote()` 拒绝时 handler 零调用（含 `aborted`/非法 `browser`/`mode`）、缺失 principal 仅告警一次且不泄密。
2. **RPC 信封正反例 (`test/smoke.cjs`)**：`{ ok: true, value: { status: 'passed' } }` 显示连接通过；legacy `{ status: 'timeout' }` 显示超时；`{ ok: false, value: { status: 'passed' } }`、`{ ok: true, value: {}, status: 'passed' }`、`{ status: 'unavailable' }`、`{ status: 'weird' }` 及 rejected promise 必须全部判为不可用/失败而非通过。
3. **SSOT 包结构与双版本 semver 校验 (`test/smoke.cjs`, `team-edition/test_build_skill.py`)**：包根 `client.js` 存在、`lib/client.js` 已移除、`package.json` `exports["./client"] === "./client.js"`、`files` 含 `"client.js"` 与 `"locale"`、`engines.dsh` 同时匹配 `0.2.2-rc.5` 与 `0.3.0-rc.1`；`npm pack` 实包 `.tgz` 通过 `team-edition/build.py` 白名单与 `release.lock.json` 校验。
4. **极简 UI 文案与 T2 安全告知 (`test/smoke.cjs`)**：`client.js` 渲染树不包含 `重启 Harness`、`首次安装或升级`、`本地搜索并关闭`，渲染单行聚合状态，且保留 DSH 凭据存储、启动参数/EDR 可见、受管设备限制三要素；`AC-04`/`AC-05`/`AC-06` 行为不退化。
5. **插件描述元数据 (`test/smoke.cjs`)**：`locale/zh.json` 与 `locale/en.json` 含非空 `meta.title` 与 `meta.description`。

## Implementation & Verification Steps
- [x] Left-shift review (`codex` / `gpt-6.3-astra` medium) on proposal/design/specs/tasks and incorporate all P1/P2 gaps.
- [x] Merge `lib/policy.js` (`ownerOf`/`isOwner` + one-time missing-principal diagnostic) and add `test/guard.cjs` (including `remote()` zero-handler-call checks).
- [x] Move `lib/client.js` -> `client.js` (SSOT), apply strict `D-2` envelope unwrapping, and simplify UI copy per UI/UX spec.
- [x] Add `locale/zh.json` and `locale/en.json`, update `package.json` (`0.1.11`, `exports`, `files`, `engines.dsh`, `description`), pack `.tgz`, and update `team-edition/build.py`, `team-edition/release.lock.json`, and `team-edition/test_build_skill.py`.
- [x] Update `test/smoke.cjs` and run all local gates (`openspec validate`, `smoke.cjs`, `guard.cjs`, `controls.cjs`, `host.py`, `team-edition/test_build_skill.py`).
- [x] Right-shift blind review (`codex` / `gpt-6.3-astra` medium) on `base SHA -> head SHA`, record in `verification.md`, archive change, and re-validate.
