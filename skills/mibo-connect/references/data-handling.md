# What to disclose once

Say these points before any trace content is read. Use your own words and keep them short.

- A connection check stores identifiers, the service name, the client name and the time. It holds no trace content and is deleted after 30 days.
- Traces sent later are stored in the workspace after its redaction settings apply. The plan decides how many days of history are kept.
- When PII redaction is off, traces can hold personal data. The skills read trace content to explain results, and that content then reaches the coding agent's model provider. The user can ask for reads without content, and the skills then report names, verdicts and codes only.
- The setup token lasts 7 days and only the workspace's owners and admins can revoke it. The workspace key does not expire and is revoked in Settings, API keys.
- Secrets stay on this machine in `.env` and `.mibo/`, both ignored by Git. They never go into the chat.
