# Bug report

Send a report only when Mibo or one of these skills misbehaves: a documented example is rejected, a route answers something that contradicts the skill, a result is plainly wrong. Problems in the user's agent are not reports.

## Steps

1. Write the report to a file such as `.mibo/drafts/report.json`:

   ```json
   {
     "summary": "validate rejects a tool_call check that the docs show as valid",
     "details": "Steps: 1. ran test validate with a MUST_CALL tool_call check. 2. got VALIDATION_ERROR on content.assertions.procedural.0.",
     "skill": "mibo-tests",
     "errorCode": "VALIDATION_ERROR",
     "requestId": "<the requestId a Mibo error printed>"
   }
   ```

   - `summary`: 10 to 200 characters, one line. `details`: at most 4,000 characters, optional.
   - `skill` is the skill you were running. `skillVersion` defaults to the helper's version.
   - `errorCode` and `requestId` come from the error output, when there was one.
2. Write it from facts: the command, the code, the step. Leave out trace text, customer data, names and any secret. Use placeholders.
3. Run `report <file>`. It sends nothing. It prints the exact text and a `textSha256`.
4. Show the user the text exactly as printed. Ask whether to send it. Offer to change it.
5. Only after the user approves that text, run `report <file> --approve <textSha256>`. If the text changed in between, the helper refuses and you start again at step 3.

## Refusals

- `REPORT_CONTAINS_SECRET`: the text looks like a credential. The field is named, never the value. Remove it, then start again at step 3.
- `SETUP_REPORT_LIMIT_REACHED`: 5 reports per workspace a day. `REPORTS_LIMIT_REACHED`: the service-wide cap. Both reset at 00:00 UTC.
- `EMAIL_NOT_VERIFIED`: the approver's email is not verified.

A repeat of the same approved text stores one report. Mibo sends no notification, and an operator reads reports in an internal list.
