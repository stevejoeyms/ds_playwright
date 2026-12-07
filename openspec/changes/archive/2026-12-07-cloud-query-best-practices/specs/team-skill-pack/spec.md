# Spec: Cloud Console & Data Query Best Practices

## ADDED Requirements

### Requirement: Cloud Console and Data Query Operational Guidance
`team-edition/SKILL.md`, `team-edition/references/CLOUD-AND-DATA-QUERY.md`, and `team-edition/references/PITFALLS.md` SHALL document actionable Playwright MCP `0.0.85` patterns for cloud consoles and data-heavy web UIs, covering snapshot token budgeting, Region/Tenant context locking, async query synchronization, virtualized tables, Portal dialogs, and immediate `BLOCKED` handoff on SSO/MFA/CAPTCHA.

#### Scenario: AC-01 Cloud query reference is packaged and hash-pinned
- **WHEN** `team-edition/build.py`'s `collect_skill_assets` runs
- **THEN** `CLOUD-AND-DATA-QUERY.md` MUST be included in `skill.references` with a valid SHA-256 digest and zero legacy `ds_tmp` markers
