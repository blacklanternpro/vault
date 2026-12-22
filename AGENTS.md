# AGENTS.md

For any agent working in this repo. The rules are in [`docs/LAW.md`](docs/LAW.md): read it first, it is one page. Then [`docs/HANDOFF.md`](docs/HANDOFF.md) for where things stand.

## What this is

VAULT: one person's list of work, that Jake (BAD FORM) and every Claude write to. A web app (React 19, Vite, TypeScript, plain CSS) with the board in the browser, a helper on his PC that gives local agents the same board, and a connector for Claude that is built and not live.

## Commands

```
npm install
npm --prefix agent install
npm run dev                 # http://localhost:5173, this machine only; the port must be free
npm test                    # unit tests: model, session, app, connector, docs
npm run lint                # oxlint
npm run build               # tsc -b, then vite build: a type error fails it
npm run typecheck:e2e
npm run e2e                 # Playwright on a built preview (first time: npx playwright install chromium)
npm run perf                # speed on 1,000 rows
npm --prefix agent test     # the PC helper
npm --prefix agent run typecheck
npm run ci                  # all of it, as GitHub runs it on every push
```

## Where things live

| Path | What |
| --- | --- |
| `src/model/` | The board and what may be done to it: pure functions, no browser. `verbs.ts` holds what Claude may change, `merge.ts` puts two copies together, `shell.ts` reads a typed line |
| `src/home/` | The app at `/`. `actions.ts` is every action, whichever way it was asked for |
| `src/session/` | What a tab holds: undo, the bridge to the helper, reports, the clock |
| `agent/` | `vault-agent`, the PC helper: a board file, an MCP server, a command line. Its own [README](agent/README.md) |
| `wire/`, `api/` | The connector: the modules, and the Vercel functions over them |
| `skills/vault/` | The skill that teaches Claude "vault it" |
| `e2e/` | Browser tests, and speed in `e2e/perf/` |
| [`docs/LAW.md`](docs/LAW.md) | The rules |
| [`docs/ACTIONS.md`](docs/ACTIONS.md) | Every action by mouse, key and command. A test reads it |
| [`docs/VOICE.md`](docs/VOICE.md) | Every string the app shows |
| [`DESIGN.md`](DESIGN.md) | The values in the CSS |
| [`PRODUCT.md`](PRODUCT.md) | Who it is for and what a day with it looks like |
| `docs/superpowers/plans/` | The plans being built. Older ones are in `docs/archive/` and bind nobody |

## Sharing the repo

- One agent, one worktree, one branch, one set of files. Need a change in a file someone else has? Ask for it.
- Each worktree tests on its own port: `E2E_PORT=4183 npx playwright test --project=e2e <file> --workers=1`. A preview already on that port may be an old build; stop it first.
- Stop your own servers by pid. A plain `pkill -f` pattern can match your own shell.
- When two tracks changed one stylesheet, take one side whole and make the other's changes again by hand.
- Commit as `BAD-FORM <blacklanternpro@users.noreply.github.com>`: small, one thing each, a subject that says what changed.
- Text in the repo is public. Say what a thing does now, never what was weak before.
