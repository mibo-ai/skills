# Replay

A replay runs a test again on stored traces, through Mibo, without sending a new run. Use it to try a saved test, or an unsaved draft, before relying on it.

## Commands

- Saved test: `replay <testId> --agent <ID>`. Add `--trace <id>,<id>` for chosen traces. Without it Mibo uses the agent's newest stored traces, at most 20.
- Draft: write `{ "name": "...", "content": { ... }, "context": { ... } }` to a file, then `replay --draft <file> --agent <ID>`.
- `--content none` returns statuses without trace text.
- `--wait <seconds>` bounds the wait for a running replay. When `stillRunning` is true, continue with `replay-status <replayId>`, where the replay ID is the `replayId` that `replay` returned.
- `replay` prints a first line with `replayId`. A lost answer is retried with `--request-id <that id>`, which never starts a second replay.

## What it checks

Only procedural checks run. Semantic checks are reported skipped with `procedural_replay`. Each classifier call, for a conditional test, uses one AI evaluation. A free test uses none.

## Cost confirmation

1. Run the replay without `--confirm-evaluations`. A free test runs. A test that needs the classifier is refused with `REPLAY_COST_CONFIRMATION_REQUIRED`, and `details` gives `estimatedAiEvaluations` and `remainingAiEvaluations`. Nothing started.
2. Tell the user the estimate, in evaluations, and what remains. Ask whether to run it.
3. On yes, repeat with `--confirm-evaluations <the exact estimate>`. Any other number is refused.
4. Each setup token can spend 50 evaluations a day through replays. `SETUP_AI_BUDGET_EXHAUSTED` carries the numbers.

## Reading the rows

Each row is one trace: `status`, `reason` (a fixed code such as `condition_did_not_match`, `semantic_only`, `unavailable` or `trace_cap`), `resultStatus` and `matchedFilters`. A row whose test did not match is not a failure. Say so. `rowsMore` true means more rows exist than were read.

## Other refusals

- `EMAIL_NOT_VERIFIED`: the approver or the workspace owner has not verified the email.
- `REPLAY_IN_PROGRESS`: wait, then read `replay-status`.
- `REPLAY_LIMIT_REACHED`: 60 replays an hour for the workspace.
- `NO_REPLAY_TRACES`: no stored trace in the history window.
