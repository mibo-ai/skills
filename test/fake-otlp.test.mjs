// L0 tests for the loopback intake used by the instrumented-sample runs: its decoders must agree with the OTLP encodings.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { decodeProtobuf, startFakeOtlp, summarize } from './fake-otlp/server.mjs';

// A tiny protobuf writer, enough to build one export by hand.
const varint = (n) => {
  const out = [];
  let v = BigInt(n);
  do {
    let b = Number(v & 0x7fn);
    v >>= 7n;
    if (v) b |= 0x80;
    out.push(b);
  } while (v);
  return Buffer.from(out);
};
const ld = (field, buf) => Buffer.concat([varint((field << 3) | 2), varint(buf.length), buf]);
const str = (field, s) => ld(field, Buffer.from(s));
const stringAttr = (key, value) => ld(9, Buffer.concat([str(1, key), ld(2, str(1, value))]));
const intAttr = (key, n) => ld(9, Buffer.concat([str(1, key), ld(2, Buffer.concat([varint((3 << 3) | 0), varint(n)]))]));

function exportOf(service, spanAttrs) {
  const resource = ld(1, ld(1, Buffer.concat([str(1, 'service.name'), ld(2, str(1, service))])));
  const span = Buffer.concat([ld(1, Buffer.alloc(16, 1)), ld(2, Buffer.alloc(8, 2)), str(5, 'chat'), ...spanAttrs]);
  return ld(1, Buffer.concat([resource, ld(2, ld(2, span))]));
}

const INPUT = { tool: 'get_order_status', input: 'Where is order A-1001?', output: 'Order A-1001 has shipped.' };

test('the protobuf decoder reads service name, ids, names and attribute types', () => {
  const body = exportOf('svc', [stringAttr('gen_ai.input.messages', 'Where is order A-1001?'), intAttr('n', 7)]);
  const { spans } = decodeProtobuf(body);
  assert.equal(spans.length, 1);
  assert.equal(spans[0].service, 'svc');
  assert.equal(spans[0].name, 'chat');
  assert.equal(spans[0].traceId, '01'.repeat(16));
  assert.equal(spans[0].spanId, '02'.repeat(8));
  assert.equal(spans[0].attributes['gen_ai.input.messages'], 'Where is order A-1001?');
  assert.equal(spans[0].attributes.n, 7n);
});

async function post(o, path, body, headers) {
  const res = await fetch(`${o.origin}${path}`, { method: 'POST', headers, body });
  return res.status;
}

test('the intake accepts protobuf, OTLP JSON, gzip and the custom body, and rejects a wrong key', async (t) => {
  const o = await startFakeOtlp({ apiKey: 'k' });
  t.after(() => o.close());
  const h = (type, extra = {}) => ({ 'content-type': type, 'x-api-key': 'k', ...extra });

  assert.equal(await post(o, '/v1/traces', exportOf('a', [stringAttr('x', 'y')]), h('application/x-protobuf')), 200);
  assert.equal(await post(o, '/public/traces', gzipSync(exportOf('b', [])), h('application/x-protobuf', { 'content-encoding': 'gzip' })), 200);
  const otlpJson = { resourceSpans: [{ resource: { attributes: [{ key: 'service.name', value: { stringValue: 'c' } }] }, scopeSpans: [{ spans: [{ traceId: '11'.repeat(16), spanId: '22'.repeat(8), name: 's', attributes: [{ key: 'n', value: { intValue: '3' } }] }] }] }] };
  assert.equal(await post(o, '/public/v1/traces', JSON.stringify(otlpJson), h('application/json')), 200);
  assert.equal(await post(o, '/public/traces', JSON.stringify({ serviceName: 'd', spans: [{ span_id: 'r', name: 'root', attributes: { 'gen_ai.tool.name': 'get_order_status' } }] }), h('application/json')), 200);
  assert.deepEqual(o.exports.map((e) => e.spans[0].service), ['a', 'b', 'c', 'd']);
  assert.deepEqual(o.requests.map((r) => r.encoding), ['protobuf', 'protobuf', 'otlp-json', 'custom-json']);

  assert.equal(await post(o, '/v1/traces', JSON.stringify({ spans: [] }), h('application/json')), 400);
  assert.equal(await post(o, '/public/traces', exportOf('a', []), { 'content-type': 'application/x-protobuf', 'x-api-key': 'wrong' }), 401);
  assert.equal(await post(o, '/public/traces', 'x', h('text/plain')), 415);
  assert.equal(o.exports.length, 4, 'refused requests store nothing');
});

const base = { traceId: 'a'.repeat(32), spanId: 'b'.repeat(16), parentSpanId: '', events: [], service: 'svc', resource: {} };
const span = (name, attributes, extra = {}) => ({ ...base, name, attributes, ...extra });

test('content counts only at keys Mibo maps, with the right role', () => {
  const user = JSON.stringify([{ role: 'user', parts: [{ type: 'text', content: INPUT.input }] }]);
  const assistant = JSON.stringify([{ role: 'assistant', parts: [{ type: 'text', content: INPUT.output }] }]);
  const ok = summarize([{ spans: [span('chat', { 'gen_ai.input.messages': user, 'gen_ai.output.messages': assistant })] }], INPUT);
  assert.deepEqual([ok.hasInput, ok.hasOutput], [true, true]);

  // Same text in an unrelated attribute, or under the wrong role, is not content.
  const stray = summarize([{ spans: [span('chat', { 'my.debug': INPUT.input + INPUT.output, 'gen_ai.input.messages': assistant, 'gen_ai.output.messages': user })] }], INPUT);
  assert.deepEqual([stray.hasInput, stray.hasOutput, stray.hasAnyContent], [false, false, false]);

  // A redacted placeholder and whitespace are no content. Indexed OpenInference messages are.
  const hidden = summarize([{ spans: [span('x', { 'input.value': '__REDACTED__', 'openinference.span.kind': 'LLM', 'gen_ai.prompt': '  ' })] }], INPUT);
  assert.equal(hidden.hasAnyContent, false);
  const oi = summarize([{ spans: [span('x', { 'llm.input_messages.0.message.role': 'user', 'llm.input_messages.0.message.content': INPUT.input })] }], INPUT);
  assert.equal(oi.hasInput, true);
});

test('a tool step needs the tool name and a call ID', () => {
  const noId = summarize([{ spans: [span('execute_tool', { 'gen_ai.tool.name': INPUT.tool })] }], INPUT);
  assert.equal(noId.toolStep, null);
  const spanId = summarize([{ spans: [span('execute_tool', { 'gen_ai.tool.name': INPUT.tool, 'gen_ai.tool.call.id': 'call_1' })] }], INPUT);
  assert.equal(spanId.toolStep, 'span:call_1');
  const part = JSON.stringify([{ role: 'assistant', parts: [{ type: 'tool_call', name: INPUT.tool, id: 'call_2', arguments: {} }] }]);
  assert.equal(summarize([{ spans: [span('chat', { 'gen_ai.output.messages': part })] }], INPUT).toolStep, 'message:call_2');
  const named = summarize([{ spans: [span(INPUT.tool, {})] }], INPUT);
  assert.equal(named.toolStep, null, 'a span name alone is not a tool call');
});

test('the strict intake refuses bad IDs and unconfigured service names, the plain one does not', async (t) => {
  const strict = await startFakeOtlp({ apiKey: 'k' });
  const plain = await startFakeOtlp();
  t.after(async () => { await strict.close(); await plain.close(); });
  const mk = (service, ids = {}) => {
    const resource = ld(1, ld(1, Buffer.concat([str(1, 'service.name'), ld(2, str(1, service))])));
    const span = Buffer.concat([ld(1, ids.trace ?? Buffer.alloc(16, 1)), ld(2, ids.span ?? Buffer.alloc(8, 2)), ...(ids.parent ? [ld(4, ids.parent)] : []), str(5, 'chat')]);
    return ld(1, Buffer.concat([resource, ld(2, ld(2, span))]));
  };
  const h = { 'content-type': 'application/x-protobuf', 'x-api-key': 'k' };
  assert.equal(await post(strict, '/public/traces', mk('svc'), h), 200);
  assert.equal(await post(strict, '/public/traces', mk('svc', { trace: Buffer.alloc(16, 0) }), h), 400);
  assert.equal(await post(strict, '/public/traces', mk('svc', { span: Buffer.alloc(8, 0) }), h), 400);
  assert.equal(await post(strict, '/public/traces', mk('svc', { trace: Buffer.alloc(8, 1) }), h), 400);
  assert.equal(await post(strict, '/public/traces', mk('svc', { parent: Buffer.alloc(4, 3) }), h), 400);
  assert.equal(await post(strict, '/public/traces', mk('unknown_service'), h), 400);
  assert.equal(await post(strict, '/public/traces', mk('unknown_service:node'), h), 400);
  assert.equal(await post(strict, '/public/traces', mk(' '), h), 400);
  assert.equal(await post(plain, '/public/traces', mk('unknown_service'), { 'content-type': 'application/x-protobuf' }), 200);
});

test('content follows the exact rule: parts[].content, plain completion text, and the named event only', () => {
  const none = (attributes, extra) => summarize([{ spans: [span('chat', attributes, extra)] }], INPUT).hasAnyContent;
  const text = (role, content) => JSON.stringify([{ role, parts: [{ type: 'text', content }] }]);
  assert.equal(none({ 'gen_ai.input.messages': JSON.stringify([{ role: 'user', content: INPUT.input }]) }), false, 'a plain { role, content } message');
  assert.equal(none({ 'gen_ai.input.messages': JSON.stringify([{ role: 'user', parts: [{ type: 'text', text: INPUT.input }] }]) }), false, 'part.text');
  assert.equal(none({ 'gen_ai.completion': JSON.stringify({ messages: [{ content: INPUT.output }] }) }), false, 'a JSON object completion');
  assert.equal(none({ 'gen_ai.completion': INPUT.output, 'gen_ai.operation.name': 'execute_tool' }), false, 'a completion on execute_tool');
  assert.equal(none({ 'gen_ai.completion': INPUT.output }), true, 'a plain text completion');
  assert.equal(none({}, { events: [{ name: 'some.other.event', attributes: { 'gen_ai.input.messages': text('user', INPUT.input) } }] }), false, 'another event');
  assert.equal(none({}, { events: [{ name: 'gen_ai.client.inference.operation.details', attributes: { 'gen_ai.input.messages': text('user', INPUT.input) } }] }), true, 'the named event');
  const media = JSON.stringify([{ role: 'assistant', parts: [{ type: 'blob', modality: 'image', content: 'AAAA' }] }]);
  assert.equal(none({ 'gen_ai.output.messages': media }), true, 'media-only output');
});
