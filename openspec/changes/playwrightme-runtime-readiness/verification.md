# Verification

Code version: `@local/playwrightme-connection` 0.1.7. Environment: macOS development host with Node; Windows DSH/Edge and real extension/SSO unavailable.

| Acceptance | Implementation / test | Command or steps | Result | Evidence |
|---|---|---|---|---|
| Relative runtime descriptor relocation | `plugin/lib/index.js`; `plugin/test/smoke.cjs` | `node playwrightme-connection/plugin/test/smoke.cjs` | Passed; relative node/cli resolve from descriptor location | 12 checks passed, terminal output `SMOKE PASS (12 checks)` |
| Absolute runtime compatibility and browser remount behavior | Existing host smoke cases | Same command | Passed; Edge/Chrome and active/inactive token update cases pass | Same output |
| Missing runtime diagnostic | Host plugin and smoke missing-runtime case | Same command | Passed; no registration and actionable runtime warning | Same output |
| Package and docs | `plugin/package.json`, root README | Inspect files | Passed; version 0.1.7, DSH `>=0.2.2-rc.5 <0.3.0`, setup and limits documented | Working tree |
| Change validation | OpenSpec | `openspec validate playwrightme-runtime-readiness --type change --strict --no-interactive` | Passed | CLI: change valid |
| All current specs and changes | OpenSpec | `openspec validate --all --strict --no-interactive` | Passed, 4/4 | CLI summary |
| Archived changes | OpenSpec | `openspec validate --archived --strict --no-interactive` | Passed, 4/4 | CLI summary |

Real Windows runtime relocation, extension connection, browser automation and intranet SSO: **unverified**; these require target machine and user token. MCP registration only confirms runtime configuration and launch, not browser connectivity.

Final review on 0.1.7 covered AC-08 and AC-09. Reran the 12 smoke checks after adding empty value, directory and missing-file fallback assertions. The 3 team tests passed with `python -m unittest discover -s team-edition -p 'test*.py'`. Rebuilt only the plugin with `npm pack --ignore-scripts --offline` in playwrightme-connection/plugin and recorded SHA256 in team-edition/release.lock.json. Local smoke covers registration with mocks. A real extension connection has not been tested. Reopened the change pending independent blind review. Current and archived strict checks both passed 4/4 after reopening.
