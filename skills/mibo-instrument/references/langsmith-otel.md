# LangSmith OpenTelemetry export

Route: the LangSmith Python SDK exports LangChain and LangGraph runs as OpenTelemetry spans. Long form: https://docs.mibo-ai.com/quickstarts/langsmith-otel/ . Proven locally against a LangGraph sample, with no LangSmith key and no call to LangSmith's servers, for the arrival of the trace, the service name, the user input and the tool call. The final reply is not proven: LangSmith sends it as LangChain JSON in `gen_ai.completion`, which Mibo's LangSmith mapping converts, and the local stand-in does not run that mapping. Look at the reply in the dashboard. Mibo's own checks used `langsmith[otel]` 0.14.17 with LangGraph 1.2.

## Dependencies

```sh
uv add "langsmith[otel]==0.14.17" opentelemetry-sdk==1.45.2 opentelemetry-exporter-otlp-proto-http==1.45.2
```

## Minimal diff

Register the tracer provider with the Mibo exporter before any LangChain component is created, and call `trace.set_tracer_provider(provider)`. There is no instrumentor to add.

```python
from opentelemetry import trace
from opentelemetry.exporter.otlp.proto.http.trace_exporter import OTLPSpanExporter
from urllib.parse import urlsplit
from opentelemetry.sdk.resources import Resource
from opentelemetry.sdk.trace import TracerProvider
from opentelemetry.sdk.trace.export import BatchSpanProcessor

provider = TracerProvider(resource=Resource.create({"service.name": "<confirmed-service-name>"}))
mibo_endpoint = os.environ.get("MIBO_OTLP_TRACES_ENDPOINT", "https://api.mibo-ai.com/public/traces")
mibo_url = urlsplit(mibo_endpoint)
if not (mibo_url.scheme == "https" or (mibo_url.scheme == "http" and mibo_url.hostname in ("127.0.0.1", "::1", "localhost") and mibo_url.port)):
    mibo_endpoint = "https://api.mibo-ai.com/public/traces"
mibo_key = os.environ.get("MIBO_API_KEY")
if mibo_key:
    provider.add_span_processor(
        BatchSpanProcessor(
            OTLPSpanExporter(
                endpoint=mibo_endpoint,
                headers={"x-api-key": mibo_key},
                timeout=10,
            )
        )
    )
trace.set_tracer_provider(provider)
```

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

Remove `LANGSMITH_HIDE_INPUTS` and `LANGSMITH_HIDE_OUTPUTS` when they are true. This is not proven here: with both set to true, LangSmith still exports `{}` as the prompt and completion, which Mibo's content rule counts as text. Check the dashboard after any change, because a trace may arrive with empty content and still count as captured. Mibo reads `gen_ai.prompt` and `gen_ai.completion`, including LangChain message JSON.

## Service name

On the `Resource`, as in [langgraph](langgraph.md).

## Known gaps

- Reasoning and cache-read tokens come from `langsmith.metadata.usage_metadata`, so they appear only when LangSmith records them.
- Mibo recognises these spans by their `langsmith.*` attributes and scope. Check the raw trace when a field is empty.
