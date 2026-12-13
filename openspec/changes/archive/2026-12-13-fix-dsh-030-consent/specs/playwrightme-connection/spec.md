## ADDED Requirements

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
