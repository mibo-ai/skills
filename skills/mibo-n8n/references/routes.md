# Routes

Pick the route before any edit. The community node is the supported route.

| Route | Use it when | Notes |
| --- | --- | --- |
| Mibo Testing community node | Self-hosted n8n or n8n Cloud, any workflow with or without an LLM. | One span per executed node, with input and output. |
| HTTP Request node | The node cannot be installed, for example an n8n Cloud plan that blocks it, or a restricted instance. | The user builds the JSON body. Mibo gets only the spans in that body. |
| Native n8n OTLP export | Never for message content. | Counts and metadata only. Mibo keeps no trace without message content, so these traces are hidden and deleted after about an hour. |

## Self-hosted

The user installs the node in Settings, Community Nodes, with the package name `@mibo-ai/n8n-nodes-mibo-testing`, or from the nodes panel. An instance owner or admin does it. Installing through the API is not offered.

## n8n Cloud

The node is a verified community node. An owner or admin finds it in the nodes panel under "More from the community" and installs it there. This route is untested by this skill, so say that and ask the user to report what they see at each step.

The n8n API is not available during the n8n Cloud free trial. API mode and the node's workflow discovery both need it. On a trial, use a Get Workflow node ahead of the Mibo node, or the HTTP Request route.

## HTTP Request fallback

1. Add an HTTP Request node at the end of the workflow, method POST, URL `https://api.mibo-ai.com/public/traces`.
2. Authentication: Generic Credential Type, Header Auth, with the header name `x-api-key`. The user pastes the Mibo key into that credential in the editor. Never put the key in the node's header fields or in chat.
3. Headers: `content-type: application/json` and `x-request-id: {{ $execution.id }}`.
4. Body, JSON with expressions, with `Final Reply` replaced by the display name of the node whose reply Mibo should judge:

```json
{
  "serviceName": "<agent name>",
  "spans": [{
    "span_id": "{{ $execution.id }}-root",
    "name": "<workflow name>",
    "attributes": { "gen_ai.response.text": "{{ $('Final Reply').item.json.output }}" },
    "status": { "code": 1 }
  }]
}
```

5. Settings tab: On Error set to Continue.

This route sends no tool calls and no per-node spans unless the user adds them to the body. Tell the user what they lose.
