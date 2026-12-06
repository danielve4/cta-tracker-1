# CLAUDE.md

Read AGENTS.md first; it is the project guide for every agent.

@AGENTS.md

## The one rule to never skip

Every change that ships to the app bumps `version` in `cta-tracker/package.json` (and the matching
fields in `cta-tracker/package-lock.json`) and adds an entry at the top of `cta-tracker/CHANGELOG.md`,
in the same PR. See "Versions and the changelog" in AGENTS.md.
