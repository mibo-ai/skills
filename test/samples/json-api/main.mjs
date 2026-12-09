// Plain fetch tool loop against the OpenAI-compatible endpoint, no SDK.
const base = process.env.OPENAI_BASE_URL;

const tools = [{
  type: 'function',
  function: {
    name: 'get_order_status',
    description: 'Look up the status of an order.',
    parameters: { type: 'object', properties: { order_id: { type: 'string' } }, required: ['order_id'] },
  },
}];

const getOrderStatus = ({ order_id }) => JSON.stringify({ order_id, status: 'shipped' });

async function complete(messages) {
  const res = await fetch(`${base}/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
    body: JSON.stringify({ model: 'fake-model', messages, tools }),
  });
  if (!res.ok) throw new Error(`model call failed: ${res.status}`);
  return (await res.json()).choices[0].message;
}

const messages = [{ role: 'user', content: 'Where is order A-1001?' }];
for (;;) {
  const message = await complete(messages);
  if (!message.tool_calls?.length) {
    console.log(message.content);
    break;
  }
  messages.push(message);
  for (const call of message.tool_calls) {
    messages.push({ role: 'tool', tool_call_id: call.id, content: getOrderStatus(JSON.parse(call.function.arguments)) });
  }
}
