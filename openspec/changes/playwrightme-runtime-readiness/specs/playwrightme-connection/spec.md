## ADDED Requirements

### Requirement: Runtime descriptor relocation and diagnostics
The host plugin SHALL resolve relative `node` and `cli` entries against the directory containing the selected runtime descriptor, while continuing to accept existing absolute entries. If no valid runtime can be found, it SHALL log actionable setup guidance and leave the MCP server unregistered without implying that a browser connection was attempted.

#### Scenario: AC-08 Relative runtime descriptor resolves after relocation
- **WHEN** a valid descriptor contains relative node and cli paths
- **THEN** both paths are resolved relative to that descriptor and the MCP server is registered with them

#### Scenario: AC-09 Runtime unavailable is accurately reported
- **WHEN** no candidate descriptor has existing node and cli files
- **THEN** no server is registered and the warning explains how to configure/install runtime and restart DSH
