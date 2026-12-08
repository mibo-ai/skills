# OpenLLMetry and Traceloop

Route: `traceloop-sdk` for Python or `@traceloop/node-server-sdk` for Node, including their LangChain support. Long form: https://docs.mibo-ai.com/quickstarts/openllmetry/ . Not proven by a local sample. The Python example is tested by Mibo. The TypeScript example is not.

## Dependencies

Python: `traceloop-sdk`. Node: `@traceloop/node-server-sdk` plus `@opentelemetry/exporter-trace-otlp-proto` from the same OpenTelemetry release line as the SDK. SDK 0.27 uses the 0.203 line, and a newer exporter fails to load.

## Minimal diff

Pass a Mibo exporter to the SDK in place of its default. The `app_name` becomes the service name.

```python
Traceloop.init(
    app_name="<confirmed-service-name>",
    exporter=OTLPSpanExporter(
        endpoint=os.environ.get("MIBO_OTLP_TRACES_ENDPOINT", "https://api.mibo-ai.com/public/traces"),
        headers={"x-api-key": os.environ["MIBO_API_KEY"]},
    ),
)
```

```ts
traceloop.initialize({
  appName: "<confirmed-service-name>",
  exporter: new OTLPTraceExporter({
    url: process.env.MIBO_OTLP_TRACES_ENDPOINT ?? "https://api.mibo-ai.com/public/traces",
    headers: { "x-api-key": process.env.MIBO_API_KEY ?? "" },
  }),
  instrumentModules: { openAI: OpenAI },
});
```

An app that already exports Traceloop data to another backend sets `TRACELOOP_BASE_URL` for it. Do not change that. Use [collector](collector.md) for fan-out, or keep the existing exporter and add Mibo's as a second span processor.

## Content capture

`TRACELOOP_TRACE_CONTENT=true`. Search for `TRACELOOP_TRACE_CONTENT=false` in the project and its deployment files and change it. Mibo reads `gen_ai.input.messages` and `gen_ai.output.messages`, and the older `gen_ai.prompt.N.*` and `gen_ai.completion.N.*`.

## Service name

`app_name` or `appName`. Group workflows with the `@workflow` and `@tool` decorators, which give each request one root span and one span per tool.

## Known gaps

- Mibo does not show media in the legacy JSON-string message format. See [media](media.md).
- The Node SDK needs the module passed in `instrumentModules` under ESM.
