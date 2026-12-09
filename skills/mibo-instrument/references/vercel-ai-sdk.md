# Vercel AI SDK

Route: the AI SDK's own OpenTelemetry integration, `@ai-sdk/otel`, with `gen_ai.*` attributes. Long form: https://docs.mibo-ai.com/quickstarts/vercel-ai-sdk/ . Proven locally against a sample agent on AI SDK 7.

## Dependencies

```sh
npm install --save-exact @ai-sdk/otel@1.0.192 @opentelemetry/sdk-node@0.301.2 @opentelemetry/exporter-trace-otlp-proto@0.301.2 @opentelemetry/sdk-trace@3.1.1
```

`@ai-sdk/otel` has `ai` as a peer, so keep the project's `ai` version in the 7 line. For AI SDK 5 the telemetry option is `experimental_telemetry` and the spans use `ai.*` attributes, which Mibo also maps. Use the exporter `-proto` package. A gRPC exporter fails against Mibo.

## Minimal diff

At the top of the entry module:

```js
import { generateText, registerTelemetry } from 'ai';
import { OpenTelemetry } from '@ai-sdk/otel';
import { NodeSDK } from '@opentelemetry/sdk-node';
import { BatchSpanProcessor } from '@opentelemetry/sdk-trace';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-proto';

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
});
sdk.start();
registerTelemetry(new OpenTelemetry());
```

On every `generateText`, `streamText` or agent call, add the telemetry option:

```js
experimental_telemetry: { isEnabled: true, functionId: 'order-agent' },
```

AI SDK 7 accepts `experimental_telemetry` as a deprecated alias for `telemetry`. At the end of a script, `await sdk.shutdown()` in a `finally` block.

## Content capture

`recordInputs` and `recordOutputs` default to true. Search the project for `recordInputs: false` and `recordOutputs: false` and remove them. With both false the trace has no content and Mibo deletes it. With only inputs false, tests that route on the user input are skipped.

## Service name

`serviceName` in the SDK options.

## Known gaps

- Telemetry is per call. A call without the option produces no spans, so check every call site.
- Tool spans are named `execute_tool <name>`. Mibo reads the tool name and arguments from them.
- Image and file parts map to media parts. See [media](media.md).
