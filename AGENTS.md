# mibo-ai/skills

Public repository of Agent Skills that help a coding agent connect an AI agent to Mibo, write Mibo tests and read results. MIT licensed.

## Public repository rule

This repository is public. Nothing private may enter it: no private repository names or PR numbers, absolute local paths, personal names or emails, internal hostnames, secrets or credential-shaped strings, and no code copied from private sources. Write everything from scratch. Use placeholders such as `<your-api-key>` in examples.

## Layout

- `scripts/check-leaks.mjs`: leak scanner for tracked and staged files, with a self-test.
- `test/fake-model/`: dependency-free OpenAI-compatible fake model server driven by a JSON scenario.
- `test/samples/`: small uninstrumented agents, one per SDK. Each has its own README and lockfile.
- `test/run-samples.mjs`: starts the fake model and runs every sample.

## Checks

- `npm run check`: leak scanner self-test, the scan, and a check that every unpushed commit uses a GitHub noreply author and committer email. Maintainers add private patterns, one regular expression per line, to the untracked `.leakcheck-local`.
- `npm run test:fixtures`: runs every sample against the fake model. Needs `uv` and `npm`. Model calls stay on loopback.
