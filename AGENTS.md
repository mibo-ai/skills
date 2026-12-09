# mibo-ai/skills

Public repository of Agent Skills that help a coding agent connect an AI agent to Mibo, write Mibo tests and read results. MIT licensed.

## Public repository rule

This repository is public. Nothing private may enter it: no private repository names or PR numbers, absolute local paths, personal names or emails, internal hostnames, secrets or credential-shaped strings, and no code copied from private sources. Write everything from scratch. Use placeholders such as `<your-api-key>` in examples.

## Layout

- `scripts/check-leaks.mjs`: leak scanner for tracked and staged files, with a self-test.
- `shared/mibo.mjs`: the one helper source. `npm run build` copies it to `skills/<name>/scripts/mibo.mjs`. Never edit a copy.
- `skills/<name>/`: one folder per skill with `SKILL.md` and `references/`.
- `scripts/check-skills.mjs`, `scripts/build-skills.mjs`: skill checks and the helper copy step.
- `test/fake-mibo/`: in-process fake of the setup API routes the helper uses. The L0 target. `authoring.mjs` adds the trace detail, test, replay and report routes and enforces their request shapes.
- `test/authoring.test.mjs`: L0 tests for the test, results, replay and report commands, and the scripted flow from trace to report.
- `test/helper.test.mjs`, `test/check-skills.test.mjs`: L0 helper tests and L1 check tests.
- `test/fake-n8n/`: in-process fake of the n8n public API routes the n8n commands use. `test/n8n.test.mjs` holds their L0 tests.
- `test/n8n/`: two n8n workflows and a README for running the skill on a local n8n. Not part of `npm test`.
- `test/fake-model/`: dependency-free OpenAI-compatible fake model server driven by a JSON scenario.
- `test/samples/`: small uninstrumented agents, one per SDK or route. Each has its own README and lockfile.
- `test/run-samples.mjs`: starts the fake model and runs every sample.
- `test/fake-otlp/`: loopback stand-in for Mibo's trace intake. It decodes OTLP protobuf, OTLP JSON and the custom JSON body, with no dependencies. With an API key it applies Mibo's intake rules: valid IDs, a configured service name, and message content only at the keys and roles Mibo reads.
- `test/patches/<sample>.patch`: the reference patch for one sample. It applies the matching `mibo-instrument` reference.
- `test/run-instrumented.mjs`: the L3 proof. Applies each patch to a copy of its sample, runs it and asserts the trace.

## Checks

- `npm run check`: leak scanner self-test, the scan, and a check that every unpushed commit uses a GitHub noreply author and committer email. Maintainers add private patterns, one regular expression per line, to the untracked `.leakcheck-local`.
- `npm run check` also runs the skill checks: frontmatter, name rules, description length, internal links and helper drift.
- `npm test`: helper tests against the fake Mibo API, and the check tests. Dependency-free and loopback only.
- `npm run build`: copies the helper into each skill.
- `npm run test:fixtures`: runs every sample against the fake model. Needs `uv` and `npm`. Model calls stay on loopback.
- `npm run test:instrumented [sample ...]`: applies each reference patch and checks the exported trace for service name, message content and a tool step. Needs `uv`, `npm`, `git` and Docker with the `otel/opentelemetry-collector` image for the Collector route. Exports stay on loopback, and a refusing loopback proxy fails a run that tries another host. A patch's added dependencies and content-capture settings must also appear in its reference file.

## Skill and helper rules

- Every skill states what it never does. A description is a routing rule with concrete trigger phrases.
- The helper opens with a short comment on what it is for and what it does with credentials. Keep it accurate.
- The helper follows the setup API's helper requirements. A change that touches secrets, origins, redirects or files needs a test that proves the rule.
- Strings that users or traces wrote stay inside `untrustedContent` fields in helper output and in skill text.
