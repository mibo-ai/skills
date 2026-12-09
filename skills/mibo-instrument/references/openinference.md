# OpenInference, generic

Route: any app that already emits OpenInference spans, or that uses an OpenInference instrumentor other than LangChain and OpenAI Node. Long form: https://docs.mibo-ai.com/quickstarts/openinference/ . Proven locally against a sample agent that uses the OpenInference OpenAI instrumentor for Python. The LangChain and OpenAI Node instrumentors have their own references, [langgraph](langgraph.md) and [openai-node](openai-node.md).

## What to change

Nothing about the instrumentation. Add the Mibo exporter to the provider that the instrumentor uses, as in [otlp-generic](otlp-generic.md). Keep an existing exporter.

## Dependencies

For the OpenAI Python instrumentor:

```sh
uv add openinference-instrumentation-openai==0.1.78 opentelemetry-sdk==1.45.2 opentelemetry-exporter-otlp-proto-http==1.45.2
```

Version 0.1.78 instruments `openai` 2.8.0 and later, and does nothing on older clients without raising an error. Check the project's `openai` version first. An older client needs an older instrumentor, so confirm with a trace. Other OpenInference instrumentors use the same exporter code.

## Minimal diff

```python
from openinference.instrumentation.openai import OpenAIInstrumentor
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
OpenAIInstrumentor().instrument(tracer_provider=provider)
```

Wrap one request in a root span and call `provider.shutdown()` in a `finally` block, as in [openai-python](openai-python.md).

## What Mibo reads

| Data | Attributes |
| --- | --- |
| User input and final reply | `llm.input_messages.N.*` and `llm.output_messages.N.*` |
| Plain input and output | `input.value` and `output.value` on non-tool spans. The text `__REDACTED__` does not count. |
| Model | `llm.model_name` on an `llm` span. Without one the dashboard shows "Model not reported". |
| Tool name and result | `tool.name` and `output.value` on the tool span |

## Content capture

Search for `OPENINFERENCE_HIDE_INPUTS`, `OPENINFERENCE_HIDE_OUTPUTS`, `OPENINFERENCE_HIDE_INPUT_MESSAGES`, `OPENINFERENCE_HIDE_OUTPUT_MESSAGES` and a `TraceConfig` with hide options. A hidden field is sent as `__REDACTED__`, which Mibo treats as no content. The sample test proves that setting `OPENINFERENCE_HIDE_INPUTS=true` and `OPENINFERENCE_HIDE_OUTPUTS=true` leaves the trace without content.

## Known gaps

- Span-level image attributes do not map to media parts. Message image parts do. See [media](media.md).
- Spans without a common parent become separate traces. Wrap one request in one root span.
