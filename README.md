# Mibo skills

Agent Skills that help a coding agent connect an AI agent to [Mibo](https://mibo-ai.com), write tests for it and read the results. They work with Claude Code and Codex, and any client that reads the Agent Skills format.

## Install

```sh
npx skills add mibo-ai/skills@<release-tag>
```

Pin a release tag, as the placeholder shows. Do not install from a moving branch.

## Skills

| Skill | Use it to |
| --- | --- |
| `mibo` | See where a project stands and which step comes next. Writes nothing. |
| `mibo-connect` | Approve a connection in the browser, store the key and a setup token, and send a connection check. |

More skills ship in later releases.

## The helper

Every skill carries one script, `scripts/mibo.mjs`. It is a single file with no dependencies. It handles every secret, so the coding agent never sees one. Its first lines say what it does with your credentials. It sends them only to `api.mibo-ai.com`, or to a local Mibo stack that you select in your own shell. It writes only `MIBO_API_KEY` to `.env`, and only when Git ignores `.env`.

The SHA-256 of the helper is published with each release. Compare it with `node scripts/mibo.mjs version`.

## Contributing

Run `npm run build` after editing `shared/mibo.mjs`, then `npm run check` and `npm test`. See `AGENTS.md`.

## License

MIT
