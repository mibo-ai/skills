# OpenTelemetry Collector fan-out

Route: traces already flow through a Collector to another backend. Add a second pipeline that copies them to Mibo. Long form: https://docs.mibo-ai.com/quickstarts/collector-fan-out/ . Proven locally: a sample agent exports to a Collector 0.165 container that runs this exact YAML, and both backends receive the trace. Only the addresses were replaced with loopback ones.

## Minimal diff

The YAML shows the whole file so the pipelines are clear. Add the `batch/mibo` processor, the `otlp_http/mibo` exporter and the `traces/mibo` pipeline. Leave everything else as it is. `otlp_http/existing` stands for the current exporter, and the receiver stands for the current one.

```yaml
receivers:
  otlp:
    protocols:
      grpc:
        endpoint: 0.0.0.0:4317
      http:
        endpoint: 0.0.0.0:4318
processors:
  batch: {}
  batch/mibo:
    send_batch_size: 20
    send_batch_max_size: 20
exporters:
  otlp_http/existing:
    endpoint: <YOUR_EXISTING_BACKEND_ENDPOINT>
  otlp_http/mibo:
    traces_endpoint: https://api.mibo-ai.com/public/traces
    headers:
      x-api-key: ${env:MIBO_API_KEY}
    encoding: proto
    compression: gzip
service:
  pipelines:
    traces:
      receivers: [otlp]
      processors: [batch]
      exporters: [otlp_http/existing]
    traces/mibo:
      receivers: [otlp]
      processors: [batch/mibo]
      exporters: [otlp_http/mibo]
```

- Merge into the existing `exporters`, `processors` and `pipelines` maps. Do not add a second top-level key of the same name.
- Reuse the receiver name the existing pipeline uses.
- `traces_endpoint` is used as written. With `endpoint` instead, give the base URL `https://api.mibo-ai.com`.
- Never use the gRPC `otlp` exporter for Mibo. Collector 0.144 and later call the HTTP exporter `otlp_http`. Older ones call it `otlphttp`.
- The key comes from the Collector's own environment as `MIBO_API_KEY`. Do not write it into the file. The agent's own export to the Collector carries no Mibo key.
- A request over 10 MB is rejected, so keep the batch small.
- Restart the Collector after the edit.

## Service name

The Collector forwards each trace's `service.name` unchanged, so set it where the app is instrumented. A Collector that also receives other services makes a workspace key create an agent for each new name. To send only one service, add a `filter` processor to the Mibo pipeline.

## Content capture

The Collector forwards what the app records. Some teams turn content capture off for their observability backend. Mibo needs it on for the traces it receives. Check the app's instrumentation, using the matching framework reference.

## Known gaps

- Mibo returns an OTLP status body on rejection. Read the Collector's log for the Mibo exporter's error before changing anything else.
- A retry after a partial success can resend traces. Mibo merges by trace ID.
