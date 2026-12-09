# LangGraph and LangChain (Python)

Route: the OpenInference LangChain instrumentation, which also covers LangGraph runs. Long form: https://docs.mibo-ai.com/quickstarts/langgraph/ . Proven locally against a sample agent. When the app already uses LangSmith tracing, see [langsmith-otel](langsmith-otel.md). When it already uses OpenLLMetry, see [openllmetry](openllmetry.md).

## Dependencies

```sh
uv add openinference-instrumentation-langchain==0.1.89 opentelemetry-sdk==1.45.2 opentelemetry-exporter-otlp-proto-http==1.45.2
```

## Minimal diff

After the imports, before any LangChain object is created:

```python
from openinference.instrumentation.langchain import LangChainInstrumentor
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
LangChainInstrumentor().instrument(tracer_provider=provider)
```

Flush at the end of a script, in a `finally` block:

```python
provider.force_flush()
provider.shutdown()
```

The instrumentor starts a root span per graph run, so no wrapper is needed.

## Content capture

The instrumentor records messages by default. Search the project and the deployment files for `OPENINFERENCE_HIDE_INPUTS`, `OPENINFERENCE_HIDE_OUTPUTS`, `OPENINFERENCE_HIDE_INPUT_MESSAGES` and `OPENINFERENCE_HIDE_OUTPUT_MESSAGES`. None may be `true`.

## Service name

On the `Resource`, as above.

## Known gaps

- The tool's input is plain text on the tool span. The structured arguments are on the model's output message. A test on the tool name works. A test on arguments reads the model message.
- Instrument before the graph is built. Spans from components created earlier are missing.
- Async graphs need `provider.force_flush()` before the loop closes.
