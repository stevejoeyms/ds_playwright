# Proposal

Threat model: T2 managed intranet endpoint. Observable result: unavailable runtime is diagnosable and installed runtime paths can relocate. Out of scope: licensing, token validation and claiming browser/SSO connectivity.

## Why
A missing or moved external Playwright runtime leaves the sidebar available while the host silently fails to register its MCP server. Relative descriptor paths and clear diagnostics make packaged deployments more robust.

## What Changes
- Resolve descriptor paths relative to their descriptor while preserving absolute paths.
- Make missing-runtime logs give actionable setup guidance without claiming a connection.
- Declare supported DSH engine range and document runtime setup and limits.

## Capabilities
### New Capabilities

### Modified Capabilities
- `playwrightme-connection`: descriptor resolution and runtime availability behavior.

## Impact
Host plugin, package metadata, README, deterministic smoke test, and connection spec.
