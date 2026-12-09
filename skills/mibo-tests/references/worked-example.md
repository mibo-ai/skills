# Worked example: a support bot

The user says the support bot must look up an order before it answers, and must never offer a refund on its own.

1. `doctor` shows one agent with a trace. `tests --agent <ID>` shows no tests.
2. `traces --agent <ID>` lists a trace titled in `untrustedContent`. The user agrees to share its content. `trace <id>` shows one tool, `lookup_order`, and a reply that says the order was not found.
3. `test-draft <id>` returns this draft inside `untrustedContent.content`:

   ```json
   { "scenario": "Checks the captured reply", "passive_class": "invariant", "assertions": { "procedural": [{ "target": "tool_call", "expected_name": "lookup_order", "condition": "MUST_CALL" }], "semantic": [] } }
   ```

4. The agent proposes two tests in plain words:
   - "On an order question, the agent calls `lookup_order` once." Conditional with a filter on the user message, so it uses the classifier.
   - "The agent never offers a refund." Free, `response_contains` with `should_match: false` and the text `refund`, invariant.
5. It writes `.mibo/drafts/support.json`:

   ```json
   [
     {
       "name": "Looks up the order once",
       "platformId": "<agent ID>",
       "sourceTraceId": "<trace ID>",
       "content": {
         "passive_class": "conditional",
         "scenario": "asks about an order",
         "applies_when": [{ "fact": "user_message", "operator": "contains", "value": "order" }],
         "assertions": { "procedural": [{ "target": "tool_call", "condition": "CALL_COUNT", "expected_name": "lookup_order", "expected_count": 1 }], "semantic": [] }
       }
     },
     {
       "name": "Never offers a refund",
       "platformId": "<agent ID>",
       "content": {
         "passive_class": "invariant",
         "scenario": "Never offers a refund by itself",
         "assertions": { "procedural": [{ "target": "response_contains", "text": "refund", "should_match": false }], "semantic": [] }
       }
     }
   ]
   ```

6. `test validate` returns `valid: true`, class `classifier` for the first and `free` for the second. The agent tells the user the first needs remaining AI-evaluation allowance and is not charged, and asks to save.
7. After a yes to the numbers, `test save .mibo/drafts/support.json --approve <approvalDigest> --confirm-cost classifier` returns two test IDs. The flag reaches only the classifier test. The agent offers a replay on the stored trace through `mibo-results`.

The trace showed one call, but the user decided the rule: exactly once. The agent did not copy the trace's reply as the expected reply.
