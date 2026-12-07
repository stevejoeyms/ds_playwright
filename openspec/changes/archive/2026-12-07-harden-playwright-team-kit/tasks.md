# Tasks: Harden DSH Playwright Team Kit

- **Impact Categories**: `recovery-concurrency`, `browser-runtime`
- **Verification Tiers**:
  - **Stage 1 (Fast Gate)**: `node playwrightme-connection/plugin/test/smoke.cjs` + `node --check` on JS/MJS files + PowerShell syntax/AST check (if `pwsh` available, else static inspection) + `openspec validate --all --strict`.
  - **Stage 2 (Final Gate)**: Full `smoke.cjs` (including adversarial & boundary matrix) + `openspec validate --all --strict` + `git diff` inspection.
  - **Windows Target Smoke (`N/A` in macOS sandbox)**: `Install-Team.ps1` end-to-end execution and `intranet-browser/smoke.mjs` against Windows x64 `node.exe` / Edge cannot run on macOS; offline unit tests cover plugin host/client contracts, while Windows target-machine validation remains tracked as `pending-target-validation` in `team-edition/release.lock.json`.

## Adversarial & Boundary Test Matrix (Solidified for Review)
1. **Active Edge token update remount (`AC-01`)**: Active `msedge`, emit `EDGE_TOKEN_REF` update -> `disposed() === 1`, `calls.length === 2` with `--browser msedge`.
2. **Inactive Chrome token update zero-side-effect (`AC-02`)**: Active `msedge`, emit `CHROME_TOKEN_REF` update -> `disposed() === 0`, `calls.length === 1` (no remount).
3. **Active Chrome token update remount (`AC-03`)**: Active `chrome`, emit `CHROME_TOKEN_REF` update -> `disposed() === 1`, `calls.length === 2` with `--browser chrome`.
4. **Shell-prefixed & quote-wrapped token normalization (`AC-04`)**: `export PLAYWRIGHT_MCP_EXTENSION_TOKEN="tok-123"` & `$env:PLAYWRIGHT_MCP_EXTENSION_TOKEN='tok-123'` -> normalized to `tok-123`.
5. **Empty / prefix-only / whitespace token rejection (`AC-05`)**: `"PLAYWRIGHT_MCP_EXTENSION_TOKEN="` or `"   "` -> returns `{ ok: false }` with zero `credentials.set` calls.
6. **IPC rejection unlocks UI `working` state (`AC-06`)**: Mock `credentials.set` rejecting -> `onSave` catches/clears `working` (`setWorking(false)` called) and sets error message without unhandled rejection.
7. **Concurrent `credentials/reference-updated` serialization**: Burst of `USE_CHROME_REF` + `CHROME_TOKEN_REF` events -> serialized through `chain`, `disposed()` matches prior registrations (`calls.length - 1`).

## Implementation Checklist
- [x] **T1 (Tests first)**: Add adversarial & boundary checks (Matrix #1–#7) to `playwrightme-connection/plugin/test/smoke.cjs` and observe them fail against current code.
- [x] **T2 (Host plugin)**: Update `playwrightme-connection/plugin/lib/index.js` to handle active browser token updates (`EDGE_TOKEN_REF` / `CHROME_TOKEN_REF`) with `force` remount while ignoring inactive browser token updates.
- [x] **T3 (Client UI)**: Update `playwrightme-connection/plugin/lib/client.js` to harden `normalizeToken` (strip `export ` / `set ` / `$env:` prefixes) and wrap async handlers (`refresh`, `onSave`, `onClear`, `onBrowser`) in `try/catch/finally` so `working` never locks.
- [x] **T4 (Installer & Smoke)**: Harden `team-edition/Install-Team.ps1` (`$profilePkgPath`, explicit `Get-Desktop -ExpectedThumbprint`, StrictMode-safe JSON navigation, Fail-Closed `playwrightme.json` check, `$staging` cleanup on error) and `intranet-browser/smoke.mjs` (fail-fast JSON parse error handling).
- [x] **T5 (Gate & Review)**: Run Stage 1 & Stage 2 gates (`smoke.cjs`, `node --check`, `openspec validate --all --strict`) and complete 1+1 read-only blind review.
