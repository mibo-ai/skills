# Checks

A test holds `assertions.procedural` and `assertions.semantic`. Procedural checks are code and cost nothing. Semantic checks ask an AI judge and cost AI evaluations. Read the live target list from `authoring-rules` before writing.

## Procedural targets

| Target | Checks | Fields |
| --- | --- | --- |
| `response_contains` | The reply holds literal text. Prefer it to a regex. | `text` (1 to 1,000 characters), `case_sensitive` (default false), `should_match` (default true) |
| `response_regex` | The reply matches an RE2 pattern. | `pattern` (at most 1,000 characters), `should_match` |
| `json_match` | A field of a JSON reply or span has a value. | `field` (dot path), `expected_value` (literal or matcher), `condition` `EQUALS` or `NOT_EQUALS` |
| `json_schema` | The reply, or one field, fits a JSON Schema. | `schema`, optional `field`, optional `target_node` (needs `field`) |
| `tool_call` | A tool was or was not called, and with what arguments. | `condition`, `expected_name`, `expected_count`, `expected_arguments`, `forbidden_arguments`, `expected_index`, `strict`, `exact_name` |
| `node_call` | A workflow step ran. Labeled "Workflow step" in the dashboard. | the same as `tool_call`, plus `expected_tool_calls` for tools inside an agent step |
| `response_time` | The run finished fast enough. | `max_ms` |
| `http_status` | The HTTP status. | `expected_status` |
| `token_limit` | Token use stays under a limit. | `max_total_tokens`, `max_input_tokens`, `max_output_tokens` |
| `media` | Images, files or links in the reply, by count, type and size, without bytes. | `source`, `modality`, `min_count`, `max_count`, `mime_types`, `max_bytes` |

Notes:

- Tool conditions are `MUST_CALL`, `MUST_NOT_CALL` and `CALL_COUNT`. `CALL_COUNT` takes `expected_count`, a whole number from 0. Use `MUST_CALL` for arguments and for call position.
- Tool and step names match as case-insensitive substrings unless `exact_name` is true.
- An argument value is a literal or a matcher object: `{ "matcher": "exact" | "contains" | "regex" | "date" | "one_of" | "any", ... }`. `any` only requires the argument to be present. `date` takes an expression such as `DATE_ADD(TODAY, 7, 'day')`. Expressions may use only the functions in `authoring-rules` and variables in `context`.
- `should_match: false` and `NOT_EQUALS` are skipped, never passed, when the reply or the field is missing.
- `response_time`, `token_limit` and tool checks are skipped, not failed, when the trace did not capture the data. The `mibo-results` skill explains skipped checks.
- Any check may carry `id` and `depends_on`. A check whose dependency failed is skipped.
- A step that carries tools in an n8n workflow needs Return Intermediate Steps. Without it, tool checks are skipped.

## Semantic checks

```json
{ "type": "quality_check", "criteria": "The reply says the order was not found and offers to look up another number", "threshold": 0.8 }
```

- `criteria` is required, at most 2,000 characters. State what a good reply does in the user's terms.
- `type` is `quality_check` or `hallucination_check`. `threshold` is a number from 0 to 1.
- `judge_images: true` sends up to four images of the final reply to the judge. It costs one more evaluation per judged image, and the user must know the images leave Mibo for the judge.
- A semantic check never runs in a replay. It is skipped with `procedural_replay`.

## Choosing

Ask what the user wants to be sure of, then pick the cheapest check that can show it. Tool use, exact fields, status, speed, size and literal phrases are procedural. Tone, helpfulness and "does not invent facts" are semantic. A procedural check that fails is easier to act on than a judged one.
