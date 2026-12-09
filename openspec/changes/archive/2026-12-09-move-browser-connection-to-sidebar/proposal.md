# Change Proposal: Move Browser Connection UI to Left Sidebar

## Why
Currently `@local/playwrightme-connection` mounts its configuration card inside `settings.section`, requiring users to open **设置 → 浏览器连接** (two levels deep) whenever they want to paste a Playwright extension token, switch between Edge and Chrome, or inspect connection status.

DeepSeek Harness (`0.2.2-rc.5`) provides top-level sidebar launcher + keyed main panel slots (`sidebar.panellist` + `main` via `@deepseek-ai/dsh-client-ui-sidebar` and `@deepseek-ai/dsh-client-ui-layout`). Moving the entry point directly into the left sidebar makes browser connection management a first-class, one-click panel.

## What Changes
1. **Plugin Client Slots & Layout (`playwrightme-connection/plugin/package.json`, `lib/client.js`)**:
   - Replace `dsh.client.inject` target `@deepseek-ai/dsh-client-ui-settings` with `@deepseek-ai/dsh-client-ui-layout` and `@deepseek-ai/dsh-client-ui-sidebar`.
   - Register a `sidebar.panellist` launcher (`id: "playwrightme"`, `order: 60`, `label: () => "浏览器连接"`, inline SVG `BrowserIcon`) and a matching keyed `main` panel (`key: "playwrightme"`).
   - Wrap the existing token/browser controls in a clean full-panel container (title + subtitle + card controls) suitable for the `main` pane, preserving all existing credential normalization, browser switching, and IPC fault-recovery behavior.
   - Bump plugin version from `0.1.5` to `0.1.6`.
2. **Packaging & Lockfile (`playwrightme-connection/plugin/*.tgz`, `team-edition/release.lock.json`)**:
   - Repack `local-playwrightme-connection-0.1.6.tgz`, remove `0.1.5.tgz`, and update `team-edition/release.lock.json` sha256/path/version.
3. **Tests & Documentation**:
   - Update `playwrightme-connection/plugin/test/smoke.cjs` to assert `sidebar.panellist` + `main` registration, `id`/`key` alignment, `BrowserIcon` rendering, and all existing credential/IPC checks.
   - Update user-facing references (`README.md`, `team-edition/README.md`, `team-edition/Install-Team.ps1`, `team-edition/SKILL.md`, `team-edition/references/PITFALLS.md`, `playwrightme-connection/setup-connection.ps1`) from `设置 → 浏览器连接` to `左侧栏「浏览器连接」`.

## Non-Goals
- No changes to the host-side MCP registration logic (`playwrightme-connection/plugin/lib/index.js`) or credential key names (`PLAYWRIGHT_MCP_EXTENSION_TOKEN`, `PLAYWRIGHT_MCP_EXTENSION_TOKEN_CHROME`, `PLAYWRIGHTME_USE_CHROME`).
- No new network calls or background polling.

## Threat Model & Risks
- Same `T2` / `T3` trust boundary as existing plugin: all UI state talks exclusively to `ctx.remote.credentials`, never echoing or logging token values.
- Windows DSH desktop runtime validation of the new sidebar icon/panel remains `pending-target-validation` on macOS dev host until tested on a Windows DSH `0.2.2-rc.5` client.
