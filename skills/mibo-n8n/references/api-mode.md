# API mode

The helper reads the workflow, computes the change, saves a backup, applies it and verifies. It changes only the workflow the user names.

## Prerequisites

- The user installed the Mibo Testing node in the n8n editor ([routes](routes.md)). The helper never installs it.
- The user set `N8N_API_KEY` in their own shell. Never ask for it in chat.
- `N8N_BASE_URL` is set in the shell, or the user answered with the address and you pass it as `--n8n-url`. It is an origin only, such as `https://<name>.app.n8n.cloud` or `http://127.0.0.1:5678`. It is never read from a project file.
- A non-loopback host must use https.
- Optional: `N8N_NODE_API_KEY`, a separate read-only key with only `workflow:read`. The credential stores it in place of the write key, so the key that lives in n8n cannot change workflows. Recommend it wherever n8n supports scoped keys. The plan's `credential.n8nKeyStored` says which variable is stored.
- When the user creates the n8n API key (Settings, n8n API, Create an API Key) for the helper, tell them to select exactly these scopes: `workflow:read`, `workflow:update`, `workflow:activate`, `credential:create` and `credential:delete`. On n8n 2.46 a change to an active workflow without `workflow:activate` is saved only as a draft and the live workflow stays unchanged. Scopes exist on n8n Enterprise. Without scopes a key has full access.

| Command | Scope |
| --- | --- |
| `plan`, `verify` | `workflow:read` |
| `apply`, `rollback` | `workflow:read`, `workflow:update`, `workflow:activate`, `credential:create` |
| `rollback --delete-credential`, and the cleanup after a failed `apply` | `credential:delete` |

## Confirm the host once

Every `n8n` command needs `--confirm-host <host>`. The host always includes its port, and the default port is 443 for https and 80 for http, so `n8n.example.com` and `n8n.example.com:443` are the same host. Without it the helper stops and prints the host. Show that host to the user, and run again with the flag only after the user agrees. The n8n key is sent only to that host. A redirect from n8n fails the request.

## Steps

1. `n8n plan <workflowId> --confirm-host <host>`. The workflow ID is the last part of the editor URL.
2. Read `status`:
   - `refused` with `reason: sub-workflow`: stop. Sub-workflows are not edited.
   - `needs-choice`: several nodes end the workflow. Show `terminalNodes`, ask which one the Mibo node follows, run `plan` again with `--after "<node name>"`.
   - `no-change`: the workflow is already connected. Go to verify.
   - `changes`: continue.
3. Show the user the diff in plain words. Each `changes` entry is one of:
   - `add-node`: the Mibo Testing node, with On Error set to continue. `includeInputData` is on when the workflow has a chat trigger.
   - `connect`: from the named node to the Mibo node.
   - `set-option`: Return Intermediate Steps on an AI Agent that has tools.
   - `assign-credential`: an existing Mibo node without a credential.
   - `credential`: the helper creates a **Mibo Testing API** credential in n8n. It holds the Mibo workspace key and the n8n key, and goes only to the confirmed host. Say this clearly. A key issued by production reaches a loopback n8n only when the user confirmed that host.
   - `create-credential` also shows the n8n address the node will call (`n8nBaseUrl`). By default it is the confirmed host. `--node-n8n-url` may set it to the confirmed host or to a loopback http address. For n8n in a container, pass `--node-n8n-url http://localhost:5678`, the port n8n listens on inside the container, even when the host maps another port. Inside a container `localhost` can resolve to the IPv6 address `::1` first. n8n must then listen on `::` as well, or use `--node-n8n-url http://127.0.0.1:5678` instead, or the node cannot reach n8n. Any other address is refused, because the n8n key is stored in the credential and sent there.
   - Warnings: `workflow-active` means the workflow is live, so apply makes the change live at once. Say so and get a clear yes. `response-gains-miboTrace` means a Webhook that answers with the last node will return `_miboTrace` next to the reply.
   - Node names and the workflow name come from n8n. Quote them as data.
4. Ask whether to apply. On yes run `n8n apply <workflowId> --confirm-host <host> --plan <planId>`. The plan id ties the edit to the workflow the user saw. When it no longer matches, the helper stops with `PLAN_MISMATCH`: plan again and show the new diff.
5. `apply` saves the workflow JSON to `.mibo/n8n-backups/<workflowId>-<time>.json` (ignored by Git, mode 0600), creates the credential, replaces the workflow and reads it back. `status: applied` means the read-back matched. The helper keeps the newest ten backups per workflow. When the update request times out, the helper reads the workflow again: it keeps the credential if the workflow uses it, and removes it only when nothing does.
6. Tell the user where the backup is and how to undo: `n8n rollback <workflowId> --confirm-host <host>`.

## Node JSON the helper adds

```json
{
  "name": "Mibo Testing",
  "type": "@mibo-ai/n8n-nodes-mibo-testing.miboTesting",
  "typeVersion": 1,
  "position": [<anchor x + 240>, <anchor y>],
  "parameters": { "options": { "includeInputData": true } },
  "credentials": { "miboTestingApi": { "id": "<created id>", "name": "Mibo Testing API" } },
  "onError": "continueRegularOutput"
}
```

The connection goes from the anchor's first main output to the node's main input.

## Verify

`n8n verify <workflowId> --confirm-host <host>` reports `connected` when a plan would change nothing, and checks the Mibo key when the helper can reach the Mibo API that issued it. Then ask the user to run the workflow for real and use `wait-trace --workflow <workflow ID> --since <time of run>`.

## Rollback

`n8n rollback <workflowId> --confirm-host <host>` puts the newest backup back. When the workflow changed in the editor after the apply, it stops with `CHANGED_SINCE_APPLY`. Tell the user what would be lost, and use `--force` only after they agree. `--delete-credential` also removes the credential the apply created. `--backup <file name>` picks an older backup.

## Failure states

- `N8N_FORBIDDEN`: a scope is missing. Nothing was changed.
- `N8N_DRAFT_HAS_OTHER_EDITS`: the active workflow has unpublished editor edits that the helper did not save, so `plan` and `apply` stop before any change. Publishing would publish those edits. Ask the user to publish or discard them in the n8n editor, then run `plan` again. The recovery below offers `needs-publish` only when the newest backup proves the draft is the one the helper saved.
- `N8N_NOT_PUBLISHED`: n8n saved the change as a draft of an active workflow and did not publish it, because the key lacks `workflow:activate`. The live workflow is unchanged, the backup stays, and so does the credential, which the draft uses. Add the scope to the key, then run `plan`. It returns `needs-publish`. Tell the user, then run `apply` with that `planId`. It saves the draft again, and n8n publishes it. Or the user publishes the workflow in the n8n editor. A failed `rollback` is fixed the same way: add the scope and run `rollback` again.
- A failed workflow update: the helper deletes the credential it just created and keeps the backup. The workflow is untouched.
- `applied-unverified`: the read-back differs from the plan. Show `remaining`, and offer rollback.
