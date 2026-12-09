# n8n fixtures (L4)

Two workflows for a real run of the `mibo-n8n` skill on a local n8n. They are not part of `npm test`. Nothing here talks to a model outside this machine.

- `webhook-agent.workflow.json`: a Webhook trigger, an AI Agent, an OpenAI chat model node and one Code Tool named `get_order_status`. The model node uses an OpenAI-compatible credential that points at the fake model.
- `no-llm.workflow.json`: a Webhook trigger and a Set node. No LLM, no AI Agent.

Neither workflow carries a Mibo node. The skill adds it.

## Run n8n

Pick a free host port that no other local service uses. Avoid the usual database, Redis, web and API ports, and ask the maintainer for the ports reserved on the machine. These steps use 5690. Run n8n on the host network so the node can reach the fake Mibo API and the fake model on loopback.

```sh
docker run -d --name mibo-n8n-l4 --network host \
  -e N8N_PORT=5690 -e N8N_HOST=127.0.0.1 \
  -e N8N_COMMUNITY_PACKAGES_ENABLED=true \
  docker.n8n.io/n8nio/n8n
```

1. Open `http://127.0.0.1:5690` and create the owner account.
2. Settings, Community Nodes, install `@mibo-ai/n8n-nodes-mibo-testing` from npm. Use version 2.2.5 or later.
3. Settings, n8n API, create a key. Export it in the shell that runs the helper as `N8N_API_KEY`. Never paste it into a chat or a file.
4. Create a credential of type OpenAI API named `Fake model`, with any key and the base URL of the fake model, `http://127.0.0.1:8787/v1`. Start the fake model first with `FAKE_MODEL_SCENARIO=test/fake-model/scenario-n8n.json node test/fake-model/server.mjs` from the repository root. That scenario sends the tool argument as `input`. The Code Tool takes a single string input under that name and exposes it to the code as `query`. The default scenario sends `order_id`, which the Code Tool never receives, so `query` stays undefined.
5. Import both workflow files. In `Mibo fixture: webhook agent`, open the model node and select the `Fake model` credential. Note each workflow's ID from its editor URL.

## Run the skill

Point the helper at a local Mibo stack with `MIBO_API_URL`, and at n8n with `N8N_BASE_URL=http://127.0.0.1:5690`. Run the guided mode once and the API mode once per workflow.

- API mode: `n8n plan`, show the diff, `n8n apply --plan <planId>`, `n8n verify`. Pass `--node-n8n-url http://127.0.0.1:5690/api/v1` so the node reads the workflow from inside n8n.
- Send a trace: `curl -s -X POST http://127.0.0.1:5690/webhook/mibo-fixture-agent -H 'content-type: application/json' -d '{"message":"Where is order A-1001?"}'`. For the other fixture use `mibo-fixture-plain`. Webhook paths under `/webhook/` need the workflow to be active, and `/webhook-test/` works while the editor listens.
- Expect `wait-trace` to see a trace with message content. The agent fixture shows one tool call, `get_order_status`, only after Return Intermediate Steps is on.

## Clean up

```sh
docker rm -f mibo-n8n-l4
```
