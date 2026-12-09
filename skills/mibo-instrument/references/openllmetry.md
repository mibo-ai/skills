# OpenLLMetry and Traceloop

Route: `traceloop-sdk` for Python or `@traceloop/node-server-sdk` for Node, including their LangChain support. Long form: https://docs.mibo-ai.com/quickstarts/openllmetry/ . Python is proven locally against a sample agent. The TypeScript example is not proven, and Mibo's own checks do not cover it either.

## Dependencies

Python:

```sh
uv add traceloop-sdk==0.63.1 opentelemetry-sdk==1.45.2 opentelemetry-exporter-otlp-proto-http==1.45.2
```

`traceloop-sdk` 0.63.1 fails to import with `opentelemetry-sdk` 1.46, so keep the 1.45.2 pin.

`@traceloop/node-server-sdk` plus `@opentelemetry/exporter-trace-otlp-proto` from the same OpenTelemetry release line as the SDK. SDK 0.27 uses the 0.203 line, and a newer exporter fails to load.

## Minimal diff

Pass a Mibo exporter to the SDK in place of its default. The `app_name` becomes the service name.

```python
if os.environ.get("MIBO_API_KEY"):
    Traceloop.init(
        app_name="<confirmed-service-name>",
        exporter=OTLPSpanExporter(
            endpoint=mibo_endpoint,
            headers={"x-api-key": os.environ["MIBO_API_KEY"]},
        ),
    )
```

```ts
const miboEndpoint = (() => {
  const fallback = "https://api.mibo-ai.com/public/traces";
  try {
    const u = new URL(process.env.MIBO_OTLP_TRACES_ENDPOINT ?? fallback);
    const loopback = u.protocol === 'http:' && ['127.0.0.1', '[::1]', 'localhost'].includes(u.hostname) && u.port !== '';
    return u.protocol === 'https:' || loopback ? u.href : fallback;
  } catch {
    return fallback;
  }
})();

if (process.env.MIBO_API_KEY) {
  traceloop.initialize({
    appName: "<confirmed-service-name>",
    exporter: new OTLPTraceExporter({
      url: miboEndpoint,
      headers: { "x-api-key": process.env.MIBO_API_KEY },
    }),
    instrumentModules: { openAI: OpenAI },
  });
}
```

Without the key the app runs untraced. Never let a missing key stop the agent.

An app that already exports Traceloop data to another backend sets `TRACELOOP_BASE_URL` for it. Do not change that. Use [collector](collector.md) for fan-out, or keep the existing exporter and add Mibo's as a second span processor.

## Content capture

`TRACELOOP_TRACE_CONTENT=true`. The sample test proves that `TRACELOOP_TRACE_CONTENT=false` leaves the trace without content. Search for `TRACELOOP_TRACE_CONTENT=false` in the project and its deployment files and change it. Mibo reads `gen_ai.input.messages` and `gen_ai.output.messages`, and the older `gen_ai.prompt.N.*` and `gen_ai.completion.N.*`.

## Telemetry

The SDK sends its own anonymous usage telemetry to a third party unless `TRACELOOP_TELEMETRY=false`. Tell the user and set it to false when they decline. The sample test sets it so that the run makes no outside calls.

## Service name

`app_name` or `appName`. Group the request with the `@workflow` decorator and each tool with `@tool`. That gives each request one root span and one span per tool. Without them every model call is its own trace.

## Known gaps

- Mibo does not show media in the legacy JSON-string message format. See [media](media.md).
- The Node SDK needs the module passed in `instrumentModules` under ESM.
