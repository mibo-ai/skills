# JSON API, no OpenTelemetry

Route: the app cannot run an OTel exporter, so it posts Mibo's own trace shape. Long form: https://docs.mibo-ai.com/guides/custom-api/ . Proven locally against a sample agent.

## Request

`POST https://api.mibo-ai.com/public/traces` with headers `content-type: application/json`, `x-api-key` and `x-request-id`.

```json
{
  "serviceName": "<confirmed-service-name>",
  "spans": [
    { "span_id": "root", "parent_span_id": null, "name": "order-agent", "start_time_unix_nano": "1717689600000000000", "end_time_unix_nano": "1717689602450000000",
      "attributes": {
        "gen_ai.input.messages": [{ "role": "user", "parts": [{ "type": "text", "content": "..." }] }],
        "gen_ai.output.messages": [{ "role": "assistant", "parts": [{ "type": "text", "content": "..." }] }]
      }, "status": { "code": 1 } },
    { "span_id": "tool-1", "parent_span_id": "root", "name": "get_order_status", "attributes": { "gen_ai.tool.name": "get_order_status", "gen_ai.tool.call.id": "call-1", "gen_ai.tool.call.arguments": "{\"order_id\":\"A-1001\"}" } }
  ]
}
```

- `spans` sits at the top level. There is no wrapper.
- `x-request-id` is the trace's identity. Posting the same id again replaces the trace. Without it each post creates a new trace. Send a fresh UUID per request. A value over 255 characters is ignored.
- `serviceName` plays the role of `service.name`. At most 2,560 bytes.
- `span.name` is what users see and what `node_call` tests match by substring. Use the step's display name, not an internal id.
- Times are decimal strings of nanoseconds. `status.code` is 1 for success and 2 for an error. Any span with code 2 marks the trace failed.

## Attributes the evaluator reads

| Attribute | Use |
| --- | --- |
| `gen_ai.input.messages` | The user input. The latest user message wins. |
| `gen_ai.output.messages` | The reply. The last assistant message with text. |
| `gen_ai.response.text` | Fallback reply, read from the root span first. |
| `gen_ai.operation.name` and `gen_ai.request.model` | On model-call spans: `chat`, plus the model name. Without them the dashboard shows "Model not reported". |
| `gen_ai.tool.name`, `gen_ai.tool.call.id` and `gen_ai.tool.call.arguments` | A tool call, attached to the parent span. Send the call ID the model returned. |
| `gen_ai.usage.input_tokens` and `gen_ai.usage.output_tokens` | Token checks. |
| `http.response.status_code` | HTTP checks, from the root span or a descendant. |

## Minimal diff

Add one helper that posts the trace after the request ends. It must never throw into the agent: return at once when `MIBO_API_KEY` is unset, catch every error, log the status only, and set a timeout of 10 seconds. Read the key from `MIBO_API_KEY` and the URL from `MIBO_TRACES_URL`, defaulting to the production URL. Accept the URL only when it is `https`, or `http` on a loopback host with an explicit port, and fall back to the production URL otherwise. The sample patch in the repository's test folder shows a complete Node version.

Send one request per trace. Compress large bodies with `Content-Encoding: gzip`.

## Content capture

The two message attributes are the content. A trace without input and output is hidden and deleted. Redact what the app should not share before building the span, because Mibo redacts secrets only on a best-effort basis.

## Known gaps

- Mibo ignores `traceparent` headers. Build the span tree yourself from `parent_span_id`.
- No batching across requests. One post per trace is the supported shape.
