# OpenAI Python SDK

Route: the OpenTelemetry `openai-v2` instrumentation records each chat call as a GenAI span. Long form: https://docs.mibo-ai.com/quickstarts/openai-v2/ . Proven locally against a sample agent.

## Dependencies

Add to the project's own dependency file with its tool. For uv:

```sh
uv add opentelemetry-instrumentation-openai-v2==2.4b0 opentelemetry-util-genai==0.4b0 httpx==0.28.1 opentelemetry-sdk==1.45.2 opentelemetry-exporter-otlp-proto-http==1.45.2
```

The instrumentation is a pre-release. Version 2.4b0 fails to import with `opentelemetry-util-genai` 1.0 or later, so keep the pin. It also imports `httpx`, which current `openai` releases no longer install.

## Minimal diff

At the top of the entry module, after the imports:

```python
from opentelemetry import trace
from opentelemetry.exporter.otlp.proto.http.trace_exporter import OTLPSpanExporter
from urllib.parse import urlsplit
from opentelemetry.instrumentation.openai_v2 import OpenAIInstrumentor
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

Wrap the request entry point in a root span and flush:

```python
try:
    with trace.get_tracer(__name__).start_as_current_span("agent_request"):
        main()
finally:
    provider.shutdown()
```

When the app already sets a tracer provider, skip `TracerProvider` and the global call. Add the processor to the existing provider.

## Content capture

The instrumentation records no prompts or replies by default. Set both before the process starts:

```sh
OTEL_SEMCONV_STABILITY_OPT_IN=gen_ai_latest_experimental
OTEL_INSTRUMENTATION_GENAI_CAPTURE_MESSAGE_CONTENT=span_only
```

`span_only` writes content to span attributes. Content sent as log records never reaches Mibo.
The sample test proves that without the second variable the trace carries no content.

## Service name

Set on the resource, as above. Use the name `mibo-connect` confirmed.

## Known gaps

- The instrumentation emits no tool spans. Mibo reads the tool call from the model's output message, so there is no tool error and no tool timing. Wrap tool functions in your own spans only when the user asks.
- A tool result shows up only in the next model call. A final call that requests a tool and never gets the result has no result to check.
- No reasoning-token or cache-read counts.
- Other providers' clients, such as Anthropic, need their own instrumentation. See [openinference](openinference.md) or [openllmetry](openllmetry.md).
