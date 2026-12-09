# n8n limits

What an n8n trace cannot hold, and what changes what Mibo sees.

- **No token counts or timing.** n8n does not expose them to community nodes. Token-limit and response-time checks have no data on these traces. Do not read a missing value as zero.
- **No retry counts.** Duplicate outputs are not evidence of a retry.
- **Input of each node is not reconstructed.** The trace carries each node's parameters and output.
- **Tool calls need Return Intermediate Steps** on the AI Agent. A tool result comes from the step's observation. n8n marks no tool error in the steps, so a failed tool has no error status.
- **Configured model, not served model.** The model on a language-model span is the one set in the node's parameters, and only when it is a literal value.
- **Redaction.** Secret-like keys become `[REDACTED]`. Emails, phone numbers and card numbers become `[email]`, `[phone]`, `[card]`. Check this before writing tests that match on those values.
- **Excluded node types.** Sticky Note, Get Workflow, Respond to Webhook, No Operation, Wait, Start, Manual Trigger and the Mibo node itself send no span.
- **Renamed nodes.** A span name is the node's display name. A test that matches a node by name stops matching after a rename. Keep names stable.
- **Sub-workflows.** The node captures the workflow it sits in. A sub-workflow needs its own Mibo node, added by the user. The helper never edits one.
- **Manual Trigger.** It carries no user message. Test through the chat trigger or the webhook.
- **Failed runs.** The Mibo node sends a trace only when execution reaches it. A run that fails earlier sends nothing.
- **Production executions and the editor.** The node sends on every execution it reaches, including editor runs. Native n8n OTLP export covers production executions only and carries no message content, so it is not a substitute.
- **Expiring n8n key.** When the n8n API key in the credential expires, the node cannot read the workflow and stops sending traces. Pick a long expiry.
- **Payload.** A trace above 10 MB is rejected, and the node drops tool results before sending when it is over the limit.
