# Design: Left-Sidebar Browser Connection Panel

## Slot Wiring in DSH `0.2.2-rc.5`
In DSH `0.2.2-rc.5`, top-level sidebar items pair two Cordis slots using a shared identifier (`PANEL_ID = "playwrightme"`):
1. `sidebar.panellist`: registered with `{ name: "sidebar.panellist", id: "playwrightme", order: 60, label: () => "浏览器连接" }` and an icon component `BrowserIcon({ size = 16 })`.
2. `main`: registered with `{ name: "main", key: "playwrightme" }` and a render function `() => h(Panel, api)`.

Both registrations are wrapped in `ctx.effect(..., label)` when `ctx.effect` is available so Cordis disposes both slot entries cleanly on plugin unload/reload.

## Panel Layout
Because `main` renders directly into the workspace main pane (unlike `settings.section`, which provides an outer title and padding), `Panel` renders:
- Outer container (`padding: "28px 32px"`, `height: "100%"`, `overflowY: "auto"`, `boxSizing: "border-box"`).
- Header block with `h2` (`"浏览器连接"`) and subtitle (`"为已登录的 Edge 或 Chrome 保存 Playwright 扩展 Token，让 Harness 接管当前浏览器标签页。"`).
- The existing `Card` form controls (`Edge`/`Chrome` selector, per-browser token status, password input, Save/Clear buttons, feedback message, and security/reconnect hints).

## Packaging
`npm pack` in `playwrightme-connection/plugin/` generates `local-playwrightme-connection-0.1.6.tgz`. `team-edition/release.lock.json` is updated with the new path, version, and SHA-256 digest so `team-edition/Install-Team.ps1` and `team-edition/build.py` continue to verify integrity fail-closed.
