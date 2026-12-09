# OpenAI Node SDK

Route: the OpenInference instrumentation for the `openai` package. Mibo maps its `llm.*` attributes. Proven locally against a sample agent. There is no Mibo quickstart for this route. The general rules are in [otlp-generic](otlp-generic.md) and the attribute mapping in [openinference](openinference.md).

## Dependencies

```sh
npm install --save-exact @arizeai/openinference-instrumentation-openai@4.7.2 @opentelemetry/api@1.10.0 @opentelemetry/sdk-node@0.301.2 @opentelemetry/exporter-trace-otlp-proto@0.301.2 @opentelemetry/sdk-trace@3.1.1
```

`@opentelemetry/sdk-node` 0.301 needs `@opentelemetry/api` 1.10, so install them together. Use the project's package manager.

## Minimal diff

An ES module cannot be patched by import order, so instrument the class by hand. Put this before the first `new OpenAI(...)`:

```js
import { trace } from '@opentelemetry/api';
import { OpenAIInstrumentation } from '@arizeai/openinference-instrumentation-openai';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-proto';
import { NodeSDK } from '@opentelemetry/sdk-node';
import { BatchSpanProcessor } from '@opentelemetry/sdk-trace';

const instrumentation = new OpenAIInstrumentation();
instrumentation.manuallyInstrument(OpenAI);
const miboEndpoint = (() => {
  const fallback = 'https://api.mibo-ai.com/public/traces';
  try {
    const u = new URL(process.env.MIBO_OTLP_TRACES_ENDPOINT ?? fallback);
    const loopback = u.protocol === 'http:' && ['127.0.0.1', '[::1]', 'localhost'].includes(u.hostname) && u.port !== '';
    return u.protocol === 'https:' || loopback ? u.href : fallback;
  } catch {
    return fallback;
  }
})();

const sdk = new NodeSDK({
  serviceName: '<confirmed-service-name>',
  // Without a key there is no Mibo exporter, and the SDK must not fall back to its default one.
  spanProcessors: process.env.MIBO_API_KEY
    ? [new BatchSpanProcessor({
        exporter: new OTLPTraceExporter({
          url: miboEndpoint,
          headers: { 'x-api-key': process.env.MIBO_API_KEY },
          timeoutMillis: 10_000,
        }),
      })]
    : [],
  instrumentations: [instrumentation],
});
sdk.start();
```

Wrap one agent request in a root span and shut down at the end. The span ends and the SDK flushes even when the request throws:

```js
try {
  await trace.getTracer('agent').startActiveSpan('agent_request', async (span) => {
    try {
      // the existing request code, unchanged
    } finally {
      span.end();
    }
  });
} finally {
  await sdk.shutdown();
}
```

Without the wrapper every model call becomes its own trace.

## Content capture

The instrumentation records messages by default. Leave `OPENINFERENCE_HIDE_INPUTS`, `OPENINFERENCE_HIDE_OUTPUTS` and the `traceConfig` hide options unset or false. Search the project for them before you finish.

## Service name

`serviceName` in the SDK options, as above.

## Known gaps

- The tool call appears as a message part on the model span. There is no span for the tool function itself.
- Streaming calls are not proven here. Check one streamed call when the agent streams.
- Not covered by a Mibo quickstart. Confirm the trace in the dashboard before relying on it.
