# LangSmith OpenTelemetry export

Route: the LangSmith Python SDK exports LangChain and LangGraph runs as OpenTelemetry spans. Long form: https://docs.mibo-ai.com/quickstarts/langsmith-otel/ . Not proven by a local sample. Mibo's own checks used `langsmith[otel]` 0.14.17 with LangGraph 1.2. No LangSmith account or key is needed in `otel` mode.

## Dependencies

```sh
uv add "langsmith[otel]==0.14.17" opentelemetry-sdk==1.45.2 opentelemetry-exporter-otlp-proto-http==1.45.2
```

## Minimal diff

Register the tracer provider with the Mibo exporter before any LangChain component is created, as in [langgraph](langgraph.md) but without the instrumentor, and call `trace.set_tracer_provider(provider)`.

Flush LangSmith's client first, then the provider, because LangSmith hands spans to OpenTelemetry from a background queue:

```python
from langsmith.run_trees import get_cached_client

try:
    ...
finally:
    get_cached_client().flush()
    provider.force_flush()
    provider.shutdown()
```

## Settings

```sh
LANGSMITH_TRACING=true
LANGSMITH_TRACING_MODE=otel
```

`otel` sends spans only to the OpenTelemetry exporter. `hybrid` also sends to LangSmith, which keeps an existing LangSmith setup working. Do not switch a project from `hybrid` to `otel` without asking.
LangSmith's own `OTEL_EXPORTER_OTLP_ENDPOINT` expects a base URL. Pass the Mibo endpoint and header in code instead, so another export in the same process keeps its settings.

## Content capture

Remove `LANGSMITH_HIDE_INPUTS` and `LANGSMITH_HIDE_OUTPUTS` when they are true. Mibo reads `gen_ai.prompt` and `gen_ai.completion`, including LangChain message JSON.

## Service name

On the `Resource`, as in [langgraph](langgraph.md).

## Known gaps

- Reasoning and cache-read tokens come from `langsmith.metadata.usage_metadata`, so they appear only when LangSmith records them.
- Mibo recognises these spans by their `langsmith.*` attributes and scope. Check the raw trace when a field is empty.
