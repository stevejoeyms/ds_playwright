# Tasks

- [x] 1.1 Update `playwrightme-connection/plugin/package.json` (`version: "0.1.6"`, `dsh.client.inject: ["@deepseek-ai/dsh-client-ui-layout", "@deepseek-ai/dsh-client-ui-sidebar"]`).
- [x] 1.2 Update `playwrightme-connection/plugin/lib/client.js` to register `main` (`key: "playwrightme"`) and `sidebar.panellist` (`id: "playwrightme"`, `order: 60`, `BrowserIcon`), wrap `Card` in `Panel` with heading and padding, and update `__playwrightmeConnection.version` to `"0.1.6"`.
- [x] 1.3 Update `playwrightme-connection/plugin/test/smoke.cjs` to verify `main` + `sidebar.panellist` registration, `id`/`key` alignment, `BrowserIcon`, and all existing host/client checks.
- [x] 1.4 Repack `playwrightme-connection/plugin/local-playwrightme-connection-0.1.6.tgz`, remove `0.1.5.tgz`, and update `team-edition/release.lock.json`.
- [x] 1.5 Update navigation/version references in `README.md`, `team-edition/README.md`, `team-edition/Install-Team.ps1`, `team-edition/SKILL.md`, `team-edition/references/PITFALLS.md`, and `playwrightme-connection/setup-connection.ps1`.
- [x] 1.6 Run `node playwrightme-connection/plugin/test/smoke.cjs`, `python3 -m unittest team-edition/test_build_skill.py -v`, and `openspec validate --all --strict`.
