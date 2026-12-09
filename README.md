# Mibo skills

Agent Skills that help a coding agent connect an AI agent to [Mibo](https://mibo-ai.com), write tests for it and read the results. They work with Claude Code and Codex, and any client that reads the Agent Skills format.

## Install

```sh
npx skills@latest add mibo-ai/skills@v1.0.1
```

Pin a release tag, as the command shows. Do not install from a moving branch.

## Skills

| Skill | Use it to |
| --- | --- |
| `mibo` | See where a project stands and which step comes next. Writes nothing. |
| `mibo-connect` | Approve a connection in the browser, store the key and a setup token, and send a connection check. |
| `mibo-instrument` | Add or repair trace export in an agent's code, then confirm that a trace with message content arrived. |
| `mibo-n8n` | Connect an n8n workflow with the Mibo Testing node, in guided steps or through the n8n API after you approve a diff. |
| `mibo-tests` | Write, validate, save, edit and disable tests from your use cases and real traces. Your coding agent writes them. You approve each test and its cost before it is saved. |
| `mibo-results` | Read results, explain failures, replay a test on stored traces and send a bug report after you approve its exact text. |

## The helper

Every skill carries one script, `scripts/mibo.mjs`. It is a single file with no dependencies. It handles every secret, so the coding agent never sees one. Its first lines say what it does with your credentials. It sends them only to `api.mibo-ai.com`, or to a local Mibo stack that you select in your own shell. It writes only `MIBO_API_KEY` to `.env`, and only when Git ignores `.env`.

The SHA-256 of the helper is published with each release. Compute it yourself and compare: `sha256sum scripts/mibo.mjs` on Linux, `shasum -a 256 scripts/mibo.mjs` on macOS. The helper's own `version` command prints the same hash, but a modified file would print whatever it likes, so do not rely on it.

## Contributing

Run `npm run build` after editing `shared/mibo.mjs`, then `npm run check` and `npm test`. See `AGENTS.md`.

## License

MIT
