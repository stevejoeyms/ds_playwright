# Tasks: Cloud Console & Data Query Best Practices

- **Impact Categories**: `content-budget`
- **Verification Tiers**:
  - **Stage 1 & 2**: `python3 -m unittest team-edition/test_build_skill.py -v` + `node playwrightme-connection/plugin/test/smoke.cjs` + `openspec validate --all --strict`.

## Checklist
- [x] **T1 (Content)**: Create `team-edition/references/CLOUD-AND-DATA-QUERY.md`, and update `team-edition/SKILL.md` and `team-edition/references/PITFALLS.md`.
- [x] **T2 (Tests)**: Update `team-edition/test_build_skill.py` to assert `CLOUD-AND-DATA-QUERY.md` is packaged and pinned in `collect_skill_assets`.
- [x] **T3 (Gate & Review)**: Run tests + blind review + archive + commit.
