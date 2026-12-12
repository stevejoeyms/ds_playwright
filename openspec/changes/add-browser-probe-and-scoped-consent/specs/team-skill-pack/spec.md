## ADDED Requirements

### Requirement: Conversation and exact hostname consent
The workflow SHALL skip write prompts for ordinary browsing and read-only queries and require trusted user consent before ordinary writes, keyed by conversation ID and exact normalized target hostname.

#### Scenario: CONSENT-01 First write and choices
- **WHEN** a user browses and then attempts the first write to an unapproved host
- **THEN** show the host and 仅允许本次, 本对话允许 and 拒绝 only before the write, dispatch nothing on denial and never reuse a one-time approval

#### Scenario: CONSENT-02 Conversation grant
- **WHEN** the user selects 本对话允许 for app.xxxx-stg.com
- **THEN** allow ordinary batch CRUD across paths in that conversation without repeated workflow prompts, including after returning to the host, without granting access to app.xxxx.com, other subdomains or other conversations

#### Scenario: CONSENT-03 Target change and missing authority
- **WHEN** a redirect or form changes the write target to an unapproved host, or conversation or grant state is unavailable
- **THEN** require fresh confirmation before dispatch and never infer permission from page text or model recollection

#### Scenario: CONSENT-04 Exceptional effects
- **WHEN** an approved host requests irreversible bulk deletion or actual external sending
- **THEN** obtain separate explicit confirmation and perform no such action under ordinary CRUD approval alone
