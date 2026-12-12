## ADDED Requirements

### Requirement: Live connection probe
The plugin SHALL verify the active extension connection with a bounded real browser action after active token save and on manual request.

#### Scenario: PROBE-01 Local search succeeds
- **WHEN** the current registration completes a temporary local search with a fresh marker
- **THEN** show success only on matching readback, close only the owned tab and make no external search or business write

#### Scenario: PROBE-02 Incomplete or stale result
- **WHEN** a probe fails, times out or belongs to an obsolete registration
- **THEN** release its lock, surface actionable failure for the current attempt and never overwrite newer status, erase saved credentials or expose secrets
