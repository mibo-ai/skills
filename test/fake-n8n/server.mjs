// In-process fake of the n8n public API routes the helper uses: read, replace and list a workflow, create and delete a credential.
// It checks the API key header and the scopes, rejects workflow settings n8n does not know, and bumps versionId on every write.
// Tests drive it through the returned handle. No dependencies, loopback only.
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';

// The fake keeps its own copy of what n8n accepts, so a helper drifting from n8n fails a test.
const NODE_KEYS = new Set(['id', 'name', 'type', 'typeVersion', 'position', 'parameters', 'credentials', 'onError', 'disabled', 'notes', 'notesInFlow', 'webhookId', 'retryOnFail', 'maxTries', 'waitBetweenTries', 'alwaysOutputData', 'executeOnce', 'continueOnFail']);
const TOP_KEYS = new Set(['name', 'nodes', 'connections', 'settings', 'staticData']);
const CREDENTIAL_DATA_KEYS = new Set(['apiKey', 'miboUrl', 'n8nApiKey', 'n8nBaseUrl', 'allowedHttpRequestDomains']);
const KNOWN_SETTINGS = new Set(['timeSavedMode', 'redactionPolicy', 'customTelemetryTags', 'executionOrder', 'saveDataErrorExecution', 'saveDataSuccessExecution', 'saveManualExecutions', 'saveExecutionProgress', 'executionTimeout', 'errorWorkflow', 'timezone', 'callerPolicy', 'callerIds', 'timeSavedPerExecution', 'availableInMCP']);

export async function startFakeN8n(options = {}) {
  const apiKey = options.apiKey ?? `n8n_api_${randomBytes(16).toString('hex')}`;
  const fake = {
    apiKey,
    scopes: new Set(options.scopes ?? ['workflow:read', 'workflow:update', 'workflow:activate', 'credential:create', 'credential:delete']),
    requests: [],
    workflows: new Map(),
    credentials: new Map(),
    redirectTo: options.redirectTo ?? null,
    failPut: false,
    putAppliesThenFails: false, // a PUT that n8n applies before the connection drops
  };
  const version = () => randomBytes(8).toString('hex');
  fake.addWorkflow = (wf) => {
    const stored = { active: false, settings: { executionOrder: 'v1' }, versionId: version(), ...structuredClone(wf) };
    if (stored.active) stored.activeVersion = structuredClone({ nodes: stored.nodes, connections: stored.connections });
    fake.workflows.set(stored.id, stored);
    return stored;
  };
  // A change made in the editor behind the helper's back.
  fake.touch = (id) => {
    fake.workflows.get(id).versionId = version();
  };

  const json = (res, status, body) => {
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(body));
  };
  const server = createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8');
      const body = text ? JSON.parse(text) : undefined;
      const url = new URL(req.url, 'http://x');
      fake.requests.push({ method: req.method, path: url.pathname, headers: req.headers, body });
      if (fake.redirectTo) {
        res.writeHead(302, { location: fake.redirectTo });
        return res.end();
      }
      if (req.headers['x-n8n-api-key'] !== fake.apiKey) return json(res, 401, { message: 'unauthorized' });
      const need = (scope) => {
        if (fake.scopes.has(scope)) return false;
        json(res, 403, { message: 'Forbidden' });
        return true;
      };
      const wf = /^\/api\/v1\/workflows\/([A-Za-z0-9-]+)$/.exec(url.pathname);
      if (wf && req.method === 'GET') {
        if (need('workflow:read')) return;
        const w = fake.workflows.get(wf[1]);
        return w ? json(res, 200, w) : json(res, 404, { message: 'Not found' });
      }
      if (wf && req.method === 'PUT') {
        if (need('workflow:update')) return;
        const w = fake.workflows.get(wf[1]);
        if (!w) return json(res, 404, { message: 'Not found' });
        if (fake.failPut) return json(res, 500, { message: 'boom' });
        const dropAfter = fake.putAppliesThenFails;
        const extra = [
          ...Object.keys(body ?? {}).filter((k) => !TOP_KEYS.has(k)),
          ...Object.keys(body?.settings ?? {}).filter((k) => !KNOWN_SETTINGS.has(k)),
          ...(body?.nodes ?? []).flatMap((n) => Object.keys(n).filter((k) => !NODE_KEYS.has(k))),
        ];
        if (extra.length || !body?.name || !Array.isArray(body.nodes) || !body.connections) return json(res, 400, { message: `request/body must NOT have additional properties: ${extra.join(',')}` });
        Object.assign(w, { name: body.name, nodes: body.nodes, connections: body.connections, versionId: version() });
        w.settings = { ...w.settings, ...body.settings };
        // Like n8n 2.4x, a key without workflow:activate saves only a draft of an active workflow and still answers 200.
        if (w.active && fake.scopes.has('workflow:activate')) w.activeVersion = structuredClone({ nodes: w.nodes, connections: w.connections });
        if (dropAfter) return res.destroy();
        return json(res, 200, w);
      }
      if (url.pathname === '/api/v1/credentials' && req.method === 'POST') {
        if (need('credential:create')) return;
        if (!body?.name || !body.type || typeof body.data !== 'object') return json(res, 400, { message: 'bad credential' });
        const bad = [...Object.keys(body).filter((k) => !['name', 'type', 'data'].includes(k)), ...Object.keys(body.data).filter((k) => !CREDENTIAL_DATA_KEYS.has(k))];
        if (bad.length) return json(res, 400, { message: `request/body must NOT have additional properties: ${bad.join(',')}` });
        // n8n 2.20 requires allowedHttpRequestDomains in credential data. Newer versions accept it.
        if (!['all', 'domains', 'none'].includes(body.data.allowedHttpRequestDomains)) return json(res, 400, { message: 'request.body.data requires property "allowedHttpRequestDomains"' });
        const id = randomBytes(8).toString('hex');
        fake.credentials.set(id, { id, name: body.name, type: body.type, data: body.data });
        return json(res, 200, { id, name: body.name, type: body.type });
      }
      const cred = /^\/api\/v1\/credentials\/([A-Za-z0-9-]+)$/.exec(url.pathname);
      if (cred && req.method === 'DELETE') {
        if (need('credential:delete')) return;
        return fake.credentials.delete(cred[1]) ? json(res, 200, { id: cred[1] }) : json(res, 404, { message: 'Not found' });
      }
      return json(res, 404, { message: 'Not found' });
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  fake.origin = `http://127.0.0.1:${server.address().port}`;
  fake.host = `127.0.0.1:${server.address().port}`;
  fake.close = () => new Promise((resolve) => { server.closeAllConnections?.(); server.close(resolve); });
  return fake;
}

export const chatAgentWorkflow = (overrides = {}) => ({
  id: 'wf1',
  name: 'Support agent',
  nodes: [
    { id: 'a1', name: 'Chat', type: '@n8n/n8n-nodes-langchain.chatTrigger', typeVersion: 1.1, position: [0, 0], parameters: {} },
    { id: 'a2', name: 'AI Agent', type: '@n8n/n8n-nodes-langchain.agent', typeVersion: 2, position: [240, 0], parameters: { options: {} } },
    { id: 'a3', name: 'Model', type: '@n8n/n8n-nodes-langchain.lmChatOpenAi', typeVersion: 1, position: [240, 200], parameters: {} },
    { id: 'a4', name: 'Lookup', type: '@n8n/n8n-nodes-langchain.toolCode', typeVersion: 1, position: [400, 200], parameters: {} },
  ],
  connections: {
    Chat: { main: [[{ node: 'AI Agent', type: 'main', index: 0 }]] },
    Model: { ai_languageModel: [[{ node: 'AI Agent', type: 'ai_languageModel', index: 0 }]] },
    Lookup: { ai_tool: [[{ node: 'AI Agent', type: 'ai_tool', index: 0 }]] },
  },
  ...overrides,
});
