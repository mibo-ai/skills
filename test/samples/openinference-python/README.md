# openinference-python sample

Uninstrumented agent with one tool, `get_order_status`, and one final reply. It talks to the fake model in `test/fake-model`.

```sh
# terminal 1, from the repository root
node test/fake-model/server.mjs

# terminal 2, from this directory
uv sync --frozen
OPENAI_BASE_URL=http://127.0.0.1:8787/v1 OPENAI_API_KEY=dummy-key uv run --frozen python main.py
```

Expected output: `Order A-1001 has shipped.`
