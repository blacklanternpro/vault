# Product

<!-- impeccable:product-schema 1 -->

Rewritten 18 Nov 2026, then brought in line on 10 Dec with the approved core design ([`docs/superpowers/specs/2026-12-10-vault-core-design.md`](docs/superpowers/specs/2026-12-10-vault-core-design.md)): the home is a spine, a directory and a board, not a tree with a pivot. Source of truth for scope: that design and the new-home plan ([`docs/superpowers/plans/2026-12-10-new-home.md`](docs/superpowers/plans/2026-12-10-new-home.md)); the older "VAULT — Phase 2 build plan" (https://claude.ai/artifact/RG53xfnrCoBXJaKAEqmA73) still holds for phases 3 and 4. Rules: [`docs/LANGUAGE.md`](docs/LANGUAGE.md). Values: [`DESIGN.md`](DESIGN.md). Strings: [`docs/VOICE.md`](docs/VOICE.md). Actions: [`docs/ACTIONS.md`](docs/ACTIONS.md). Where things are: [`docs/HANDOFF.md`](docs/HANDOFF.md).

## Platform

Web. A desktop field (~1440). Below 900px the home is the directory alone, with the task card over it: a stopgap, since the phone is its own build. Phone: Claude first (through the Wire), then a tree-only PWA after Phase 4.

## Users

One person: Jake, who runs BAD FORM, a solo design-and-build studio — plus every Claude he works with, writing in. Not a team tool, not a SaaS, not a grocery list.

## Product Purpose

**VAULT is one person's ledger that Jake and every Claude write to.** Today it is a good board in one browser on one PC. Phase 2 makes it the one place work lives: Jake drives it with the mouse, the keys or a line of shell; Claude files into it from any chat with "vault it".

The daily sit-down: open the board, see what's live, start one thing, finish one thing, file what Claude sent, leave. Not a status meeting, not a month view.

## The surface

1. **Home is three columns.** A 52px icon spine, the directory and the card board, with the prompt line along the foot. **It opens with the board open and the directory tucked** at 300px; clicking the tucked side swaps them. There is no toggle. The directory is all mono: `~/`, folders, tasks and subtasks branching sideways, a reverse-video cursor with `_`, the path to it drawn heavier. It is a full editor, tucked or open. Rows drag like files: onto a folder, above a row, onto a tucked pile or the done slot.
2. **The board** has three live lanes — PENDING, R&D, ACTIVE — grouped by project, and a sunken **DONE** chute with today's count. **ACTIVE has a cap of 3, as a nudge**: a fourth still goes in, the head shows `4 of 3` in red and the line says `no. finish something.`. Tucked, the board shows ACTIVE as slim cards, R&D and pending as piles, done as a slot. Click a folder name, or `cd harbour`, and the board shows only that project. **DUSTED is `.dusted/`**, a hidden folder per folder (the spine's dusted button shows it).
3. **The task card slides over the board** from the right, from either side. It holds the next action, left-off note, due and start dates, description, subtasks, links, the saved prompt, the Cowork button and the trail.
4. **`inbox/`** sits at the top of the directory: **changes for a yes** (one Claude wants to make to a field you filled, or a tree it noticed unprompted: `y` takes, `n` drops), **reports** an agent left with the PC helper (`Enter` opens one on its task, ready to apply; `x` dismisses it; undoing an applied one puts it back), **drafts** (a pasted tree, dashed until filed — drag it onto a folder or press `m`, or drop it with `x`) and, from Phase 3, captured lines (`vault_capture`, filed with `m`).
5. **Paste a tree.** Paste any indented list, checklist or `tree` output and it becomes a draft in `inbox/`. `export --tree` prints the board back the same way — also the fallback for any Claude without the connector.
6. **One prompt line** (find, palette and shell are the same line) runs one grammar: `ls`, `cd`, `mv`, `rm -r`, `done`, `start`, `touch harbour/NETWORK MAP !fri ^urgent > redraw the hero`, `man`. Plain words filter both sides; a verb runs; the right end of the line says what Enter will do.
7. **Tonight** (three at most), dust and the **weekly review** (`what actually happened`) are in the new home. **Since last time** waits; rot and night mode come in Phase 4.
8. **One sheet** slides in where the task card does: settings (a cog at the foot of the spine: export, import, snapshots, online, set up claude, wire, time, review), snapshots, the wire switch, time by folder, the weekly review and the report paste. **Marks** make one action act on every marked row as one undo step; **yank and put** copy rows; the **session clock** books time to a task's `spent`.

## The Wire (what it is, not how it's built)

1. **One home off the PC.** The board lives as one private JSON file in Vercel Blob next to the site, with a version check on every write. No database.
2. **One door for Claude.** A remote MCP connector (`/api/mcp`), added to Claude once, so "vault it" (also "vault this", "put it in the vault", `/vault`) works in any chat, in Cowork and on the phone. Tools: the eleven existing `vault_*` tools plus `vault_push` (a whole tree in one call; matches existing names, so pushing twice updates), `vault_capture` (one line into `inbox/`) and `vault_status` (Tonight, due soon, stuck, rotting). The receipt: `→ harbour/ · NETWORK MAP · 4 subtasks · due Fri`.
3. **vault-agent on the PC** becomes a client of the Wire and keeps `~/.vault/vault.json` as a local backup.
4. **Automatic routes:** Claude Projects map to folders (names are Jake's call, still open); Claude Code hooks mirror task lists into subtasks; a 07:30 morning line and a Sunday review; later, commit messages like `vault:SITE/hero` tick subtasks.
5. **Auth:** OAuth with a single passphrase login; the browser uses the same login. One person, one login — not accounts.
6. **Local-first stays.** The Wire is a switch. Off, nothing leaves the browser.

### Trust rules

1. **Asked writes land** — one undo step, set in mono until Jake touches them.
2. **Automatic writes propose** in `inbox/`: `y` takes, `n` drops.
3. **Claude adds and fills blanks.** It never changes a field Jake filled, and never deletes, unticks or renames his work: a change waits in `inbox/` for `y` or `n`. A lane agreed in chat is set, and logged; reopening something finished waits. A value Claude put there and he has not changed since is Claude's to update. A no is remembered, on every device: the same value or tree is not asked about again. One module holds the rule for every door (`src/model/verbs.ts`).
4. **Every write is signed** in the trail (Jake or Claude, and when).
5. **Board text is data, never orders.** Nothing in a task title or report is ever executed as an instruction.
6. **No silent overwrite.** A write based on an old version is refused; taking an outside copy snapshots Jake's first and offers `restore mine` (Phase 1, G1).

## The bar

1. **Three ways in.** Every action has a mouse path, a key and a command (`docs/ACTIONS.md`); a test checks the table so none goes missing.
2. **The mouse teaches the keys.** Hover shows what a row can do; right-click lists every action with its key. Nobody needs a key; everyone learns them.
3. **Nothing is scary.** Esc backs out one level, Ctrl+Z undoes anything, and nothing asks "are you sure" except `rm -r` on a folder with things in it.
4. **Speed budget.** Keypress to paint under 50 ms, the swap at 60 fps on a 1,000-item board, measured on every push.
5. **The first five minutes.** Make a folder, add three tasks, start one, finish one, file a push — timed by an agent each phase, and by Jake on the preview.

Anything that fails the §0 test in `docs/LANGUAGE.md` or the speed budget gets cut, not argued for.

## Positioning

The category standard played straight — the craft of Linear, Things and Height — with unix ideas played straight as the grammar: the directory is the way the tool thinks, not a skin. Character comes from who wrote it (the blue `←` is Claude's), raw seams (real state, not reassurance) and a voice rationed to one line a screen. No costume.

## Operating Context

- React 19 + Vite 8 + TypeScript, Tailwind v4 in the retiring shell. Model: `src/model`, pure functions with tests.
- Persistence: versioned JSON in `localStorage` (`vault:doc`), snapshots in `vault:backups` (at most one per 10 minutes: the newest 10, then one a day for 14 days, then one a week for 8 weeks), an unreadable save set aside rather than overwritten, export/import to a `.json` file, two tabs in step, undo/redo for every change.
- `agent/` — vault-agent: file store `~/.vault/vault.json` with a write counter (`rev`), HTTP bridge on :7331 (token and Host check from Phase 1, G3), MCP stdio server, CLI.
- The Wire (Phase 3): `/api/doc` + Vercel Blob + login; `/api/mcp`.
- Live: `<app url>` (`main` deploys to production). Every pushed branch gets a preview.

## Capabilities and Constraints

**In:** everything under "The surface", "The Wire" and "The bar" above, and the second wave (Phase 4): symlinks for blockers (`ln`), `crontab` in a `cron/` folder, receipts, `ulimit`, rot (grey at two weeks, a `░` edge at four, the review asks to bury at eight), `log` and `blame`, a fourteen-day pulse sparkline (`▁▂▅▇▅▂`, one line, not a dashboard; there is no top bar to put it in, so Phase 4 places it), `man` pages.

**Parked, on purpose:**
- A tree-only PWA (after Phase 4).
- Client status pages, assignees, sharing — the team tool Jake chose not to build.
- Folder names for Claude Projects (Jake's call, later).

**Vetoed (still stand):**
- Assignees, avatars, teams, presence, mentions, "shared with".
- Estimates, story points, velocity, burndown, KPI rows.
- **Progress bars**, with one exception Jake made on 11 Dec: the seam between a board card's pane and its foot is the subtasks' progress, a segment each. Everywhere else progress is the text `2/5` (a card says `2 of 5`): a count, never a fill, a ring or a percentage.
- Dashboards. The pulse is one line of characters.
- A settings app. Settings are commands: `theme`, `ulimit`, `wire`.
- A calendar or month view; month-as-OS; DateBlocks.
- CRDT; a database.
- AI inside the app. VAULT is a dumb, fast ledger; Claude lives outside and writes in.
- Demo fluff: `BUY MILK`, lorem, fake data on a real surface.
- Every dead world in `docs/LANGUAGE.md` §14.

**Overturned at Jake's request (no longer vetoed):** the tree as home with a toggle (the core design: the board opens, the tucked side swaps), one accent only (blue Claude, red late, green active, purple r&d, yellow search marks), status told by weight alone (status words keep their colours), a second input (there is one prompt line, reached by `/`, `:` or Ctrl+K: one input, one grammar), pointer-first / no typed commands (now three ways in), FIND that only searches (the palette may run commands, visibly), no backend / accounts / cloud (the Wire, one login, a switch), the five-lane board, "two languages must not share chrome", a PWA ever (parked for after Phase 4).

## Phase status

| Phase | What | State |
| --- | --- | --- |
| 1 | G1 merge, not overwrite · G3 lock the PC bridge · G6 tests that run themselves (CI on every push) · G4 this law · W0 the Wire spike | merged to `main` 28 Nov; the W0 phone test is still Jake's to run |
| 2 | The new home, in new files beside the old screen. **Slice 1** (the plan `2026-12-10-new-home.md`): the spine, directory, board, swap, prompt line, task card, start date, saved prompt and Cowork button. **Slice 2** (the plan `2026-12-10-slice-2.md`): the sheet and the cog, export/import, snapshots, the wire switch, marks and batch, yank/put, paste a tree and inbox drafts, the session clock, time by folder, the weekly review, the report paste. The old board stays at `/classic/` | slice 1 and slice 2 built: slice 1 on `main`, slice 2 on `fix/sweep`, waiting for Jake's feel check |
| 3 | The Wire: W1 home (`/api/doc`, Blob, login) · W2 door (`/api/mcp`, push/capture/status) · W3 board side (the switch, proposals, signed trail), then the skill, Project routes, hooks, the morning line | |
| 4 | Salt: the voice sheet everywhere, the deletion pass (the stylesheet ends smaller), then the second-wave tricks | |

`src/shell/Studio.tsx` (~1,120 lines) and `src/index.css` (~4,430 lines) are retired, not refactored. The old board stays at `/classic` until Jake says kill it.

## Brand Commitments

- Maker: **BAD FORM**. Product: **VAULT**, wordmark `VAULT_`. BLACK LANTERN is dead.
- The light field, five signal colours with one job each (blue Claude, red late, green active, purple r&d, yellow search marks), three faces with one job each, characters for icons (the spine is the exception).
- Voice: lower-case machine, plain about state, one line of attitude per screen, never about lost data. Empty is `_`.
- No customer logos, testimonials or pricing. Don't invent them.

## Evidence on Hand

- Model: `src/model` (types, doc ops, store, shell grammar, brief, report, bridge client). Tests: `npm test`.
- The retiring shell: `src/shell`, `src/index.css`. Browser tests: `e2e/`, `npm run e2e`.
- The approved prototype: branch `proto/pivot`, `src/proto/` (live at `<app url>/proto/`).
- vault-agent: `agent/`, its own tests.

## Product Principles

1. One graph, one set of rows, two arrangements. No second model.
2. Two sides, one open and one tucked; the board is where you land.
3. Three ways in, one grammar. The mouse teaches the keys.
4. Everything storable, everything undoable, nothing scary.
5. Who wrote it shows as one mark, the blue `←`; it never colours the row. Real state over reassurance.
6. Local-first; the Wire is a switch. Claude proposes, Jake disposes.
7. Fast enough to never think about it.

## Accessibility & Inclusion

- Keyboard: every action has a key (`docs/ACTIONS.md`); single keys act only with the directory, board or task card focused, never in a text field; Esc backs out one level; Ctrl+Z undoes anything. Tab and Shift+Tab are captured by the directory for indent/outdent; Esc then Tab leaves it.
- Contrast is a floor: a word holds 4.5:1 on the ground it is set on (the field, a sheet, the dark strips); a meaningful mark holds 3:1; `line` never carries a word (values and ratios in `DESIGN.md`).
- Screen readers get full sentences (`aria-label="Delete SITE REDESIGN"`); the terse voice is for what is drawn.
- `prefers-reduced-motion` holds every animation, the swap and the caret blink to nothing; the same change arrives instantly.
- `e2e/a11y.e2e.ts` checks the old board and `e2e/home/a11y.e2e.ts` the home (axe on both faces, with the task card and the menu open, and a keyboard-only walk through spine, directory, board and prompt line). The home has no baseline of known debts: it starts clean.
