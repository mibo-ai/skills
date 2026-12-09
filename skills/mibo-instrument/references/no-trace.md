# No trace arrives, or message content is missing

Work down this list. Stop at the first step that explains the symptom, fix it, and confirm with `wait-trace` again.

## 0. See what Mibo has

Run `node scripts/mibo.mjs traces --service <name>`, with `MIBO_API_URL` set only for a local stack.

| Result | Meaning | Go to |
| --- | --- | --- |
| `agent` is null | No trace has reached an agent with this name | step 1 |
| `agent` exists, `total` is 0, `withoutContent` is set or `hiddenWithoutContent` is above 0 | Traces arrive without message content and Mibo hides them | step 4 |
| `agent` exists, `total` above 0 | A trace is there. Check the time against the last run | step 5 |
| Another agent holds a near-identical name | The service name is misspelled | step 3 |

## 1. Did the agent export at all

- The process must flush before it exits: `provider.shutdown()` or `await sdk.shutdown()`. A short script that prints a reply and exits can lose its batch.
- Run the agent once more and read its stderr for exporter errors. Do not print the key.
- The model call itself must reach the instrumented client. A call through a second client object, or made before the instrumentation was set up, is not traced.
- The instrumentation must run before the traced library is used. Move the setup to the top of the entry module.

## 2. What the exporter was told

| Status or code | Cause | Fix |
| --- | --- | --- |
| Connection error or 404 | Wrong URL. A path of `/public/traces/v1/traces` comes from a base-URL variable that holds the full URL. | Use the full traces URL for a traces endpoint, or the bare host for a base URL. |
| gRPC transport error | The exporter speaks gRPC | Use the HTTP exporter, protocol `http/protobuf` or `http/json` |
| 401 | Key missing, revoked or not loaded by the app | Check that the app loads `MIBO_API_KEY`. Do not read `.env`. Run the helper's `doctor`. |
| 401 `API_KEY_EXPIRED` | The key expired | Hand off to `mibo-connect` |
| 400 `OTLP_SERVICE_NAME_REQUIRED` | No service name, or an SDK default | Set the service name in code |
| 400 `OTLP_PLATFORM_NOT_FOUND`, 403 `OTLP_PLATFORM_NOT_ALLOWED` | A restricted key does not allow this name | Use a workspace key, or the allowed name |
| 403 `AGENT_LIMIT_REACHED` | The plan has no free agent slot for a new name | Use an existing agent's name or free a slot in the dashboard. See the `mibo` skill's limits reference. |
| 402 `OTLP_PLATFORM_ARCHIVED` | The agent with this name is archived | Restore it in the dashboard |
| 402 `SUBSCRIPTION_REQUIRED` | The workspace is read-only | The owner changes the plan |
| 403 `UNVERIFIED_TRACE_LIMIT_REACHED` | The owner's email is unverified and 1,000 traces are stored | The owner verifies the email |
| 413 | The request is over 10 MB | Lower the batch size |
| 429 `RATE_LIMIT_EXCEEDED` | The key sent more than 1,000 requests a minute, or the address had too many failed authentications | Wait. The exporter retries it. Lower the export rate when it repeats. |
| 429 `TRACE_LIMIT_REACHED` on the JSON API, 403 `TRACE_LIMIT_REACHED` on OTLP | The plan's monthly trace quota is used. OTLP answers 403 because exporters retry every 429. | Do not retry. The owner changes the plan or waits for the next period. Updates to an existing trace still work. |
| 400 `SERVICE_NAME_REQUIRED` | JSON API only. No `serviceName`, and the workspace does not have exactly one active agent | Send `serviceName` |
| 400 `CUSTOM_API_PLATFORM_NOT_FOUND` | JSON API only. A `platformId`, or a restricted key's scope, matched no allowed agent | Remove `platformId`, or use a workspace key and `serviceName` |
| 503 `INGEST_PAUSED` | Maintenance. The exporter retries it | Wait and retry |

## 3. Service name

Mibo routes by name and creates an agent for each new name. A name that differs by a letter creates a second agent, uses a plan slot and leaves the first one empty. Compare the name in code with the one `mibo-connect` confirmed. Tell the user to delete or archive the stray agent in the dashboard. The skill does not.

## 4. Content capture

Mibo keeps no trace without message content. A trace with neither a user input nor a final reply is accepted, hidden from every list, never evaluated, still counted in usage, and deleted after about an hour. A later batch with content makes it visible again before then.

`wait-trace` reports this as `received-without-content`. Apply the setting for the framework:

| Framework | Setting |
| --- | --- |
| OpenAI Python, `openai-v2` | `OTEL_SEMCONV_STABILITY_OPT_IN=gen_ai_latest_experimental` and `OTEL_INSTRUMENTATION_GENAI_CAPTURE_MESSAGE_CONTENT=span_only`, set before the process starts |
| Vercel AI SDK | `recordInputs` and `recordOutputs` not false |
| OpenInference, LangGraph, OpenAI Node | No `OPENINFERENCE_HIDE_*` variable and no hide option in `traceConfig` |
| OpenLLMetry | `TRACELOOP_TRACE_CONTENT=true` |
| LangSmith OTel | `LANGSMITH_TRACING=true`, `LANGSMITH_TRACING_MODE=otel`, no `LANGSMITH_HIDE_*` |
| n8n native OTLP export | Cannot carry content. Use the n8n skill instead. |
| JSON API | Fill `gen_ai.input.messages` and `gen_ai.output.messages` |

Content sent as OTel log records never reaches Mibo, because Mibo accepts traces only. After a change, run the agent once more.
A placeholder such as `__REDACTED__` counts as no content.

## 5. Trace present but not the one expected

- Compare `receivedAt` with the time of the run. Use `wait-trace --since <time of run>` so an older trace does not answer.
- Several unrelated root spans become several traces. Wrap one request in one root span.
- The history window of the plan hides older traces.

## 6. Still nothing

Say what was ruled out, show the exporter's last error text as quoted data, and ask the user to open Traces in the dashboard and look for a notice that names a setting. Do not guess at further changes.
