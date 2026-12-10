# VAULT — handoff for the Phase 2 build

Written 18 Nov 2026 at the end of the planning session; the current-phase section below was refreshed on 10 Dec. Read this, then the plan.

## Right now (10 Dec): Phase 2, slice 1, the new home

The design Jake approved is [`docs/superpowers/specs/2026-12-10-vault-core-design.md`](superpowers/specs/2026-12-10-vault-core-design.md); the build plan is [`docs/superpowers/plans/2026-12-10-new-home.md`](superpowers/plans/2026-12-10-new-home.md). Where they disagree with the decisions further down, they win: the home opens on the board with the directory tucked (not "tree first"), there is no toggle, five signal colours (not one accent), and the task card slides over the board.

**Branches.** `phase2/base` (tasks 1–7: model, state, actions, the frame) · `phase2/dir` (the directory) · `phase2/board` (the board) · `phase2/law` (docs, a11y and speed specs) · later `phase2/prompt` (prompt line, menu, picker) · `phase2/card` (the task card) · `phase2/home` (the join, journey spec and Jake's feel check). Nothing merges to `main` without Jake's yes.

**Previews.** Every pushed branch: `vault-git-<branch with / as ->-jake1987king-1642s-projects.vercel.app`, e.g. `vault-git-phase2-law-jake1987king-1642s-projects.vercel.app` for `phase2/law`.

**Routes.** `/` is the new home (`src/home/`); `/classic/` is the old five-lane board, kept until Jake says kill it. Both read and write the same saved board (`vault:doc`).

**What the home does about sync and notices.** It keeps PC-helper sync running if it was already switched on, but it has one status line (the prompt line's say). A newer message replaces the last, so the `restore mine` offer is replaced by the next message; the old board at `/classic/` kept it sticky. Export, import, snapshots and the sync switch itself live at `/classic/` until slice 2.

**Slice 2 holds** (available at `/classic/` meanwhile): marks, batch, yank/put, pipes, paste-a-tree and inbox drafts, report, session clock, timesheet, weekly review, export/import/snapshots, `ls -l` columns, `tail -f`, the sync switch. **Phase 3** holds proposals in `inbox/` and the folder mapping for the Cowork link. **Phase 4** holds night, the dotted "waits on" connector, and the trail and settings icons in the spine.

**Checks.** `e2e/home/a11y.e2e.ts` (axe on `/`, no baseline: the home starts clean) and `e2e/perf/home.perf.ts` (1,000 items at `/`; run with `npm run perf`; hard budgets: keypress median under 50 ms and p95 under 100 ms, swap median frame at most 17.5 ms with at most 3 frames over 33.4 ms; `PERF_SOFT=1` turns misses into annotations and nothing else is soft; meant to pass fully once the tracks are joined).

---


## Where things are

| What | Where |
| --- | --- |
| The plan (source of truth for scope) | Claude Docs: [VAULT — Phase 2 build plan](https://claude.ai/artifact/RG53xfnrCoBXJaKAEqmA73). Sections: The bet · The Wire · Harden (audit findings 1–12) · The look · The surface: tree first · New tricks · Build order (Phases 1–4) · Calls |
| Live app | https://vault-lilac-six.vercel.app (`main` auto-deploys to production) |
| Prototype Jake approved (17 Nov) | Branch `proto/pivot`, page `/proto/` (`src/proto/`): https://vault-git-proto-pivot-jake1987king-1642s-projects.vercel.app/proto/ |
| Branch previews | Every pushed branch gets `vault-git-<branch>-jake1987king-1642s-projects.vercel.app` |
| Vercel | project `prj_5Dd8r2N2ChRJ6rUN1Di9pW6YbKlK`, team `team_6NahCTLDjZmfLULxSuxcyXtR` |

## Decisions already made (don't re-ask)

- **Tree first** *(superseded 10 Dec by the core design, see "Right now")*. The directory is home; the board is a pivot of it (`v`), each row morphing into its card. Three live lanes (PENDING, R&D, ACTIVE); DONE is a chute feeding a `done today` counter; DUSTED is a hidden `.dusted/` per folder. The drawer docks beside the tree.
- **ACTIVE cap:** 3, as a nudge (shows `4 of 3` in red, still allows the move).
- **The board moves to Vercel** once the Wire is built (Blob, versioned writes, OAuth login). Local-first stays: the Wire is a switch.
- **"vault it"** is the phrase. Asked writes land; automatic writes go to `inbox/` as proposals. Claude never deletes or renames Jake's work.
- **The old board** stays reachable at `/classic` after Phase 2 until Jake says kill it.
- **Later, after Phase 4:** a PWA with the directory tree only, no board.
- **Still open (Jake's):** folder names for his Claude Projects.
- **Review:** Jake does a feel check on a preview link at the end of each phase. Nothing merges to `main` without his yes.

## Phase 1 status (merged 28 Nov)

Built and reviewed 18 Nov, CI green. Jake said yes on 28 Nov and `phase1/all` was fast-forwarded into `main`. Still open: the W0 phone test ("vault it" from Jake's phone, see `docs/WIRE_SPIKE.md` on `w0/wire-spike`); only Jake can press Connect.

| Branch | What |
| --- | --- |
| `phase1/base` | `main` + the contract: `rev` write counter, PUT `/doc` with `base`, inbox ids, bearer token in the browser client |
| `g1-merge` | three-way merge (`src/model/merge.ts`), compare on every contact (`sync.ts`, `bridgeSync.ts`), snapshot + `restore mine`, token from `#bridge-token=`; review fixes in `ad0cb37` |
| `g3-lock` | token file + bearer on every route, Host check, 5 MiB cap, live site opt-in (`--origin`), 428 without `base`, inbox by id only |
| `g6-ci` | GitHub Actions on every push (checks · e2e + a11y + two writers · perf), real-agent two-writer tests, axe baseline, 1,000-item speed harness |
| `g4-law` | LANGUAGE, PRODUCT, DESIGN, AGENTS, .cursorrules, README rewritten tree-first; new `docs/VOICE.md`, `docs/ACTIONS.md` (70 actions, parseable) |
| `phase1/all` | all four merged; now on `main` |
| `w0/wire-spike` | not for merge. Deployed on its own Vercel project `vault-wire-spike` (no Vercel login) at https://vault-wire-spike.vercel.app, MCP at `/api/mcp`; write-up `docs/WIRE_SPIKE.md` on that branch |

Open after Phase 1: keypress-to-paint is 2–3× over budget on FIND, tick and lane move (perf harness, soft for now); audit 6 (snapshots trimmed silently) is an `it.fails` test; `hostile import` e2e can time out on a 2-vCPU box under parallel load (green in CI); the spike's passphrase brake and stateless code/refresh replay must not be copied into Phase 3 (see WIRE_SPIKE §6, §8); dev on Vite's default :5173 shares an origin (and the bridge token) with any other Vite project.

## Phase 1 (as planned)

Run in parallel, one git worktree and branch per track, one owner per file:

- **G1** merge, not overwrite (audit 1, 2): versioned writes, stale ones refused, three-way merge, snapshot + "restore mine" before adopting an outside copy.
- **G3** lock the PC bridge (audit 4, 5, 11): token file, Host check, size cap, the live site back to opt-in (`agent/src/config.ts` currently allows it by default), inbox deleted by id.
- **G6** tests that run themselves (audit 12): CI on every push, sync and undo tests, a two-writer case, an accessibility check, a speed harness on a generated 1,000-item board.
- **G4** rewrite the law tree-first: `docs/LANGUAGE.md`, `PRODUCT.md`, `DESIGN.md`, `AGENTS.md` (all describe the old five-lane board and forbid things Jake has since asked for), plus the voice sheet and the action table (every verb × mouse, key, command).
- **W0** the Wire spike, alongside: `mcp-handler` from this Vite repo's `/api`, OAuth round trip from the Claude app, "vault it" from Jake's phone landing a task on a test board.

Done when CI is green on every push and the spike works from the phone.

## Repo map

- `src/model/` — pure, tested, the source of truth. Any change here needs a test.
- `src/shell/` — the current UI. `Studio.tsx` (~1,120 lines) and `index.css` (~4,430 lines) are to be **retired by Phase 2, not refactored**: the new home is built in new files beside them.
- `src/proto/` — the prototype (on `proto/pivot` only). Phase 2 builds the real version of it.
- `agent/` — `vault-agent`: file store (`~/.vault/vault.json`), HTTP bridge on :7331, MCP stdio server, CLI. Own tests.
- `e2e/` — Playwright. `speck/` — archived language, unused.

## Commands

```
npm test            # vitest (126 on proto/pivot)
npm run lint        # oxlint
npm run build       # tsc -b, then vite (builds index.html and, on proto/pivot, proto/index.html)
npm run e2e         # Playwright against a preview on :4174 (86 tests)
npm --prefix agent test   # vault-agent (74)
```

## Gotchas

- Commit as `BAD-FORM <blacklanternpro@users.noreply.github.com>`, with whatever attribution lines the session gives.
- Kill servers with a bracket pattern in a call of their own, e.g. `pkill -f "[v]ite preview"`, or `pkill` matches and kills the calling shell.
- Union-merging `index.css` hunks has broken rules mid-block before; when tracks collide in CSS, rebuild from one side and re-apply the other.
- Until G1 lands, the in-app "Local agent bridge" can lose work (late reconnect adopts an older copy; browser pushes always beat agent writes). Keep it off.
- Two agent reports dismissed at once can remove the wrong one (index-based delete) until G3.
