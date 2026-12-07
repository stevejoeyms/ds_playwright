# Tasks: Integrate Playwright Best Practices into Team Skill Pack

- **Impact Categories**: `content-budget`, `browser-runtime`
- **Verification Tiers**:
  - **Stage 1 (Fast Gate)**: Python unit test for `team-edition/build.py` skill+references manifest/packaging + `node playwrightme-connection/plugin/test/smoke.cjs` + `openspec validate --all --strict`.
  - **Stage 2 (Final Gate)**: Full Python + Node test suites + `openspec validate --all --strict` + `git diff` inspection.
  - **Windows Target Smoke (`N/A` in macOS sandbox)**: `Install-Team.ps1` execution on Windows x64 cannot run on macOS; covered by static inspection and `build.py` manifest contract tests.

## Adversarial & Boundary Test Matrix
1. **Legacy `ds_tmp` leakage check (`AC-01`)**: Assert `team-edition/SKILL.md` and `team-edition/references/*.md` contain no legacy `dsh-client.example.yml`, `start-mcp.ps1`, `rc.1`, or `启动Harness.cmd` references.
2. **Skill + references manifest generation (`AC-02`)**: Test `build.py` helper produces `skill` metadata with `references` list (`TOOL-RECIPES.md`, `PITFALLS.md`, `STATE-AND-ASSERTIONS.md`), valid SHA-256 digests, and `components/` archive entries.
3. **Invalid filename / null-byte rejection (`AC-02`)**: Test `build.py` helper rejects null bytes or unsafe filenames (`../bad.md`) without creating output files.
4. **Existing plugin regression**: `node playwrightme-connection/plugin/test/smoke.cjs` continues passing 11/11 checks.

## Implementation Checklist
- [x] **T1 (Content)**: Author adapted `team-edition/SKILL.md` and `team-edition/references/{TOOL-RECIPES,PITFALLS,STATE-AND-ASSERTIONS}.md`.
- [x] **T2 (Packaging & Installer)**: Update `team-edition/build.py` (extract testable `build_skill_component` helper) and `team-edition/Install-Team.ps1` to verify and install `skill.references`.
- [x] **T3 (Tests)**: Add Python unit tests `team-edition/test_build_skill.py` covering Matrix #1–#3 and run alongside `smoke.cjs`.
- [x] **T4 (Gate & Review)**: Run `openspec validate --all --strict` and 1+1 read-only blind review, then archive and commit.
