# OpenInference, generic

Route: any app that already emits OpenInference spans, or that uses an OpenInference instrumentor other than LangChain and OpenAI Node. Long form: https://docs.mibo-ai.com/quickstarts/openinference/ . Not proven by a local sample. The LangChain and OpenAI Node instrumentors are, see [langgraph](langgraph.md) and [openai-node](openai-node.md).

## What to change

Nothing about the instrumentation. Add the Mibo exporter to the provider that the instrumentor uses, as in [otlp-generic](otlp-generic.md). Keep an existing exporter.

## What Mibo reads

| Data | Attributes |
| --- | --- |
| User input and final reply | `llm.input_messages.N.*` and `llm.output_messages.N.*` |
| Plain input and output | `input.value` and `output.value` on non-tool spans. The text `__REDACTED__` does not count. |
| Model | `llm.model_name` on an `llm` span. Without one the dashboard shows "Model not reported". |
| Tool name and result | `tool.name` and `output.value` on the tool span |

## Content capture

Search for `OPENINFERENCE_HIDE_INPUTS`, `OPENINFERENCE_HIDE_OUTPUTS`, `OPENINFERENCE_HIDE_INPUT_MESSAGES`, `OPENINFERENCE_HIDE_OUTPUT_MESSAGES` and a `TraceConfig` with hide options. A hidden field is sent as `__REDACTED__`, which Mibo treats as no content.

## Known gaps

- Span-level image attributes do not map to media parts. Message image parts do. See [media](media.md).
- Spans without a common parent become separate traces. Wrap one request in one root span.
