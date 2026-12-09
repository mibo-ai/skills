# Editing, disabling and revisions

1. Find the test by name with `tests --agent <ID> --names`. Then run `tests --agent <ID>` for its full content, which you need before an edit. Note its `version` and `editableWithToken`.
2. A test with `editableWithToken: false` applies to all agents. Tell the user to change it in the dashboard.
3. Show the user the change in plain words before sending it.

## Commands

- `test edit <id> <file> --version <n> --agent <ID>`. The file holds only the fields to change: `name`, `description`, `content`, `context`, `platformId`, `status`. The helper refuses `confirmedCostClass` in the file. Use `--confirm-cost`. A changed `content` replaces the whole content, so send the full content, not a patch of it.
- `test disable <id> --version <n>` stops the test from evaluating. Traces already evaluated keep their results.
- `test enable <id> --version <n> --agent <ID>` turns it on again. `--agent` can be `--service` or `--workflow` too.
- When the resulting test is active and paid, `edit` and `enable` send nothing on the first run. They validate the resulting test and print its `cost` and an `approvalDigest`. Show the user those numbers. After a yes, run the same command again with `--confirm-cost <class> --approve <approvalDigest>`. A plain rename of an active paid test works the same way. A changed edit or changed numbers give `APPROVAL_MISMATCH`.
- Free results and `disable` need no approval. A new test has version 0, and `--version 0` is valid.

## Versions

- Every edit needs the version you read. A stale version returns `TEST_CASE_CHANGED`. Read the test again, show the user what changed, and only then repeat the edit.
- The result carries the new version.

## Revisions

- Mibo stores the previous definition before each edit made this way, so an edit can be undone.
- The dashboard restores a previous version. This skill cannot read or restore revisions. Tell the user where the undo is when they ask.
- Mibo keeps the original definition and the last 20 revisions.

## Limits

- 200 edits and 200 created tests per workspace per UTC day through setup tokens. A daily cap answers with a wait until 00:00 UTC.
- A test of an archived agent, or in a read-only workspace, is refused.
- `DUPLICATE_TEST` means the edit makes the test identical to another. Say which one by ID.
