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

### Requirement: Host Principal Compatibility and Fail-Closed Check Guard
`playwrightme/check` SHALL extract the caller principal via `ownerOf(invocation)` (reading `invocation.peer.principal` whenever `'principal' in (invocation?.peer || {})`, otherwise falling back to `invocation?.principal`), emit a single sanitized diagnostic warning when a non-null `invocation` lacks any principal, and MUST return `{ status: 'unavailable' }` without invoking the handler whenever `isOwner(invocation)` is false, `signal?.aborted` is true, or `browser`/`mode` is invalid.

#### Scenario: AC-11 DSH 0.3.0 peer.principal owner is admitted and non-owners or malformed peer.principal are rejected
- **WHEN** `playwrightme/check` is invoked with `{ peer: { principal: { kind: 'owner' } } }` or legacy `{ principal: { kind: 'owner' } }`
- **THEN** `isOwner(invocation)` MUST return `true` and invoke the check handler
- **WHEN** `invocation` has `peer.principal` malformed/empty (even alongside legacy `principal: { kind: 'owner' }`), `peer.principal.kind === 'member'`, missing `principal`, or is `undefined`
- **THEN** `isOwner(invocation)` MUST return `false`, `check` MUST return `{ status: 'unavailable' }` with zero handler invocations, and missing-principal diagnostics MUST warn at most once without leaking secrets

### Requirement: RPC Envelope Status Unwrapping and Package-Root Client SSOT
The plugin SHALL expose `client.js` at the package root (`exports["./client"] = "./client.js"`, included in `files`) as the single source of truth, declare `engines.dsh` as `">=0.2.2-rc.5 <0.3.0 || >=0.3.0-rc.1"`, keep `team-edition/build.py` aligned with the packed `.tgz` file set, and strictly separate enveloped (`'ok' in response || 'value' in response`) from legacy `{ status }` check responses.

#### Scenario: AC-12 Enveloped and legacy check responses map accurately without false positives
- **WHEN** `props.check` resolves with `{ ok: true, value: { status: 'passed' } }` or legacy `{ status: 'timeout' }`
- **THEN** `Card` MUST display the corresponding status message (`passed` or `timeout`)
- **WHEN** `props.check` resolves with `{ ok: false, value: { status: 'passed' } }`, `{ ok: true, value: {}, status: 'passed' }`, `{ status: 'unavailable' }`, `{ status: 'custom_unknown' }`, or rejects
- **THEN** `Card` MUST treat the result as unavailable and MUST NOT display `"连接通过"`

### Requirement: Minimalist Browser Connection Copy and Plugin Description Metadata
The Browser Connection panel SHALL merge browser token status into a single scannable line, omit internal restart, upgrade, and temporary-tab probe explanations while retaining the concise Token security notice (local DSH credential store, browser launch-arg exposure to local admin/EDR, managed devices only), and the plugin package SHALL export `locale/zh.json` and `locale/en.json` with `meta.title` and `meta.description`.

#### Scenario: AC-13 Minimalist panel copy and exported plugin locale metadata
- **WHEN** `Card` renders in `client.js`
- **THEN** it MUST NOT render restart/upgrade or internal-probe prose (`重启 Harness` / `首次安装或升级` / `本地搜索并关闭`), MUST render a single merged status line, and MUST retain the Token storage/EDR/managed-device security notice
- **WHEN** inspecting `package.json`, the packed `.tgz`, and `locale/{zh,en}.json`
- **THEN** `package.json` MUST export `"./locale/*.json"` and include `"locale"` and `"client.js"` in `"files"`, both locale files MUST provide non-empty `meta.title` and `meta.description`, and `team-edition/build.py` MUST accept the packed `.tgz` contents
