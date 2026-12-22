# Phase 2, One app: implementation plan

> **For agentic workers:** execute task by task with superpowers:subagent-driven-development.

**Goal:** one app, one set of verbs, one short law.

**Architecture:** what the home borrows from `src/shell` moves to `src/session`; the old board, its styles, its tests and Tailwind go; the helper and the coming connector share `src/model/verbs.ts`.

**Spec:** `2026-12-22-evolve-0-roadmap.md`. **Global constraints:** those of the Phase 1 plan.

## Review focus

1. A board last saved by the old app still opens.
2. Coverage that only existed against `/classic/` (bridge, two writers, hostile import) exists against `/`.
3. A report from an agent for a task that has since been deleted still shows and can be dismissed.
4. Someone who opens `/classic/` from a bookmark lands on the home.
5. The helper on the PC and the app agree on the board format after the move.

---

### Task 1: `src/session`

Move, with `git mv` and no behaviour change: `useBridge`, `bridgeSync`, `useHistory`, `useSession`, `useInbox`, `clipboard`, `time`, `trail` and their tests from `src/shell` to `src/session`. Fix imports everywhere, `agent/` included. `git grep "shell/" src/home src/model` returns nothing but `model/shell` (the prompt's shell).

- [ ] Whole unit suite, build, commit.

### Task 2: Agent reports show in `inbox/`

**Files:** `src/home/useVault.ts`, `src/home/Directory.tsx`, `src/home/Spine.tsx`, `src/home/Sheet.tsx`, `src/home/actions.ts`, docs.

**Decisions:** a waiting report is a line under `inbox/`: `report · NETWORK MAP · 2h`. The spine's dot counts it. Enter opens the report sheet on that task with the text already in it; `apply` takes it off the inbox and off the helper; `x` dismisses it. A report whose task is gone reads `report · no task` and opens to the plain text.

- [ ] e2e against a real helper: post a report, see the dot and the line, apply, both gone and the ticks landed as one undo step. Commit.

### Task 3: The old board goes

- [ ] Tag `classic-last` on the commit before (local; pushed with the branch).
- [ ] Port to `/` any behaviour covered only by `e2e/{bridge,two-writers,handoff,vault}.e2e.ts` that the home has: two writers, bridge refusal, hostile import, export and import round trip.
- [ ] Delete `src/shell`, `src/classic.tsx`, `src/index.css`, `classic/`, the root `e2e/*.e2e.ts` that remain, `e2e/perf/board.perf.ts`, `speck/`, `.impeccable/mocks` and `.impeccable/build`, Tailwind and its Vite plugin, unused `@fontsource` packages, the spine's old-board link, the `useJobDrag` family. Redirect `/classic/` to `/` in `vercel.json`.
- [ ] `npm run build` output has one entry. No request leaves the origin. All suites green. Commit.

### Task 4: One set of verbs

**Files:** create `src/model/verbs.ts`, `src/model/verbs.test.ts`; modify `agent/src/tools.ts`, `agent/src/{brief,report,match}.ts` (delete what duplicates `src/model`).

**Interfaces, produced:**

```ts
export type Author = 'claude'
export type PushTree = { folder: string; tasks: PushTask[]; agreed: boolean }
export type Receipt = { text: string; landed: Landed[]; waiting: Waiting[] }
export type Landed = { id: number; title: string; created: boolean; fields: string[]; subtasks: { added: number; ticked: number } }
export type Waiting = { id: number; field: AskField; from: string; to: string }
export type AskField = 'due' | 'next' | 'body' | 'start' | 'prompt'
export function push(doc: Doc, tree: PushTree, at: number): { doc: Doc; receipt: Receipt }
export function mayFill(node: Node, field: AskField): boolean
export function asksOf(doc: Doc): Ask[]
export function answerAsk(doc: Doc, id: string, keep: boolean, at: number): Doc
export function readCard(doc: Doc, ref: string): CardText | null
export function report(doc: Doc, ref: string, r: ReportIn, at: number): { doc: Doc; receipt: Receipt }
export function statusOf(doc: Doc, now: Date): BoardStatus
```

**Decisions:**
- `mayFill` is true when Claude wrote the row or the field is empty. Otherwise the value becomes an **ask**: a note whose id starts `ask-`, hitched to the task, text `field: value`. No new field in the save file. `inbox/` lists asks as `NETWORK MAP · due 24 dec → 30 jan`, `y` keeps, `n` drops.
- `agreed: false` lands nothing on the board: the whole tree becomes a draft in `inbox/`.
- New rows are `by: 'claude'`. A lane given with `agreed: true` is applied and logged. Never deletes, unticks or renames.
- The receipt names what changed and what waits: `→ harbour/ · NETWORK MAP · 2 subtasks added · due waits for your yes`.
- Folder match: exact name without case, spacing or a trailing slash. Task match: the same, or one or two typos when the title is 8 letters or longer and only one row fits.

- [ ] Tests: every rule above; pushing the same tree twice changes nothing the second time; a push over a row Jake filled leaves `body`, `next` and `due` byte for byte and returns three waits; an answered ask is one undo step.
- [ ] The helper's tools call these. `npm --prefix agent test` green. Commit.

### Task 5: One law

`docs/LAW.md`, under 1,500 words: what VAULT is, the trust rules, the five colours and their one job each, layout, type, motion, contrast and speed floors, how a feature ships. `AGENTS.md` is a page that points at it. `docs/LANGUAGE.md`, `.cursorrules` and the overturned-ruling lists go; `DESIGN.md` keeps only live values; `docs/HANDOFF.md` keeps only the current state. Plans and specs older than 10 Dec move to `docs/archive/`.

- [ ] `npm test` (the ACTIONS check) green. No two live files state the same rule differently. Commit.
