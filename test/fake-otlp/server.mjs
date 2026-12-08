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

// ---------- assertions over decoded exports ----------

// Every string a span carries, including nested message parts and events, so content checks do not depend on one dialect.
export function strings(value, out = []) {
  if (typeof value === 'string') {
    out.push(value);
    // Message attributes often arrive as JSON text. Look inside it too.
    if (/^\s*[[{]/.test(value)) {
      try { strings(JSON.parse(value), out); } catch { /* plain text */ }
    }
  } else if (Array.isArray(value)) value.forEach((v) => strings(v, out));
  else if (value && typeof value === 'object') Object.values(value).forEach((v) => strings(v, out));
  return out;
}

const TOOL_NAME_KEYS = ['gen_ai.tool.name', 'tool.name', 'traceloop.entity.name'];

export function summarize(exports, { tool, input, output }) {
  const spans = exports.flatMap((e) => e.spans);
  const texts = spans.flatMap((s) => [...strings(s.attributes), ...s.events.flatMap((e) => strings(e.attributes))]);
  const toolSpan = spans.find((s) => TOOL_NAME_KEYS.some((k) => s.attributes[k] === tool) || s.name.includes(tool));
  const toolInMessages = texts.some((t) => t.includes(tool) && /tool_call|tool_calls|function/.test(t));
  return {
    services: [...new Set(spans.map((s) => s.service))],
    spanCount: spans.length,
    hasInput: texts.some((t) => t.includes(input)),
    hasOutput: texts.some((t) => t.includes(output)),
    toolStep: toolSpan ? `span:${toolSpan.name}` : toolInMessages ? 'message-part' : null,
  };
}

// ---------- server ----------

const TRACE_PATHS = new Set(['/v1/traces', '/public/v1/traces', '/public/traces']);

function inflate(buf, encoding) {
  if (encoding === 'gzip') return gunzipSync(buf);
  if (encoding === 'deflate') return inflateSync(buf);
  if (encoding === 'br') return brotliDecompressSync(buf);
  return buf;
}

export async function startFakeOtlp({ apiKey } = {}) {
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
