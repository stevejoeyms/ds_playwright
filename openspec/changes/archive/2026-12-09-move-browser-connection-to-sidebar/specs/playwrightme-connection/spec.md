# playwrightme-connection Specification

## MODIFIED Requirements

### Requirement: Settings Card Token Normalization and IPC Fault Recovery
The client Browser Connection panel (mounted in the DSH left sidebar `sidebar.panellist` and `main` slots) SHALL strip common shell assignment prefixes (`export `, `set `, `$env:`) and surrounding quotes from pasted `PLAYWRIGHT_MCP_EXTENSION_TOKEN` strings, reject empty normalized tokens with zero credential writes, and release the `working` lock even when `remote.credentials` rejects.

#### Scenario: AC-04 Shell-prefixed token is normalized before saving
- **WHEN** the user pastes `export PLAYWRIGHT_MCP_EXTENSION_TOKEN="tok-123"` or `$env:PLAYWRIGHT_MCP_EXTENSION_TOKEN='tok-123'` and saves
- **THEN** `save` MUST persist `"tok-123"` without the prefix or quotes

#### Scenario: AC-05 Prefix-only or whitespace token is rejected with zero side effects
- **WHEN** the user pastes `"PLAYWRIGHT_MCP_EXTENSION_TOKEN="` or whitespace
- **THEN** `save` MUST return `{ ok: false }` and MUST NOT call `remote.credentials.set`

#### Scenario: AC-06 IPC rejection releases UI working lock
- **WHEN** `remote.credentials.set` rejects with an error during save
- **THEN** the UI MUST clear `working` back to `false` and display a failure message instead of remaining locked

## ADDED Requirements

### Requirement: Left Sidebar Navigation Registration
The client plugin SHALL declare `@deepseek-ai/dsh-client-ui-layout` and `@deepseek-ai/dsh-client-ui-sidebar` in `dsh.client.inject` and register both `sidebar.panellist` (`id: "playwrightme"`) and `main` (`key: "playwrightme"`) instead of `settings.section`.

#### Scenario: AC-07 Sidebar launcher and main panel share the same panel key
- **WHEN** `apply(ctx)` runs on the client plugin
- **THEN** it MUST inject into `sidebar.panellist` with `id: "playwrightme"` and `label() === "浏览器连接"`, and inject into `main` with `key: "playwrightme"`, and MUST NOT inject into `settings.section`
