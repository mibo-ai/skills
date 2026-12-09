# Test shape

A test file holds one test object, an array of tests, or `{ "testCases": [...] }`, at most 50 tests and 100 KiB. The helper adds `creationKey` itself and keeps it stable for a retry of the same file. Never put `confirmedCostClass` in a file. The helper refuses it, see [cost](cost.md).

```json
{
  "name": "Looks up the order before answering",
  "description": "Written from the support use case",
  "platformId": "<agent ID>",
  "sourceTraceId": "<trace ID>",
  "status": "ACTIVE",
  "content": {
    "passive_class": "conditional",
    "scenario": "asks about an order",
    "assertions": {
      "procedural": [{ "target": "tool_call", "expected_name": "lookup_order", "condition": "MUST_CALL" }],
      "semantic": []
    }
  },
  "context": {}
}
```

| Field | Rule |
| --- | --- |
| `name` | Required. Say what the agent does, not what the test is. |
| `platformId` | Required. One agent. Tests for all agents cannot be created here. |
| `sourceTraceId` | Optional. The trace the test came from. |
| `status` | `ACTIVE` by default. A test with no checks is saved `DISABLED`. |
| `content` | Required. The scenario, the routing and the checks. |
| `context` | Optional fixed values that expressions in checks use. |

Never send `organizationId`. The workspace comes from the setup token.

## Which traces a test applies to

- `passive_class: "invariant"`: the test applies to every trace of the agent. Use it for rules that always hold, such as "never reveals another customer's data". Routing is free.
- `passive_class: "conditional"`: the test applies only to traces that match `scenario`. Mibo's classifier decides, so the cost class is `classifier`, see [cost](cost.md).
- `applies_when`: a list of up to 10 filters that narrow a conditional test to traces with a fact. It is refused on an invariant test. Facts are `tool_call`, `workflow_step` and `model` (operator `exact`), `user_message` (operator `contains` or `regex`), `status` (`exact`, value `completed` or `failed`) and `metadata_key` (operator `exact`, plus a `key`). Each filter is `{ "fact": "tool_call", "operator": "exact", "value": "lookup_order" }`. Filters do not make a test free unless the scenario is left blank, see [cost](cost.md).

## The scenario

- For a conditional test, the scenario is a short condition: lowercase, starts with a verb from `condition.verbs`, between `condition.minWords` and `condition.maxWords` words, at most `condition.maxLength` characters.
- Words in `condition.denied` are refused. They are prompt-injection words, so do not copy a user's message into a scenario.
- For an invariant test the scenario is a plain description of at most `limits.maxScenarioLength` characters.

## Common rejections

- A scenario that breaks the condition rules. Reword it with an allowed verb.
- A target that is not in `assertionTargets`. Read the list from `authoring-rules`.
- A semantic check with no `criteria`.
- A regex with lookarounds or backreferences. Patterns follow RE2.
- An expression that names a variable missing from `context`.
- An identical test on the agent: `duplicateOf` in validate, `DUPLICATE_TEST` on save.
