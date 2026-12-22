# vault

**VAULT** (`VAULT_`) — BAD FORM's ledger: one person's work that Jake and every Claude write to. Three columns: a 52px icon spine, the directory (a mono unix `tree`) and the card board (three live lanes and a done chute). It opens with the board open and the directory tucked; clicking the tucked side swaps them. Find, palette and prompt are one line along the bottom. Every action has a mouse path, a key and a command. Local-first; the Wire (Vercel Blob + a remote MCP connector, "vault it") is an optional switch, coming in Phase 3.

The design is [`docs/superpowers/specs/2026-12-10-vault-core-design.md`](docs/superpowers/specs/2026-12-10-vault-core-design.md); the build plans are [`docs/superpowers/plans/2026-12-10-new-home.md`](docs/superpowers/plans/2026-12-10-new-home.md) (slice 1) and [`docs/superpowers/plans/2026-12-10-slice-2.md`](docs/superpowers/plans/2026-12-10-slice-2.md) (slice 2).

**Status:** Phase 2: the new home at `/` (`src/home`). Slice 1 is on `main`; slice 2 (the sheet and the cog, export/import, snapshots, the wire switch, marks, yank/put, paste a tree, the session clock, time, the weekly review, the report paste) is built on `fix/sweep` and waits for Jake's feel check. The old five-lane board stays at `/classic/` until Jake says kill it. Live: <app url>.

## Run it

```
npm install
npm run dev        # http://localhost:5173
```

## Test it

```
npm test                   # model and shell tests (vitest)
npm run lint               # oxlint
npm run build              # tsc -b, then vite build
npm run e2e                # browser tests on :4174 (first time: npx playwright install chromium)
npm --prefix agent test    # vault-agent
```

## Where the law lives

- [`docs/LANGUAGE.md`](docs/LANGUAGE.md) — the design language (canon); short form in [`.cursorrules`](.cursorrules)
- [`PRODUCT.md`](PRODUCT.md) — what VAULT is, the Wire, the trust rules, phases
- [`DESIGN.md`](DESIGN.md) — tokens and measured values
- [`docs/VOICE.md`](docs/VOICE.md) — every string
- [`docs/ACTIONS.md`](docs/ACTIONS.md) — every action × mouse × key × command
- [`AGENTS.md`](AGENTS.md) — rules for agents working here
- [`docs/HANDOFF.md`](docs/HANDOFF.md) — where things are now

## Code

```
src/model/   the graph: pure operations, store, shell grammar, brief, report, bridge client — with tests
src/home/    the new home at /: spine, directory, board, prompt line, task card, the sheet
src/session/ what a tab holds: undo, the bridge, the reports inbox, the session clock, time words
src/shell/   the retiring five-lane board, at /classic/
agent/       vault-agent: file store, HTTP bridge on :7331, MCP stdio server, CLI
e2e/         Playwright browser tests
speck/       the archived SPECK language (unused)
```

## Your data

Saved as JSON in this browser's `localStorage` (`vault:doc`) on every change, with a snapshot at most every 10 minutes (the newest 10 are kept, then one a day for 14 days, then one a week for 8 weeks). **Export to a file is the real backup** — clearing browser data clears `localStorage`. An unreadable save is set aside, never overwritten. Nothing leaves the browser unless you switch on the local bridge (vault-agent) or, from Phase 3, the Wire.
