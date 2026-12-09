# Guided mode

Give one numbered step at a time and wait for the user's answer. Each step ends with what the user should see.

1. **Create the Mibo key.** The project already has one from `mibo-connect`. The user needs its value in the n8n credential, so tell them to copy it from Mibo under Settings, API keys. Never print it or ask for it in chat. A key created before email verification stops working after verification.
2. **Create an n8n API key.** In n8n: Settings, n8n API, Create an API Key. Pick a long expiry, because an expired key stops the node from reading the workflow. Only `workflow:read` is needed on Enterprise. API mode needs more scopes, listed in [api mode](api-mode.md). The user keeps this key to themselves.
3. **Install the node.** Open the nodes panel, search "Mibo Testing", pick **Mibo Testing** and not **Mibo Testing Tool**, and click Install. See [routes](routes.md) for self-hosted and Cloud. They should see the node in the panel.
4. **Add the node last.** Add Mibo Testing as the last node, connected to the output of the node whose result the workflow returns. It captures only nodes that ran before it. On a chat trigger, open the node's Options, add **Include Input Data in Output** and turn it on, so the chat still gets the agent's reply. Do the same when a Webhook trigger answers with **Last Node**. That response then carries an extra `_miboTrace` field next to the reply, so tell the user before they change a webhook that other systems read.
5. **Create the credential.** In the node, choose Set up credential, type **Mibo Testing API**:
   - API Key: the Mibo key.
   - Mibo API URL: keep the default.
   - n8n API Key: the key from step 2.
   - n8n API URL: on Cloud `https://<name>.app.n8n.cloud/api/v1`. On self-hosted keep the default when n8n listens on port 5678, otherwise `https://<host>/api/v1`. The URL is read from inside n8n, so a container needs the address the container can reach.

   On Save, n8n tests the key against Mibo. From node 2.2.5 a wrong or expired key fails the test.
6. **Return Intermediate Steps.** For every AI Agent node that has tools, open the agent, Add Option, **Return Intermediate Steps**, on. Without it Mibo gets no tool calls.
7. **Keep the workflow going.** Open the Mibo node's Settings tab and set On Error to Continue.
8. **Save the workflow.** The node reads the saved version.
9. **Run it.** Send one chat message or call the webhook. Then run `wait-trace --workflow <workflow ID> --since <time of run>` as the skill describes. A manual trigger carries no user message, so use the chat or the webhook.

Leave Agent ID empty. A request ID must differ on every run, so do not set a constant Request ID Override.
