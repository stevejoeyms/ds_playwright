# team-skill-pack Specification

## Purpose
Define the Playwright MCP 0.0.85 best-practice skill pack (`team-edition/SKILL.md` and `team-edition/references/*.md`), checksum-pinned packaging in `build.py`, and pre-flight hash verification in `Install-Team.ps1`.

## Requirements

### Requirement: Adapted Playwright MCP 0.0.85 Best-Practice Skill Pack
`team-edition/SKILL.md` and `team-edition/references/{TOOL-RECIPES,PITFALLS,STATE-AND-ASSERTIONS}.md` SHALL provide Playwright MCP `0.0.85` operational rules adapted to DSH `0.2.2-rc.5` stdio servers (`mcp__playwright_me__*` / `mcp__intranet-edge__*`), with zero references to legacy `rc.1` HTTP background launchers or credential-dumping instructions.

#### Scenario: AC-01 Skill and references match DSH 0.2.2-rc.5 stdio contract
- **WHEN** inspecting `team-edition/SKILL.md` and `team-edition/references/*.md`
- **THEN** they MUST reference `playwright_me` / `intranet-edge` stdio tools and MUST NOT instruct users or models to run legacy `ds_tmp` background HTTP servers, `dsh-client.example.yml`, or `start-mcp.ps1`

### Requirement: Checksum-Pinned Packaging and Installation of Skill References
`team-edition/build.py` SHALL hash-pin `SKILL.md` and every file in `team-edition/references/*.md` inside `release.json`, and `team-edition/Install-Team.ps1` SHALL verify each reference file's SHA-256 before copying it to `$dshHome/skills/team-browser-workflow/references/`, while preserving user-owned skill conflict protection.

#### Scenario: AC-02 Build script pins skill and references with SHA-256
- **WHEN** `team-edition/build.py` packages the team release (tested via unit/manifest helper with synthetic inputs)
- **THEN** `release.json`'s `skill` component MUST include `references` entries with valid filenames and matching SHA-256 digests, and reject null-byte or invalid filenames

#### Scenario: AC-03 Tampered reference file fails checksum verification
- **WHEN** a reference file's SHA-256 does not match `release.json`
- **THEN** `Install-Team.ps1` MUST fail closed via `Assert-Hash` without writing to `$dshHome/skills/team-browser-workflow/references/`
