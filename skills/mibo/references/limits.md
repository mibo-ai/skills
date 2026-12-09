# Limits and gates

Read live numbers from `doctor`. This file says where to look and what to tell the user. It holds no plan numbers, because the product owns them.

| doctor field | What it tells the user |
| --- | --- |
| `plan` | The plan name and how many days of history it keeps. |
| `usage.agents` | Agents used against the plan limit. At the limit a connection check with a new service name is refused. |
| `usage.traces` | Traces used this period against the limit. |
| `usage.aiEvaluations` | AI evaluations used and remaining. |
| `readOnly` | True means the workspace is read-only. New traces and tests are refused until the subscription is active again. |
| `ownerEmailVerified` | False means tests start checking traces only after the owner verifies the email. The user can still connect and send traces. |

## Roles

Only a workspace owner or admin can approve a connection. A member asks an owner or admin to run the setup.

## Setup token

The setup token lasts 7 days and cannot be refreshed. When it expires, `mibo-connect` approves again. Any owner or admin can revoke it in Settings.
