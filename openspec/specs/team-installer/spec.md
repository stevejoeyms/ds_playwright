# team-installer Specification

## Purpose
Define reliability, StrictMode safety, fail-closed configuration handling, and local fixture smoke behavior for the Windows x64 DSH team installer (`Install-Team.ps1`) and `intranet-browser/smoke.mjs`.

## Requirements

### Requirement: PowerShell StrictMode Safety and Fail-Closed Config Handling
`team-edition/Install-Team.ps1` SHALL run cleanly under `Set-StrictMode -Version Latest` without shadowing `$PROFILE`, without implicit outer-scope coupling in `Get-Desktop`, and without crashing on minimal `profiles/desktop/package.json` structures. When an existing `playwrightme.json` is malformed or lacks required `node`/`cli` string properties, the installer MUST fail closed without overwriting it.

#### Scenario: AC-07 Malformed or incomplete playwrightme.json fails closed
- **WHEN** `playwrightme.json` exists but contains invalid JSON or lacks `node`/`cli` properties
- **THEN** `Install-Team.ps1` MUST throw a clear validation error and MUST NOT overwrite `playwrightme.json`

#### Scenario: AC-08 Staging directory cleaned up on runtime extraction failure
- **WHEN** `Expand-Archive` or `Move-Item` fails while staging the browser runtime
- **THEN** `Install-Team.ps1` MUST remove the temporary `.stage-*` directory before propagating the error

### Requirement: Fixture Smoke Fail-Fast on Invalid Stdout
`intranet-browser/smoke.mjs` SHALL handle non-JSON lines on child stdout by rejecting pending requests immediately rather than crashing the line listener and waiting for timeout.

#### Scenario: AC-09 Non-JSON stdout line fails fast
- **WHEN** the spawned MCP child emits a non-JSON line on stdout while a request is pending
- **THEN** `smoke.mjs` MUST reject the pending request immediately with a parse error instead of hanging until the 30s timeout
