// Dependency-free fake OpenAI-compatible model. Loopback only, no external calls.
// Turn rule: if the conversation already holds a tool result, reply with the final
// answer. Otherwise reply with the scripted tool call.
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));

export function startFakeModel({ port = 0, scenarioPath = join(here, 'scenario.json'), quiet = false } = {}) {
  const scenario = JSON.parse(readFileSync(scenarioPath, 'utf8'));
  const { toolCall, finalAnswer, usage } = scenario;
  const requests = [];
  const log = (...a) => { if (!quiet) console.log('[fake-model]', ...a); };
  const args = JSON.stringify(toolCall.arguments);
  let seq = 0;

  const send = (res, status, body) => {
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(body));
  };
  const sse = (res, events) => {
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
    for (const [name, data] of events) {
      if (name) res.write(`event: ${name}\n`);
      res.write(`data: ${typeof data === 'string' ? data : JSON.stringify(data)}\n\n`);
    }
    res.end();
  };

  function chat(body, res) {
    const msgs = body.messages ?? [];
    const hasToolResult = msgs.some((m) => m.role === 'tool');
    const id = `chatcmpl-fake-${++seq}`;
    const created = 1700000000;
    const model = body.model ?? 'fake-model';
    const u = {
      prompt_tokens: usage.promptTokens,
      completion_tokens: usage.completionTokens,
      total_tokens: usage.promptTokens + usage.completionTokens,
    };
    const callId = `call_fake_${seq}`;
    const message = hasToolResult
      ? { role: 'assistant', content: finalAnswer }
      : {
          role: 'assistant',
          content: null,
          tool_calls: [{ id: callId, type: 'function', function: { name: toolCall.name, arguments: args } }],
        };
    const finish = hasToolResult ? 'stop' : 'tool_calls';
    if (!body.stream) {
      return send(res, 200, {
        id, object: 'chat.completion', created, model,
        choices: [{ index: 0, message, finish_reason: finish }],
        usage: u,
      });
    }
    const chunk = (delta, finish_reason = null, extra = {}) => ({
      id, object: 'chat.completion.chunk', created, model,
      choices: [{ index: 0, delta, finish_reason }], ...extra,
    });
    const events = [[null, chunk({ role: 'assistant', content: hasToolResult ? '' : null })]];
    if (hasToolResult) {
      for (const word of finalAnswer.split(/(?<= )/)) events.push([null, chunk({ content: word })]);
    } else {
      events.push([null, chunk({ tool_calls: [{ index: 0, id: callId, type: 'function', function: { name: toolCall.name, arguments: '' } }] })]);
      events.push([null, chunk({ tool_calls: [{ index: 0, function: { arguments: args } }] })]);
    }
    events.push([null, chunk({}, finish)]);
    if (body.stream_options?.include_usage) events.push([null, { ...chunk({}, null), choices: [], usage: u }]);
    events.push([null, '[DONE]']);
    sse(res, events);
  }

  function responses(body, res) {
    const input = Array.isArray(body.input) ? body.input : [];
    const hasToolResult = input.some((i) => i.type === 'function_call_output');
    const id = `resp_fake_${++seq}`;
    const model = body.model ?? 'fake-model';
    const u = {
      input_tokens: usage.promptTokens,
      output_tokens: usage.completionTokens,
      total_tokens: usage.promptTokens + usage.completionTokens,
    };
    const output = hasToolResult
      ? [{ id: `msg_fake_${seq}`, type: 'message', role: 'assistant', status: 'completed',
           content: [{ type: 'output_text', text: finalAnswer, annotations: [] }] }]
      : [{ id: `fc_fake_${seq}`, type: 'function_call', status: 'completed',
           call_id: `call_fake_${seq}`, name: toolCall.name, arguments: args }];
    const response = { id, object: 'response', created_at: 1700000000, status: 'completed', model, output, usage: u,
      parallel_tool_calls: false, tool_choice: 'auto', tools: [] };
    if (!body.stream) return send(res, 200, response);
    sse(res, [
      ['response.created', { type: 'response.created', response: { ...response, status: 'in_progress', output: [] } }],
      ...output.map((item, i) => ['response.output_item.done', { type: 'response.output_item.done', output_index: i, item }]),
      ['response.completed', { type: 'response.completed', response }],
    ]);
  }

  const server = createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const path = (req.url ?? '').split('?')[0];
      if (req.method === 'GET' && path === '/__requests') return send(res, 200, requests);
      if (req.method === 'POST' && path === '/__reset') { requests.length = 0; return send(res, 200, {}); }
      let body = {};
      try { body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}; } catch { return send(res, 400, { error: { message: 'invalid json' } }); }
      log(req.method, path, `stream=${Boolean(body.stream)}`);
      if (req.method === 'POST' && path === '/v1/chat/completions') {
        const hasToolResult = (body.messages ?? []).some((m) => m.role === 'tool');
        requests.push({ path, stream: Boolean(body.stream), hasToolResult });
        return chat(body, res);
      }
      if (req.method === 'POST' && path === '/v1/responses') {
        const hasToolResult = (Array.isArray(body.input) ? body.input : []).some((i) => i.type === 'function_call_output');
        requests.push({ path, stream: Boolean(body.stream), hasToolResult });
        return responses(body, res);
      }
      send(res, 404, { error: { message: `not found: ${path}` } });
    });
  });

  return new Promise((resolve) => {
    server.listen(port, '127.0.0.1', () => {
      const actual = server.address().port;
      log(`listening on http://127.0.0.1:${actual}`);
      resolve({ port: actual, requests, close: () => new Promise((r) => server.close(r)) });
    });
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.FAKE_MODEL_PORT ?? 8787);
  await startFakeModel({ port, scenarioPath: process.env.FAKE_MODEL_SCENARIO ?? join(here, 'scenario.json') });
}
