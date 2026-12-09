# Approval flow with the helper

## Running login

`login` starts the approval and returns at once, so you can show the link before the user acts. `login --resume` then waits for the approval for up to `--wait` seconds. Neither writes `.env`. Run `login`, show the link and code, tell the user to approve, then run `login --resume`.

Options:

- `--client claude-code`, `--client codex` or `--client other`. Use `other` for any other tool. Pass it to `login`. `--resume` uses the client `login` stored.
- `--wait <seconds>`: how long `--resume` polls, from 1 to 115. The default is 100. Plain `login` refuses it.
- `--resume`: wait for the approval of a login that returned `waiting`. It does not print the approval line again.
- `--add-ignore`: add `.env` and `.mibo/` to `.gitignore`. Pass it only after the user agrees.
- `--new-key`: approve again and issue a new workspace key, even when `.env` holds one.
- `--force`: approve again even when the project is connected.

Output of `login`, in order:

1. An `approval` line with `userCode` and `verificationUrl`. Show both and say: open the link, compare the code, choose the workspace, approve. The link goes nowhere else. When `verificationUrl` is null, tell the user to open the connect page of their local Mibo stack and enter the code.
2. A final line with `status: waiting`. Tell the user to approve now, then run `login --resume`.

`login --resume` ends with one final line and prints no `approval` line. Read `status`:

   - `pending-confirmation`: the user approved. The credentials wait in `.mibo/pending.json` for 10 minutes and nothing else is written. Show the workspace name and the masked email from `untrustedContent` exactly as labeled data. Ask whether they match what the user approved.
   - `waiting`: nobody approved in time. Run `login --resume` again.
   - `already-connected`: a key and a token already work. `login` itself returns this, with no approval.

## Confirming

Run `confirm yes` or `confirm no` only after the user answers in this conversation.

- `confirm yes` checks that Git still ignores `.env` and `.mibo/`, writes `MIBO_API_KEY` to `.env` and moves the token to `.mibo/setup-token.json`. The result is `connected`.
- `confirm no` revokes the setup token and deletes `pending.json`. When a key was issued, it stays active until the user revokes it in Settings, API keys. Pass that on from `keyNote`.
- `confirm` with no answer, and `doctor`, show a live pending login's workspace and masked email again as labeled data. A live login is written to nothing.
- A pending file older than 10 minutes is stale. Every helper command, `doctor` and `confirm` with no answer included, revokes its token and deletes the file. `doctor` reports `revoked-stale` and `confirm` reports `PENDING_EXPIRED`. When a key was issued, the message names its mask so the user can revoke it. Then run `login` again.
- The sweep is lazy. Nothing runs in the background, so the token of an unconfirmed login stays live until the next helper command or until the user answers. `logout` ends a waiting login too: it revokes its token and deletes `pending.json` and `key-origin.json`.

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
| `NO_DEVICE_STATE` | `--resume` found no login to continue. Run `login` first. |
| `DEVICE_EXISTS` | A login started at another Mibo origin is waiting. Ask the user to delete `.mibo/device.json`, then run `login`. A second `login` at the same origin shows the same link and code again and returns `waiting`. |
| `SETUP_AUTHORIZATION_DENIED` | The request was denied in the browser. |
| `SETUP_AUTHORIZATION_EXPIRED` | The request expired after 15 minutes or was already used. |
| `SETUP_REQUEST_CANCELLED` | The approval was cancelled before the exchange, for example the approver signed out or lost the owner or admin role. |
| `SETUP_AUTHORIZATION_NOT_FOUND` | Mibo has no such request. |
| `RATE_LIMIT_EXCEEDED` | Too many attempts. Wait `retryAfter` seconds. |
| `SETUP_UNAVAILABLE` | Mibo is busy. Try again later. |
| `NOT_IGNORED` | Git does not ignore `.env` or `.mibo/`. Ask the user whether to add them, then run again with `--add-ignore`. |
| `SYMLINK_REFUSED` | `.env`, `.mibo` or a file in it is a symbolic link. The user removes it. |
| `FILE_MODE_TOO_OPEN` or `FILE_INVALID` | A file in `.mibo/` is readable by other users or has unexpected content, so someone may have planted it. Ask the user to delete that file, then run again. Never repair it. |
| `MIBO_TRACKED` | Git tracks a file under `.mibo/`. The user removes it from Git. |
| `KEY_ORIGIN_MISMATCH` | The key in `.env` has no recorded origin or came from another Mibo origin. Run `login --new-key --force`. |
| `PENDING_EXISTS` | A login awaits an answer. Run `confirm` with no answer to see its workspace and masked email as labeled data, show them to the user, then run `confirm yes` or `confirm no` on the user's answer. |
| `PENDING_EXPIRED` | The 10 minutes passed. The token was revoked. Run `login` again. |
| `ORIGIN_MISMATCH` | The stored credentials came from another Mibo origin. Run `login --force`. |
| `WORKSPACE_MISMATCH` | The key in `.env` belongs to another workspace than the setup token. Offer `login --new-key --force`. |
| `SETUP_CHECK_LIMIT_REACHED` | 20 checks were sent today. Try tomorrow. |
| `AGENT_LIMIT_REACHED` | The plan has no free agent slot for a new service name. |
| `SUBSCRIPTION_REQUIRED` | The workspace is read-only. |
| `UNAUTHORIZED` or `SETUP_TOKEN_EXPIRED` | Run `login --force`. |

A member sees a page that asks them to contact an owner or admin. Relay that.

## Disconnecting

`logout` revokes the setup token and deletes `.mibo/setup-token.json`. The workspace key in `.env` stays. Tell the user to revoke it in Settings, API keys, when they no longer need it.
