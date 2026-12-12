# Design

## Context
The host reads descriptors from environment and DSH home locations; installers currently write absolute paths.

## Goals / Non-Goals
**Goals:** Support relative descriptors and actionable runtime failure reporting while preserving existing absolute configurations.

**Non-Goals:** Installing runtime automatically, validating browser tokens, or asserting extension/SSO connectivity.

## Decisions
Descriptor location is the sole base for relative entries. Existing absolute paths remain compatible. A missing descriptor remains a startup warning because the sidebar remains usable for configuration, but logs state server registration did not happen.

## Risks / Trade-offs
[Relative paths from a malformed descriptor] → validate both resolved files before accepting it and continue to later candidates.
