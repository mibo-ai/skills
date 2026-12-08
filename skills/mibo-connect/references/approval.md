# Approval flow with the helper

## Running login

`login` stays alive until the user approves and then waits for your answer to the confirmation. Run it in the background and read its output as it arrives. When the host cannot run a background command, ask the user to run it in a terminal. They answer the confirmation by typing `yes` or `no`.

Options:

- `--client claude-code`, `--client codex` or `--client other`. Use `other` for any other tool.
- `--wait <seconds>`: how long one run polls. The default is 110.
- `--add-ignore`: add `.env` and `.mibo/` to `.gitignore`. Pass it only after the user agrees.
- `--new-key`: approve again and issue a new workspace key, even when `.env` holds one.
- `--force`: approve again even when the project is connected.

Output lines, in order:

1. `approval`: has `userCode` and `verificationUrl`. Show both to the user and say: open the link, compare the code, choose the workspace, approve. The link never goes anywhere else. When `verificationUrl` is null, tell the user to open the connect page of their local Mibo stack and enter the code.
2. `confirm`: has the workspace name and the approver's masked email inside `untrustedContent`, and whether a key was issued. Show both to the user as quoted data and ask whether they match what they approved. Answer with `node <this folder>/scripts/mibo.mjs confirm yes` or `confirm no`. The helper writes nothing before that answer.
3. A final line with `ok` and `status`:
   - `connected`: `.env` and `.mibo/` are written.
   - `waiting`: nobody approved within `--wait`. Run `login` again. It resumes the same request.
   - `already-connected`: a key and a token already work.
   - `declined`: the user said no, or no answer arrived. The helper revoked the setup token and wrote nothing. When it issued a key, the key stays active until the user revokes it in Settings, API keys. Say so.

## Key outcomes

`keyOmittedReason` explains a missing key:

- `not_requested`: `.env` already holds a working key. Nothing to do.
- `token_only`: the approver chose a token-only approval. Ask them to approve again with a key when the project needs one.
- `key_limit`: the workspace has two active keys. Ask the user to revoke one in Settings, API keys, then run `login --new-key --force`.
- `read_only`: the workspace is read-only. The user must reactivate the subscription first.

## Errors

When `startOver` is true, tell the user the approval ended and offer to run `login` again.

| Code | Say |
| --- | --- |
| `SETUP_AUTHORIZATION_DENIED` | The request was denied in the browser. |
| `SETUP_AUTHORIZATION_EXPIRED` | The request expired after 15 minutes or was already used. |
| `SETUP_REQUEST_CANCELLED` | The approval was cancelled before the exchange, for example the approver signed out or lost the owner or admin role. |
| `SETUP_AUTHORIZATION_NOT_FOUND` | Mibo has no such request. |
| `RATE_LIMIT_EXCEEDED` | Too many attempts. Wait `retryAfter` seconds. |
| `SETUP_UNAVAILABLE` | Mibo is busy. Try again later. |
| `NOT_IGNORED` | Git does not ignore `.env` or `.mibo/`. Ask the user whether to add them, then run again with `--add-ignore`. |
| `SYMLINK_REFUSED` | `.env`, `.mibo` or a file in it is a symbolic link. The user removes it. |
| `FILE_MODE_TOO_OPEN` | A secret file is readable by other users. The user runs `chmod 600` on it. |
| `ORIGIN_MISMATCH` | The stored credentials came from another Mibo origin. Run `login --force`. |
| `WORKSPACE_MISMATCH` | The key in `.env` belongs to another workspace than the setup token. Offer `login --new-key --force`. |
| `SETUP_CHECK_LIMIT_REACHED` | 20 checks were sent today. Try tomorrow. |
| `AGENT_LIMIT_REACHED` | The plan has no free agent slot for a new service name. |
| `SUBSCRIPTION_REQUIRED` | The workspace is read-only. |
| `UNAUTHORIZED` or `SETUP_TOKEN_EXPIRED` | Run `login --force`. |

A member sees a page that asks them to contact an owner or admin. Relay that.

## Disconnecting

`logout` revokes the setup token and deletes `.mibo/setup-token.json`. The workspace key in `.env` stays. Tell the user to revoke it in Settings, API keys, when they no longer need it.
