// Loopback stand-in for Mibo's trace intake, used by the instrumented-sample runs. No dependencies.
// It accepts OTLP/HTTP protobuf and JSON on /v1/traces, /public/v1/traces and /public/traces, and the
// custom JSON body on /public/traces. It decodes just enough to assert the service name, message content
// and tool steps, and answers with the empty success body an OTLP exporter expects.
import { createServer } from 'node:http';
import { gunzipSync, inflateSync, brotliDecompressSync } from 'node:zlib';

// ---------- minimal protobuf reader ----------

function readVarint(buf, pos) {
  let result = 0n;
  let shift = 0n;
  for (;;) {
    const b = buf[pos++];
    result |= BigInt(b & 0x7f) << shift;
    if (!(b & 0x80)) return [result, pos];
    shift += 7n;
  }
}

// Returns [{ field, wire, value }] where value is a Buffer for length-delimited fields and a BigInt or Buffer otherwise.
function fields(buf) {
  const out = [];
  let pos = 0;
  while (pos < buf.length) {
    let tag;
    [tag, pos] = readVarint(buf, pos);
    const field = Number(tag >> 3n);
    const wire = Number(tag & 7n);
    if (wire === 0) {
      let v;
      [v, pos] = readVarint(buf, pos);
      out.push({ field, wire, value: v });
    } else if (wire === 1) {
      out.push({ field, wire, value: buf.subarray(pos, pos + 8) });
      pos += 8;
    } else if (wire === 2) {
      let len;
      [len, pos] = readVarint(buf, pos);
      out.push({ field, wire, value: buf.subarray(pos, pos + Number(len)) });
      pos += Number(len);
    } else if (wire === 5) {
      out.push({ field, wire, value: buf.subarray(pos, pos + 4) });
      pos += 4;
    } else {
      throw new Error(`unsupported protobuf wire type ${wire}`);
    }
  }
  return out;
}

const all = (buf, n) => fields(buf).filter((f) => f.field === n).map((f) => f.value);
const first = (buf, n) => all(buf, n)[0];
const text = (b) => (b ? b.toString('utf8') : '');

function anyValue(buf) {
  for (const { field, value } of fields(buf)) {
    if (field === 1) return text(value);
    if (field === 2) return value !== 0n;
    if (field === 3) return BigInt.asIntN(64, value);
    if (field === 4) return value.readDoubleLE(0);
    if (field === 5) return all(value, 1).map(anyValue);
    if (field === 6) return Object.fromEntries(all(value, 1).map(keyValue));
    if (field === 7) return value.toString('base64');
  }
  return null;
}

function keyValue(buf) {
  const v = first(buf, 2);
  return [text(first(buf, 1)), v ? anyValue(v) : null];
}

function decodeSpan(buf) {
  return {
    traceId: first(buf, 1)?.toString('hex') ?? '',
    spanId: first(buf, 2)?.toString('hex') ?? '',
    parentSpanId: first(buf, 4)?.toString('hex') ?? '',
    name: text(first(buf, 5)),
    attributes: Object.fromEntries(all(buf, 9).map(keyValue)),
    events: all(buf, 11).map((e) => ({ name: text(first(e, 2)), attributes: Object.fromEntries(all(e, 3).map(keyValue)) })),
  };
}

export function decodeProtobuf(buf) {
  const spans = [];
  const services = new Set();
  for (const rs of all(buf, 1)) {
    const resource = first(rs, 1);
    const attrs = Object.fromEntries((resource ? all(resource, 1) : []).map(keyValue));
    const service = typeof attrs['service.name'] === 'string' ? attrs['service.name'] : '';
    for (const ss of all(rs, 2)) {
      for (const sp of all(ss, 2)) spans.push({ ...decodeSpan(sp), service, resource: attrs });
    }
    services.add(service);
  }
  return { spans };
}

// ---------- OTLP JSON ----------

function jsonValue(v) {
  if (!v || typeof v !== 'object') return null;
  if ('stringValue' in v) return v.stringValue;
  if ('boolValue' in v) return v.boolValue;
  if ('intValue' in v) return BigInt(v.intValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('arrayValue' in v) return (v.arrayValue.values ?? []).map(jsonValue);
  if ('kvlistValue' in v) return Object.fromEntries((v.kvlistValue.values ?? []).map(jsonPair));
  if ('bytesValue' in v) return v.bytesValue;
  return null;
}
const jsonPair = (kv) => [kv.key, jsonValue(kv.value)];

export function decodeOtlpJson(body) {
  const spans = [];
  for (const rs of body.resourceSpans ?? []) {
    const attrs = Object.fromEntries((rs.resource?.attributes ?? []).map(jsonPair));
    const service = typeof attrs['service.name'] === 'string' ? attrs['service.name'] : '';
    for (const ss of rs.scopeSpans ?? []) {
      for (const sp of ss.spans ?? []) {
        spans.push({
          traceId: sp.traceId ?? '',
          spanId: sp.spanId ?? '',
          parentSpanId: sp.parentSpanId ?? '',
          name: sp.name ?? '',
          attributes: Object.fromEntries((sp.attributes ?? []).map(jsonPair)),
          events: (sp.events ?? []).map((e) => ({ name: e.name, attributes: Object.fromEntries((e.attributes ?? []).map(jsonPair)) })),
          service,
          resource: attrs,
        });
      }
    }
  }
  return { spans };
}

// The custom body: { spans: [{ span_id, parent_span_id, name, attributes }], serviceName, metadata }.
export function decodeCustom(body) {
  return {
    spans: (body.spans ?? []).map((sp) => ({
      traceId: '',
      spanId: sp.span_id ?? '',
      parentSpanId: sp.parent_span_id ?? '',
      name: sp.name ?? '',
      attributes: sp.attributes ?? {},
      events: sp.events ?? [],
      service: typeof body.serviceName === 'string' ? body.serviceName : '',
      resource: {},
    })),
  };
}

// ---------- what Mibo's ingest sees ----------

// This mirrors the rules Mibo applies, so a trace that passes here would be visible there. Content counts only at the
// keys each dialect is mapped from, with the roles Mibo requires: a user message for input, an assistant message for
// output. Text in an arbitrary attribute does not count. A redacted placeholder is no content.
const REDACTED = '__REDACTED__';
const isText = (v) => typeof v === 'string' && v.trim() !== '' && v !== REDACTED;
const parseJson = (v) => {
  if (typeof v !== 'string') return v;
  try { return JSON.parse(v); } catch { return v; }
};

// Mirrors Mibo's rule for a message list: an array of { role, parts: [...] }. Text lives in parts[].content, with a part
// type of "text" or none. A plain { role, content } message and a part.text field are not read. Media parts count for
// any output message and for user input messages. Returns the text found and whether media was found.
function readMessages(value, direction) {
  const list = parseJson(value);
  const role = direction === 'input' ? 'user' : 'assistant';
  const out = { texts: [], media: false };
  if (!Array.isArray(list)) return out;
  for (const m of list) {
    if (!m || typeof m !== 'object' || !Array.isArray(m.parts)) continue;
    for (const p of m.parts) {
      if (!p || typeof p !== 'object') continue;
      if (p.type === 'blob' || p.type === 'file' || p.type === 'uri') {
        if (direction === 'output' || m.role === role) out.media = true;
      } else if (m.role === role && (p.type === undefined || p.type === null || p.type === 'text') && isText(p.content)) {
        out.texts.push(p.content);
      }
    }
  }
  return out;
}

// A plain string such as input.value or gen_ai.completion. JSON objects and arrays are not text, and a MIME type other
// than text/plain disqualifies the value.
function plainText(value, mime) {
  if (!isText(value)) return undefined;
  if (mime === 'text/plain') return value;
  if (mime !== undefined) return undefined;
  const first = value.trimStart()[0];
  if (first !== '{' && first !== '[') return value;
  try {
    const parsed = JSON.parse(value);
    return parsed !== null && typeof parsed === 'object' ? undefined : value;
  } catch {
    return value;
  }
}

// Indexed OpenInference attributes such as llm.input_messages.0.message.content.
function indexed(attrs, prefix, roleKey, textKey) {
  const out = [];
  for (let i = 0; i < 64; i++) {
    const role = attrs[`${prefix}.${i}.${roleKey}`];
    const text = attrs[`${prefix}.${i}.${textKey}`];
    if (role === undefined && text === undefined) break;
    out.push({ role, text: isText(text) ? text : '' });
  }
  return out;
}

// Message attributes are read from the span, and from the one event that carries them.
const MESSAGE_EVENT = 'gen_ai.client.inference.operation.details';

function spanContent(span) {
  const a = span.attributes;
  const sources = [a, ...span.events.filter((e) => e.name === MESSAGE_EVENT).map((e) => e.attributes ?? {})];
  const input = [];
  const output = [];
  let inputMedia = false;
  let outputMedia = false;
  for (const src of sources) {
    const i = readMessages(src['gen_ai.input.messages'], 'input');
    const o = readMessages(src['gen_ai.output.messages'], 'output');
    input.push(...i.texts);
    output.push(...o.texts);
    inputMedia ||= i.media;
    outputMedia ||= o.media;
  }
  if (isText(a['gen_ai.prompt'])) input.push(a['gen_ai.prompt']);
  if (a['gen_ai.operation.name'] !== 'execute_tool') {
    const completion = plainText(a['gen_ai.completion']);
    if (completion !== undefined) output.push(completion);
  }
  for (const m of indexed(a, 'llm.input_messages', 'message.role', 'message.content')) if (m.role === 'user' && m.text) input.push(m.text);
  for (const m of indexed(a, 'llm.output_messages', 'message.role', 'message.content')) if (m.role === 'assistant' && m.text) output.push(m.text);
  const kind = String(a['openinference.span.kind'] ?? '').toLowerCase();
  if (kind && kind !== 'tool') {
    const inValue = plainText(a['input.value'], a['input.mime_type']);
    const outValue = plainText(a['output.value'], a['output.mime_type']);
    if (inValue !== undefined) input.push(inValue);
    if (outValue !== undefined) output.push(outValue);
  }
  return { input, output, inputMedia, outputMedia };
}

const TOOL_NAME_KEYS = ['gen_ai.tool.name', 'tool.name', 'ai.toolCall.name'];
const TOOL_ID_KEYS = ['gen_ai.tool.call.id', 'tool_call.id', 'ai.toolCall.id'];

// Tool calls Mibo can see: a tool span with its call ID, or a tool_call in a message with its ID.
function spanToolCalls(span) {
  const found = [];
  const a = span.attributes;
  const spanName = TOOL_NAME_KEYS.map((k) => a[k]).find(isText);
  const spanId = TOOL_ID_KEYS.map((k) => a[k]).find(isText);
  if (spanName) found.push({ name: spanName, id: spanId ?? '', via: 'span' });
  const walk = (v) => {
    if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === 'object') {
      const name = v.type === 'tool_call' || v.id ? (v.name ?? v.function?.name) : undefined;
      if (isText(name) && isText(v.id)) found.push({ name, id: v.id, via: 'message' });
      Object.values(v).forEach(walk);
    }
  };
  for (const k of ['gen_ai.output.messages', 'gen_ai.input.messages', 'gen_ai.completion']) walk(parseJson(a[k]));
  for (let i = 0; i < 16; i++) {
    for (let j = 0; j < 16; j++) {
      const base = `llm.output_messages.${i}.message.tool_calls.${j}.tool_call`;
      const name = a[`${base}.function.name`];
      if (name !== undefined) found.push({ name, id: a[`${base}.id`] ?? '', via: 'message' });
    }
  }
  return found;
}

export function analyze(exports) {
  const spans = exports.flatMap((e) => e.spans);
  const contents = spans.map(spanContent);
  return {
    services: [...new Set(spans.map((s) => s.service))],
    spanCount: spans.length,
    inputTexts: contents.flatMap((c) => c.input),
    outputTexts: contents.flatMap((c) => c.output),
    hasInput: contents.some((c) => c.input.length > 0 || c.inputMedia),
    hasOutput: contents.some((c) => c.output.length > 0 || c.outputMedia),
    toolCalls: spans.flatMap(spanToolCalls),
  };
}

// The facts a run must show. A false return names what is missing, so a failure message is useful.
export function summarize(exports, { tool, input, output }) {
  const a = analyze(exports);
  const call = a.toolCalls.find((c) => c.name === tool && c.id);
  return {
    services: a.services,
    spanCount: a.spanCount,
    hasInput: a.inputTexts.some((t) => t.includes(input)),
    hasOutput: a.outputTexts.some((t) => t.includes(output)),
    hasAnyContent: a.hasInput || a.hasOutput,
    toolStep: call ? `${call.via}:${call.id}` : null,
  };
}

// ---------- intake rules ----------

const HEX_ID = (n) => new RegExp(`^[0-9a-f]{${n}}$`);
const validId = (v, n) => HEX_ID(n).test(v) && !/^0+$/.test(v);
const UNCONFIGURED = /^\s*$|^unknown_service(:.*)?$/;

// Returns a problem string, or null when the export would be accepted.
function intakeProblem(decoded, { otlp }) {
  if (decoded.spans.length === 0) return 'the export has no spans';
  for (const sp of decoded.spans) {
    if (otlp) {
      if (!validId(sp.traceId, 32)) return `invalid traceId "${sp.traceId}"`;
      if (!validId(sp.spanId, 16)) return `invalid spanId "${sp.spanId}"`;
      if (sp.parentSpanId !== '' && !validId(sp.parentSpanId, 16)) return `invalid parentSpanId "${sp.parentSpanId}"`;
    }
    if (UNCONFIGURED.test(sp.service)) return "OTLP traces need the 'service.name' resource attribute (OTLP_SERVICE_NAME_REQUIRED)";
    if (Buffer.byteLength(sp.service) > 2560 || sp.service.includes('\0')) return 'service name too long or holds a NUL byte';
  }
  return null;
}

// ---------- server ----------

const TRACE_PATHS = new Set(['/v1/traces', '/public/v1/traces', '/public/traces']);

function inflate(buf, encoding) {
  if (encoding === 'gzip') return gunzipSync(buf);
  if (encoding === 'deflate') return inflateSync(buf);
  if (encoding === 'br') return brotliDecompressSync(buf);
  return buf;
}

// `strict` applies Mibo's intake rules: valid IDs and a configured service name. The stand-in for another backend does not.
export async function startFakeOtlp({ apiKey, strict = Boolean(apiKey) } = {}) {
  const recv = { requests: [], exports: [], close: null };
  const server = createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const url = new URL(req.url, 'http://fake');
      const record = { method: req.method, path: url.pathname, contentType: req.headers['content-type'] ?? '', hasKey: Boolean(req.headers['x-api-key']), requestId: req.headers['x-request-id'] };
      recv.requests.push(record);
      const fail = (status, message) => {
        record.status = status;
        res.writeHead(status, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ code: status === 401 ? 16 : 3, message }));
      };
      if (req.method !== 'POST' || !TRACE_PATHS.has(url.pathname)) return fail(404, 'unknown route');
      if (apiKey && req.headers['x-api-key'] !== apiKey) return fail(401, 'missing or wrong x-api-key');
      try {
        const raw = inflate(Buffer.concat(chunks), req.headers['content-encoding']);
        const type = record.contentType;
        let decoded;
        if (type.includes('application/x-protobuf')) {
          decoded = decodeProtobuf(raw);
          record.encoding = 'protobuf';
        } else if (type.includes('application/json')) {
          const body = JSON.parse(raw.toString('utf8'));
          if (body.resourceSpans) {
            decoded = decodeOtlpJson(body);
            record.encoding = 'otlp-json';
          } else if (url.pathname === '/public/traces' && Array.isArray(body.spans)) {
            decoded = decodeCustom(body);
            record.encoding = 'custom-json';
          } else return fail(400, 'JSON body is neither OTLP nor the custom shape');
        } else return fail(415, `unsupported content type ${type}`);
        const problem = strict ? intakeProblem(decoded, { otlp: record.encoding !== 'custom-json' }) : null;
        if (problem) return fail(400, problem);
        recv.exports.push(decoded);
        record.status = 200;
        res.writeHead(200, { 'content-type': type.includes('json') ? 'application/json' : 'application/x-protobuf' });
        res.end(type.includes('json') ? '{}' : '');
      } catch (e) {
        fail(400, `undecodable body: ${e.message}`);
      }
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  recv.port = server.address().port;
  recv.origin = `http://127.0.0.1:${recv.port}`;
  recv.close = () => new Promise((r) => { server.closeAllConnections?.(); server.close(r); });
  return recv;
}
