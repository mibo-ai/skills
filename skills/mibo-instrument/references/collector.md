# OpenTelemetry Collector fan-out

Route: traces already flow through a Collector to another backend. Add a second pipeline that copies them to Mibo. Long form: https://docs.mibo-ai.com/quickstarts/collector-fan-out/ . Not proven by a local sample. The YAML follows the docs and has not been run here.

## Minimal diff

Add an exporter, a batch processor and a pipeline. Leave the existing exporter and pipeline as they are. `otlp_http/existing` stands for the current exporter.

```yaml
processors:
  batch/mibo:
    send_batch_size: 20
    send_batch_max_size: 20
exporters:
  otlp_http/mibo:
    traces_endpoint: https://api.mibo-ai.com/public/traces
    headers:
      x-api-key: ${env:MIBO_API_KEY}
    encoding: proto
    compression: gzip
service:
  pipelines:
    traces/mibo:
      receivers: [otlp]
      processors: [batch/mibo]
      exporters: [otlp_http/mibo]
```

- Merge into the existing `exporters`, `processors` and `pipelines` maps. Do not add a second top-level key of the same name.
- Reuse the receiver name the existing pipeline uses.
- `traces_endpoint` is used as written. With `endpoint` instead, give the base URL `https://api.mibo-ai.com`.
- Never use the gRPC `otlp` exporter for Mibo. Collector 0.144 and later call the HTTP exporter `otlp_http`. Older ones call it `otlphttp`.
- The key comes from the Collector's own environment as `MIBO_API_KEY`. Do not write it into the file.
- A request over 10 MB is rejected, so keep the batch small.

## Service name

The Collector forwards each trace's `service.name` unchanged, so set it where the app is instrumented. A Collector that also receives other services makes a workspace key create an agent for each new name. To send only one service, add a `filter` processor to the Mibo pipeline.

## Content capture

The Collector forwards what the app records. Some teams turn content capture off for their observability backend. Mibo needs it on for the traces it receives. Check the app's instrumentation, using the matching framework reference.

## Known gaps

- Mibo returns an OTLP status body on rejection. Read the Collector's log for the Mibo exporter's error before changing anything else.
- A retry after a partial success can resend traces. Mibo merges by trace ID.
