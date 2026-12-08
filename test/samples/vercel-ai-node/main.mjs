import { generateText, tool, stepCountIs } from 'ai';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import { z } from 'zod';

const provider = createOpenAICompatible({
  name: 'fake',
  baseURL: process.env.OPENAI_BASE_URL,
  apiKey: process.env.OPENAI_API_KEY,
});

const { text } = await generateText({
  model: provider('fake-model'),
  prompt: 'Where is order A-1001?',
  stopWhen: stepCountIs(5),
  tools: {
    get_order_status: tool({
      description: 'Look up the status of an order.',
      inputSchema: z.object({ order_id: z.string() }),
      execute: async ({ order_id }) => ({ order_id, status: 'shipped' }),
    }),
  },
});
console.log(text);
