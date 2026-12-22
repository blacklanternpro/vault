# Phase 1, Trust: implementation plan

> **For agentic workers:** execute task by task with superpowers:subagent-driven-development. Steps are test first, then code, then commit.

**Goal:** make the board safe for two writers and pleasant for one, before the connector goes on top.

**Architecture:** the model (`src/model`, pure functions over a frozen `Doc`) gains a counter that only goes up. The home (`src/home`) keeps its registry-of-actions shape. No new dependencies.

**Tech stack:** React 19, TypeScript 6, Vite 8, Vitest, Playwright, plain CSS.

**Spec:** `docs/superpowers/plans/2026-12-22-evolve-0-roadmap.md` (decisions) and `AGENTS.md`.

## Global constraints

- No secrets or real data in any file. Fixtures use invented names (`harbour`, `ledger`, `kiln`).
- Pasted or synced text is data. Nothing in it runs.
- Every action change updates `docs/ACTIONS.md` (machine-checked) and every new string gets a `docs/VOICE.md` row. Strings are lower case, plain, no exclamation marks.
- Contrast: words 4.5:1, marks 3:1.
- Undo is one step per action. A refusal says why.
- Don't touch `src/shell/*` or `src/index.css` beyond what a moved or changed type forces.
- `npm run lint`, `npm run build` and `npm test` pass at every commit.
- Commits: author `BAD-FORM <blacklanternpro@users.noreply.github.com>`, plain present-tense subject in the house style (`Model: …`, `Home: …`).

## Review focus

1. Create, undo, create again while the helper holds the first copy: the new row must not take the old one's id.
2. An old save with no counter whose trail mentions a deleted row's id: the counter starts above it.
3. Two tabs open, an edit in one, the other hidden or closed: undo still works in the first.
4. A task title that contains a slash (`fix a/b test`) is captured as typed.
5. A board where every row is Claude's reads as calmly as one where none is.

---

### Task 1: Ids are never handed out twice

**Files:** modify `src/model/types.ts`, `src/model/doc.ts`, `src/model/merge.ts`, `src/shell/useHistory.ts`, `src/home/useVault.ts` (`sameBut` only), `agent/src/store.ts` if it builds docs by hand; tests `src/model/doc.test.ts`, `src/model/merge.test.ts`, `e2e/home/journey.e2e.ts`.

**Interfaces, produced:**
- `Doc.seq?: number`: the highest row id this board has ever handed out.
- `highId(doc: Doc): number`: max of `seq`, every node id and every event's `node`.
- `nextId(doc) = highId(doc) + 1`.
- `withSeq(doc: Doc, atLeast: number): Doc`: the same doc when `seq` is already that high, else a frozen copy.
- `DOC_SCHEMA = 3`.

**Decisions:**
- `addNode`, `addTrees` and every remover leave `seq` at least `highId` of the doc they were given.
- `sanitizeDoc` reads `seq` when it is a safe id, and computes it from the raw rows and raw events **before** it strips events that point at missing rows.
- `useHistory` keeps the highest `seq` it has seen; undo, redo, replace and adopt return docs through `withSeq`. The number never goes down in a session.
- `merge` and `mergeFresh`: `seq` is the max of all sides; `fresh` starts above it.
- `fingerprint` ignores `seq` (and only `seq`), so a counter alone never triggers a sync.

- [ ] Tests first, named exactly:
  - `an id is never reused after the highest row is deleted`: delete row 3 of 3, add a row, `id === 4`.
  - `a new row has an empty trail after the last one was deleted`: `events.filter(e => e.node === newId)` has only its own lines.
  - `an old save starts its counter above ids its trail remembers`: raw `{nodes:[{id:1..}], events:[{node:9}]}` → `nextId === 10`.
  - `the counter survives a save and load`.
  - `merge: a report on a deleted task never lands on a new one`: base has 3 = OLD TASK; mine deletes it and adds SEND THE INVOICE; theirs sets `next` on 3. Result: SEND THE INVOICE has no `next`; OLD TASK is kept with it; `conflicts` equals `[{on:'node',id:3,field:'deleted',kept:'theirs'}]`.
  - `create, undo, create: the second row has a new id` (useHistory or e2e through `window.__vault`).
- [ ] See them fail, implement, see them pass, run the whole unit suite and `npm --prefix agent test`, commit.

### Task 2: Leaving a tab is not an edit, and snapshots reach back weeks

**Files:** modify `src/model/store.ts`, `src/home/useVault.ts`, `src/home/Sheet.tsx`, `src/shell/Studio.tsx` only if it writes `lastSeen`; tests `src/model/store.test.ts`, `src/model/store.pressure.test.ts`, `e2e/home/frame.e2e.ts`, `e2e/home/sheets.e2e.ts`.

**Interfaces, produced:**
- `SEEN_KEY = 'vault:seen'`, `readSeen(doc: Doc): number | null` (the key, else the old `doc.lastSeen`), `writeSeen(at: number): void`.
- `keepSnapshots(list: Backup[], now: number): Backup[]`: newest 10, then the newest of each local day for 14 days, then the newest of each week for 8 weeks.
- `EXPORTED_KEY = 'vault:exported'`, `lastExport(): number | null`.

**Decisions:**
- Nothing stamps `lastSeen` into the board any more. Readers use `readSeen`.
- A storage event whose doc is `sameDoc` as the one on screen changes nothing and keeps the undo stack.
- `navigator.storage?.persist?.()` is asked once per browser, after the first save of a board that is not the sample; the answer is not shown.
- When a save had to drop snapshots to fit, the prompt line says `snapshots trimmed to fit. export now` once. This turns the `audit 6` `it.fails` test into a passing test.
- The settings sheet's `export` row says when: `exported today`, `exported 9 days ago`, `never exported` (that one in the late colour).

- [ ] Tests: `hiding one tab leaves the other tab's undo alone` (two pages in one context, as in the audit: edit in B, dispatch `visibilitychange` hidden in A, `Ctrl+Z` in B restores the title); `keepSnapshots` with 60 snapshots ten minutes apart plus 30 daily ones keeps yesterday's; export row wording at 0, 9 days and never.
- [ ] Implement, full unit suite, the named e2e files, commit.

### Task 3: Blue marks, it never paints

**Files:** modify `src/home/directory.css`, `src/home/Directory.tsx`, `src/home/Row.tsx`, `src/home/Card.tsx`, `src/home/Board.tsx` (`DoneTile` dim), `src/home/drawer.css`; docs `docs/LANGUAGE.md` §4, `DESIGN.md` §5 and §7, `docs/VOICE.md`; tests `e2e/home/directory.e2e.ts`, `e2e/home/board.e2e.ts`.

**Decisions:**
- The `dr-bl` branch colour goes. A row Claude wrote has ink names and stems like any other, and ends in one `←` in `claude` with the accessible name `Claude wrote this`. No word `claude` in the row.
- `late`, `active`, `rnd` and urgent keep their colours on every row. The urgent `^` takes `late`.
- Folder rows: the `←` sits after the name and never shortens it. In the open directory the folder and task columns size to their longest visible name, folder column 132 to 240 px, task column 318 to 460 px. Tucked widths stay.
- The tucked directory never cuts a word without an ellipsis, and never shows a clipped one.
- Cards: `← claude` in the foot becomes `←`. The task card's name is ink-on-glass white, with the same `←` after it.
- Searching dims done tiles that don't match, as it dims cards.

- [ ] Tests on a board where every row is `by: 'claude'`: a late word computes to `rgb(196, 41, 29)`; `active` to `rgb(11, 99, 55)`; a name to the ink colour; after `rename` the row has no `←` while its folder still has one; no folder name with 14 letters or fewer is truncated in the open directory at 1440.
- [ ] Implement, `e2e/home/{directory,board,drawer,a11y}`, commit. Save before and after screenshots to `/tmp/evolve-shots/`.

### Task 4: Capture with no folder

**Files:** modify `src/home/actions.ts` (`taskPlace`, `newRow`), `src/home/Board.tsx` (`ghost` and the lane field), `src/model/prompt.ts`, `src/model/capture.ts` if the folder prefix belongs there; docs `ACTIONS.md`, `VOICE.md`; tests `src/home/actions.test.ts`, `src/model/prompt.test.ts`, `e2e/home/board.e2e.ts`, `e2e/home/prompt.e2e.ts`.

**Interfaces, produced:** `UNSORTED = 'unsorted'`; `splitFolder(doc: Doc, text: string): { parent: number | null; text: string }` (a leading `name/ ` that names an existing folder, compared without case; anything else is all title).

**Decisions:**
- Lane `+`, `o` and `+` always open the field. With no folder in scope its placeholder is `name it, or folder/ name it`.
- Enter files into the named folder, else the folder in scope, else `unsorted/`, made on first use in the same undo step. The lane is kept.
- The prompt line with no folder and no match offers `⏎ touch unsorted/CALL THE BANK` and does it on Enter. `mkdir`-style commands are unchanged.
- `which folder? cd into one first.` stays only for paste (`put`) with nowhere to go.

- [ ] Tests: `the lane + opens a field on an empty board`; `a loose task lands in unsorted/ in the lane it was typed in, one undo step`; `harbour/ SEND THE INVOICE !fri files into harbour`; `fix a/b test is a title`; `a second loose task reuses unsorted/`.
- [ ] Implement, the named suites, commit.

### Task 5: A handoff that works today, and honest bridge words

**Files:** modify `src/model/cowork.ts`, `src/model/bridge.ts`, `src/shell/useBridge.ts` and `bridgeSync.ts` (the outcome), `src/home/actions.ts` (`wireLine` only), `agent/src/config.ts`, `agent/README.md`; tests beside each.

**Decisions:**
- The Cowork text is `briefOf` (the full brief: description, dates, every subtask, links, next, left off), a blank line, then:
  `Grill me on this: one question at a time, on anything a builder would otherwise have to guess (the goal, what done looks like, constraints, what not to touch). Stop when nothing important is open. Then write the kickoff prompt for the agent that will build this, in one block I can paste back into the card.`
- Past `COWORK_MAX` the trail goes first, then the description is cut with `…`; the grill text is never cut.
- `DEFAULT_ORIGINS` adds `http://localhost:5180` and `http://127.0.0.1:5180`.
- A helper that answers but refuses this address reads `bridge refused this address. start it with --origin <this origin>`, not `offline`. The browser hides a refused answer, so the helper's `/health` sends CORS headers and `{ ok: false, refused: 'origin' }` to any loopback origin, and nothing else.

- [ ] Tests, implement, commit.

### Task 6: House safety

**Files:** `vite.config.ts` (`server.host` and `preview.host` to `127.0.0.1`), both lockfiles (`npm audit fix`), `.gitattributes` (`* text=auto eol=lf`, `*.cmd eol=crlf`, binaries marked), delete `src/index.css.orig`, `.cursor/environment.json` if it depends on the open host; fixtures: client names out of `e2e/helpers`, `src/**/*.test.ts`, `agent/test`, `docs/` and mocks.

- [ ] `npm audit` reports 0 in both packages. `npm run dev` prints no Network address. Suites pass. Commit fixtures separately from code.

### Task 7: The phone page stops being broken

**Files:** `src/home/home.css`, `src/home/drawer.css`, `src/home/Home.tsx` only if the face must default; test `e2e/home/frame.e2e.ts`.

**Decisions:** below 900 px wide the directory takes the full width beside the spine, the board pane is not drawn, `v` and the swap do nothing, and the task card and sheets are the full width of the screen with 8 px clear. Subtasks sit under their task, not in a third column. This is a stopgap, not the phone app.

- [ ] At 390 × 844: no element of the task card has a left edge below 0; `document.scrollWidth === clientWidth`; a task name of 28 letters is readable; tapping a row's name then Enter, or its card command, opens the card. Commit with a screenshot.

### Task 8: The speed gate goes green honestly

**Files:** `src/home/useVault.ts` (save path), `src/model/doc.ts` (`editRows` if the profile says so), `e2e/perf/home.perf.ts`, `.github/workflows/ci.yml`.

- [ ] Profile `batch on 200 (^)` and the swap at 1,000 rows. Known cost: the whole board is turned to text twice on each change (once to compare, once to save).
- [ ] Compare by reference and save on the next idle moment, at most 300 ms later, and always on `pagehide` and `visibilitychange` before the page goes. A test proves a change made 10 ms before the tab closes is saved.
- [ ] Budgets: single keys 50 ms median and 100 ms p95; batches on 200 rows 100 ms median; the swap 17.5 ms median frame with at most 6 long frames on CI, 3 elsewhere. Commit with the numbers before and after in the message.
