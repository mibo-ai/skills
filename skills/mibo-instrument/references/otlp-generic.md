# OTLP export to Mibo: the common rules

Every OpenTelemetry route below follows these rules. Long form: https://docs.mibo-ai.com/guides/otlp-ingestion/

## The four exporter settings

| Variable | Value for Mibo |
| --- | --- |
| `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` | `https://api.mibo-ai.com/public/traces`. Used exactly as written. |
| `OTEL_EXPORTER_OTLP_TRACES_PROTOCOL` | `http/protobuf`, or `http/json`. Never gRPC: Mibo does not accept it. |
| `OTEL_EXPORTER_OTLP_TRACES_HEADERS` | `x-api-key=<key>`. See the key rule below. |
| `OTEL_EXPORTER_OTLP_TRACES_TIMEOUT` | Milliseconds. The default is 10000. Keep a finite value. |

- The generic `OTEL_EXPORTER_OTLP_ENDPOINT` is a base URL. The exporter appends `/v1/traces`, so use `https://api.mibo-ai.com` there. Mibo accepts `/v1/traces`, `/public/v1/traces` and `/public/traces`.
- A local Mibo stack is selected with the project's own `MIBO_OTLP_TRACES_ENDPOINT` variable, which the patches in this skill read. The default in code is the production URL. The value from the environment must be `https`, or `http` on `127.0.0.1`, `[::1]` or `localhost` with an explicit port. The code checks it and falls back to the production URL for anything else, so a changed variable cannot send the key to another host.

## The key rule

The workspace key lives in `.env` as `MIBO_API_KEY`. Do not read that file and do not copy the value into a source file, a compose file or a header variable.
Write code that reads `MIBO_API_KEY` from the environment with a safe default, so the app's own `.env` loading supplies it. When the variable is unset, skip the Mibo exporter and let the agent run untraced. Never index the variable in a way that raises, and never change what the agent does. Add `MIBO_API_KEY=` with no value to `.env.example` when the project has one. When the project does not load `.env`, tell the user where the app gets its environment and ask them to add the variable there.

## Service name

- Mibo routes by the `service.name` resource attribute. A new name creates an agent and uses a plan slot. A misspelled name creates a second agent.
- Use the exact name the user confirmed in `mibo-connect`. Set it in code on the resource, or through `OTEL_SERVICE_NAME` when the project already configures the environment that way.
- `unknown_service` and an empty name count as unset. A workspace with exactly one agent routes unset traces to it. Otherwise Mibo answers 400 `OTLP_SERVICE_NAME_REQUIRED`.
- Optional: `service.version` (ASCII letters, digits, dots, underscores, hyphens) and `deployment.environment` appear on the trace. Add them when the project already knows its version.

## One trace per request

Mibo builds one trace per OTel trace ID. A request that starts several unrelated root spans becomes several traces. Wrap one request in a named root span, as the patches do.

## Flush before exit

A short script exits before the batch exporter sends. Flush and shut down the provider in a `finally` block: `provider.shutdown()` in Python, `await sdk.shutdown()` in Node. A server starts the SDK once and shuts it down on stop.

## Content capture

Mibo needs the user input or the final reply. A trace with neither is accepted, hidden and deleted after about an hour. Each framework reference names its setting. When nothing arrives or content is missing, see [no-trace](no-trace.md).

## Existing exporter

When the app already exports to another backend, keep it working.

- Python: add a second `BatchSpanProcessor` with the Mibo exporter to the provider the app already uses.
- Node: put both span processors in the SDK's `spanProcessors` list.
- Several services or a managed pipeline: use [collector](collector.md).
- Never replace the existing exporter and never set a global exporter variable that redirects it.
