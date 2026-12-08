# Node output

The Mibo Testing node returns one item with `_miboTrace`. Open the node's output pane after a run and read it.

## `_miboTrace` fields

| Field | Meaning |
| --- | --- |
| `sent` | `true` when Mibo accepted the trace. |
| `traceId`, `platformId`, `requestId`, `requestIdSource` | Identity of the trace. `requestIdSource` shows where the ID came from. |
| `trace.spansSent`, `trace.toolCallsSent` | Spans and tool calls in the trace. A tool agent with `toolCallsSent` 0 usually lacks Return Intermediate Steps. |
| `trace.payloadSize`, `trace.nodes` | Size, and each captured node with its status and item count. |
| `redaction` | Which protections were on and how many values were replaced. |
| `recommendations` | Codes: `nodes_not_executed`, `enable_intermediate_steps`, `payload_size`. |
| `error` | Present when `sent` is `false`. |

Recommendations: `enable_intermediate_steps` lists agents that need Return Intermediate Steps. `nodes_not_executed` lists nodes that did not run, which is normal for a branch not taken. `payload_size` means the trace is above 80% of the 10 MB limit, usually from files or base64 images. Strip them upstream.

## Causes of `sent: false`

The node never fails the workflow for a Mibo-side problem. Read `_miboTrace.error`.

| Error says | Cause | Fix |
| --- | --- | --- |
| Mibo rejected the API key, or the key expired | Wrong, revoked or expired Mibo key. A key made before email verification is revoked at verification. | Create a key in Mibo, update the credential. This is not the n8n key. |
| Cannot enumerate workflow nodes | No n8n API key in the credential and no Get Workflow node. | Add the n8n API key and URL to the credential, or put a Get Workflow node before the Mibo node. |
| Agent limit reached | The plan has no free agent slot. Mibo holds the trace as pending. | Archive an agent or upgrade, or set Agent ID on the node to reuse one agent. |
| Trace limit reached | The monthly quota is used. | Wait for the next period or upgrade. |
| Unverified trace limit reached | The workspace email is not verified. | Verify the email. |
| Timeout, network error, 5xx, 429 | Mibo or the network was unavailable. The node retried up to three times. | Run again. Raise Timeout only when the payload is large. |
| A 2xx with no JSON or no trace header | Something between n8n and Mibo answered, such as a proxy. | Check the Mibo API URL in the credential and any proxy. |

## Causes that throw instead

With On Error set to Stop Workflow, these fail the node. With Continue they return `sent: false`.

- A rejected key.
- An unknown agent ID.
- An invalid Mibo API URL, or an Agent ID expression that fails.

## When no trace appears and `sent` is true

- The Mibo node was reached only from a failed branch. A failed execution never reaches it.
- Request ID Override is a constant. Mibo keeps one trace per request ID, so later runs replace the first. Use a value that differs on every run.
- The trace has no user message. A Manual Trigger carries none. Run from the chat or the webhook.

## Redaction markers

Values appear in the trace as `[REDACTED]` for secret-like keys, and as `[email]`, `[phone]` and `[card]` for personal data. Node names and workflow names are not redacted.
