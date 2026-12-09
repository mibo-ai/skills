# From a use case to a test

| The user says | Start with |
| --- | --- |
| "It must look something up first" | `tool_call` with `MUST_CALL` and arguments |
| "It must never call a dangerous tool" | `tool_call` with `MUST_NOT_CALL`, invariant |
| "It should call the tool once" | `tool_call` with `CALL_COUNT` |
| "It must return valid JSON" | `json_schema`, then `json_match` for key fields |
| "The answer must mention or avoid a phrase" | `response_contains`, then `response_regex` for patterns |
| "It must answer within N seconds" | `response_time` |
| "It must not cost too much" | `token_limit` |
| "The workflow must reach a step" | `node_call` |
| "It must send an image or a file" | `media` |
| "It should sound helpful" or "should not invent facts" | `semantic`, with the cost shown first |
| "Only for refund questions" | A conditional scenario, optionally with `applies_when`. It uses the classifier |

Write three to five tests first, procedural before semantic. A small set the user understands beats a large set they never read.
