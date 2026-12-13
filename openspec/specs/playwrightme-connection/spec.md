# playwrightme-connection Specification

## Purpose
Manage the DSH `@local/playwrightme-connection` host/client plugin lifecycle, per-browser extension token credentials (`msedge`/`chrome`), live MCP server remounting, and Settings Card fault recovery.

## Requirements

### Requirement: Active Browser Token Update Remount
When `credentials/reference-updated` fires for the active browser's token reference (`PLAYWRIGHT_MCP_EXTENSION_TOKEN` for `msedge`, or `PLAYWRIGHT_MCP_EXTENSION_TOKEN_CHROME` for `chrome`), the host plugin SHALL dispose the existing `playwright_me` MCP server registration and re-register it so the child process receives the updated credential without restarting DSH.

#### Scenario: AC-01 Active Edge token saved or replaced triggers remount
- **WHEN** the active browser is `msedge` and `credentials/reference-updated` fires with `PLAYWRIGHT_MCP_EXTENSION_TOKEN`
- **THEN** the host plugin MUST dispose the prior `playwright_me` registration once and register `playwright_me` again with `--browser msedge` and `${credential:PLAYWRIGHT_MCP_EXTENSION_TOKEN}`

#### Scenario: AC-02 Inactive browser token update causes zero side effects
- **WHEN** the active browser is `msedge` and `credentials/reference-updated` fires with `PLAYWRIGHT_MCP_EXTENSION_TOKEN_CHROME`
- **THEN** the host plugin MUST NOT dispose or re-register the active `playwright_me` server

#### Scenario: AC-03 Active Chrome token cleared triggers remount
- **WHEN** the active browser is `chrome` and `credentials/reference-updated` fires with `PLAYWRIGHT_MCP_EXTENSION_TOKEN_CHROME`
- **THEN** the host plugin MUST dispose the prior registration and re-register `playwright_me` for `chrome` so the stale token is dropped from the child process environment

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

### Requirement: Left Sidebar Navigation Registration
The client plugin SHALL declare `@deepseek-ai/dsh-client-ui-layout` and `@deepseek-ai/dsh-client-ui-sidebar` in `dsh.client.inject` and register both `sidebar.panellist` (`id: "playwrightme"`) and `main` (`key: "playwrightme"`) instead of `settings.section`.

#### Scenario: AC-07 Sidebar launcher and main panel share the same panel key
- **WHEN** `apply(ctx)` runs on the client plugin
- **THEN** it MUST inject into `sidebar.panellist` with `id: "playwrightme"` and `label() === "浏览器连接"`, and inject into `main` with `key: "playwrightme"`, and MUST NOT inject into `settings.section`

### Requirement: Compatible presentation for browser write approvals
The connection plugin SHALL present ordinary browser write consent as a blocking DSH selection with three explicit choices. Exceptional actions SHALL retain separate blocking two-action approval.

#### Scenario: AC-08 Ordinary write choices and reuse
- **WHEN** a conversation first attempts a write to a host on DSH 0.3.0-rc.1
- **THEN** DSH MUST show the actual host and three choices, dispatch no write before the answer, and reuse conversation consent only for ordinary writes to that host in that conversation

#### Scenario: AC-09 Exceptional actions and non-authorizing answers
- **WHEN** an exceptional action is requested or a question is refused, skipped, or answered with custom text
- **THEN** exceptional actions MUST require their own two-action approval, and refusal, skip, or custom text MUST cause zero writes and grant zero authorization

#### Scenario: AC-10 Cancellation during reinspection
- **WHEN** the original write is cancelled during the target reinspection after consent
- **THEN** the plugin MUST dispatch zero writes for that request and create no new conversation grant, even if the reinspection returns successfully
