# Tasks

## 1. Runtime discovery

- [x] 1.1 Resolve relative descriptor paths against descriptor directory; test relocation plus absolute path compatibility with plugin smoke test.
- [x] 1.2 Improve missing-runtime diagnostic without connection claims; assert no registration and actionable warning in smoke test.

## 2. Distribution contract

- [x] 2.1 Declare supported DSH engine range and document descriptor format, setup guidance, token requirement, and unverified real browser/SSO boundary; inspect package metadata and README.
- [x] 2.2 Run plugin smoke and OpenSpec validation; record evidence in verification.md.

## Adversarial and boundary test matrix
- Relative paths resolve from descriptor directory even if process cwd differs.
- Absolute legacy paths remain accepted.
- Invalid relative candidate falls through to next descriptor.
- Missing files produce no registration and no connection assertion.

## 3. Archive gate
- [ ] 3.1 Complete independent 1+1 blind review before archiving.
