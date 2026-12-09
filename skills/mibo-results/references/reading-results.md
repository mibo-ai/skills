# Reading results

`trace <id>` returns a `verdict`, an optional `evaluationSkipReason` with `guidance`, and `results`, one per test that applied. A result carries `status`, `checkCount` and `checks`, failed first, then skipped, then passed.

## Verdicts

| Verdict | Say | Next |
| --- | --- | --- |
| `passed` | Every test that applied passed. Name how many tests and checks. | Done, or `mibo-tests` for more coverage. |
| `failed` | At least one check failed. Name the tests and checks. | [Explain a failure](explain-failure.md). |
| `checking` | Mibo is still evaluating. | Run `trace` again in a few seconds. |
| `not_checked` | Nothing was evaluated. Read `evaluationSkipReason`. | See below. |
| `no_test_covered` | Tests exist but none applied to this trace. | `mibo-tests`, to check that scenarios and filters match. |

## Why a trace was not checked

`evaluationSkipReason` and `guidance.action` come from fixed lists.

| Reason | Meaning | Action |
| --- | --- | --- |
| `no_tests` | The agent has no test. | `mibo-tests`. |
| `inactive_tests` | Every test is disabled. | Enable one with `mibo-tests`. |
| `skipped` | The trace was set aside. | Read the check detail, and report a bug if it looks wrong. |
| `archived` | The agent is archived. | Restore it in the dashboard. |
| `email_unverified` | The owner has not verified the email. | The owner verifies it. |
| `over_quota` | The plan's trace limit is used. | `mibo` limits reference. |
| `expired` | The trace is past the plan's history window. | Send a new trace. |

## Skipped checks

A skipped check is neither a pass nor a failure. Read `skipReason`.

| Reason | Cause |
| --- | --- |
| `tool_calls_not_captured` | The trace holds no tool calls. Fix capture, `mibo-instrument` or, for n8n, Return Intermediate Steps. |
| `ai_evaluation_limit` | The AI-evaluation allowance is used. |
| `procedural_replay` | A semantic check never runs in a replay. |
| others | Run `authoring-rules` for the full list in `checkSkipReasons`. |

A result whose checks are all skipped does not pass. Say that nothing was proven.

## Counts and cuts

- `checkCount` is the total. When `checksTruncated` is true, the rest of that result is only in the dashboard. Say so.
- When `resultsMore` is true, repeat `trace` with a higher `--max-pages`.
- `hiddenWithoutContent` in `traces` counts traces Mibo hides because they carry no message content. They are capture faults.
