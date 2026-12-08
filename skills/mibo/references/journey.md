# Journey: doctor state to next skill

Read the rows top to bottom. The first row that matches wins.

| doctor shows | Meaning | Next skill |
| --- | --- | --- |
| `pending.state` is `awaiting-confirmation` | A login waits for the user's answer | `mibo-connect`, which asks for it |
| `key.state` is `absent`, `invalid` or `expired` | No working workspace key | `mibo-connect` |
| `token.state` is `absent`, `expired`, `rejected` or `origin-mismatch` | No working setup token | `mibo-connect` |
| `token.state` is `unreadable` | The token file is damaged or unsafe | `mibo-connect`, which replaces it |
| `state` is `connected` and `agents.count` is 0 | Connected, no agent seen yet | `mibo-instrument` for code, `mibo-n8n` for an n8n workflow |
| `state` is `connected` and every agent has `lastTraceAt` null | Connected, no real trace yet | `mibo-instrument` or `mibo-n8n` |
| An agent has `lastTraceAt` and `activeTestCount` is 0 | Traces arrive, nothing tests them | `mibo-tests` |
| An agent has tests and traces | Results exist | `mibo-results` |

## Choosing between code and n8n

- A project with source files that call a model SDK is code. Hand it to `mibo-instrument`.
- A project with an exported n8n workflow, or a user who names n8n, is n8n. Hand it to `mibo-n8n`.
- Anything else, such as Flowise, has no skill. Say so and point to the Mibo docs.

## Skills that are not installed yet

`mibo-instrument`, `mibo-n8n`, `mibo-tests` and `mibo-results` ship in later releases. When the next skill is not installed, name it, say it is not available in this install, and stop there.
