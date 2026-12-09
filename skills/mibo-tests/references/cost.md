# Cost

`test validate` returns a `cost` for each test. Read it, show it, and ask before saving.

| Class | Meaning | Charged |
| --- | --- | --- |
| `free` | Procedural checks only, on an invariant test. | Nothing. |
| `classifier` | Routing needs Mibo's classifier. That is every conditional test with a scenario, whether or not it has `applies_when`. The one exception is a conditional test with `applies_when` and a blank scenario. It routes by the filters alone and stays free. | No charge, but it needs remaining AI-evaluation allowance. When the allowance runs out the test stops evaluating. |
| `ai_evaluations` | At least one semantic check, or a judged image. | Per matching trace, `aiEvaluationsPerMatchingTrace` evaluations plus `judgedImagesPerMatchingTrace`. |

## What to tell the user

- The class in plain words and the number per matching trace. Read the remaining allowance from `doctor` under `usage.aiEvaluations`, and the plan from `plan`.
- That the cost repeats for every matching trace the agent sends after the test is active.
- How to stay free: use `invariant` routing and procedural checks. Filters narrow a conditional test and do not remove its classifier cost.

## Confirming

- A test saved or enabled as `ACTIVE` in a paid class is refused with `TEST_COST_CONFIRMATION_REQUIRED` unless the request names that exact class. Pass `--confirm-cost <class>` after the user accepted that class.
- The flag only reaches tests whose validated class equals it, so one flag does not confirm a different class in the same batch. A batch with two different paid classes needs one save per class.
- `test validate` prints an `approvalDigest`. It is a SHA-256 over the exact tests and the cost numbers Mibo computed. Show the user each paid test with `aiEvaluationsPerMatchingTrace` and `judgedImagesPerMatchingTrace`, get a yes for exactly that, and then run `test save <file> --approve <approvalDigest>`. The helper validates again at save time and refuses with `APPROVAL_MISMATCH` when the file or a number differs from what was approved. Nothing is sent in that case.
- `--confirm-cost` still names the class. The digest binds the numbers and the class binds the request, so give both.
- A disabled test needs no confirmation. Enabling it later does.
- When the refusal lists a class you did not show, stop and show it.

## Replay cost

A replay costs only the classifier calls, one evaluation per trace. Semantic checks never run in a replay. The confirmation is a count, and the `mibo-results` skill runs the replay.
