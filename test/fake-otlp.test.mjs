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

test('summarize finds content in nested JSON text and a tool step in a span or a message part', () => {
  const messages = JSON.stringify([{ role: 'user', parts: [{ type: 'text', content: INPUT.input }] }]);
  const reply = JSON.stringify([{ role: 'assistant', parts: [{ type: 'tool_call', name: INPUT.tool }, { type: 'text', content: INPUT.output }] }]);
  const base = { traceId: 't', spanId: 's', parentSpanId: '', events: [], service: 'svc', resource: {} };
  const viaMessage = summarize([{ spans: [{ ...base, name: 'chat', attributes: { a: messages, b: reply } }] }], INPUT);
  assert.deepEqual([viaMessage.hasInput, viaMessage.hasOutput, viaMessage.toolStep], [true, true, 'message-part']);
  const viaSpan = summarize([{ spans: [{ ...base, name: 'execute_tool get_order_status', attributes: {} }] }], INPUT);
  assert.equal(viaSpan.toolStep, 'span:execute_tool get_order_status');
  const empty = summarize([{ spans: [{ ...base, name: 'chat', attributes: { 'gen_ai.operation.name': 'chat' } }] }], INPUT);
  assert.deepEqual([empty.hasInput, empty.hasOutput, empty.toolStep], [false, false, null]);
});
