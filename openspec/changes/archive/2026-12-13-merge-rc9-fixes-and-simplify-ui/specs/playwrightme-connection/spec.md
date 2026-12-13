# Delta Spec: playwrightme-connection

## ADDED Requirements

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
