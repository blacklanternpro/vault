# Slice 2 — the calls made on Jake's behalf

Branch `fix/sweep`, 10–11 Dec 2026. Each line says what was decided and what it costs if it's wrong. Any of them can be reversed at the feel check.

## Questions for Jake at the feel check

1. **Forgotten marks.** While rows are marked, a lane key, `d`, `t`, `!` or `^` acts on every marked row, even with the cursor or an open task card on an unmarked task. One undo takes it back and the line shows `N marked`. Keep, or make an action on an unmarked row ignore the marks?
2. **The delete question with marks** says `this takes N things with it`, counting what's inside the marked rows, the same way a single delete counts. With three marked tasks and a four-row folder it says 4 while 8 rows go. Keep, or count every row that goes?
3. **Speed on big batches.** On the 2-CPU build box, single keys run 22–33 ms; a batch on 200 marked rows of a 1,000-item board (`^`, an answered `!`, the undo of `x`) sits at the 50 ms line and misses some runs. The tests were not loosened. Accept, or ask for more work on it?
4. **The cog lists six rows**: export, import, snapshots, wire, time, review (time and review were added so they have a mouse path).
5. **Drafts** live in `inbox/` on dashed stems; at the home a draft is filed (`m`) or dropped (`x`), not edited. Names stay exactly as pasted.
6. **Deleting a task while its clock runs** books the time onto it first and says `clock off`; one undo brings the task back with the time.

## How the build was run

- Test literals that disagreed with the real board were corrected to the real board; the behaviour each test asserted stayed binding.
- e2e ran only under the shared lock after a build. Known misses on the build box were not chased: the old board's "hostile import" timeout and its own speed test.
- Commit trailers read `Claude Opus 5.5` from Task 1 on, because the session's model changed.

## Calls on behaviour

- `settings` is also a prompt-line command; opening a sheet closes any open picker, edit or menu.
- `export`, `import`, `settings`, `snapshots`, `review` take no words, `restore` one number, `wire` one of on/off/status, `time` one month, and `mark`/`yank`/`put`/`clock`/`report` one path. So a search that starts with one of those words stays a search.
- While the delete question is up, Ctrl+S, Ctrl+O and Ctrl+K are held (the browser's own dialogs don't open), and only a bare `y` or `n` answers it.
- `wire on` says `bridge connecting · …`, then what the helper answered. Answering an offer takes it down first.
- Any control aimed at a marked row acts on every marked row: a key, the menu, a drag, its `[ ]`, its hover `x`, a field in its card. `d` is one "done": it finishes marked cards and ticks marked lines. A batch skips rows an action doesn't apply to.
- Every batch runs on one copy of the board, and single-row actions use the same helpers, so the rules have one source.
- A shared speed pass: a save reads snapshots only when out of room; a directory line repaints only when its own row changes; the lanes are grouped in one pass.
- A paste of your own yank is a put even when Windows changes the line endings.
- `clock` is in the right-click menu as well as the task card. The clock books rounded seconds, as `/classic/` does.
- Undo and redo work with a sheet open (outside a text field); the sheet's list keys work from the page.
- The weekly review and "done today" read one lane-move reader, so tasks Claude finishes through the helper count.

## Left open

- LANGUAGE §7.2's closing line and ACTIONS rule 7 still call `u` a field-only key, though it now also undoes with a sheet open.
- The slice 2 plan's call 2 still says four cog rows; the law and HANDOFF say six.
- After deleting the clock's task, a second undo past an earlier, unrelated change also removes the booked time (as with a second undo after an import).
- Logged, not fixed: the snapshot list can show snapshots that storage has since dropped (the restore still works); a 200-row batch uses a tenth of the trail cap, so a very busy month could drop early session lines (all-time `spent` stays right); an old helper reads as plain "offline" once its refusal message is gone; an import keeps the folded state; same-named drafts can't be picked from the prompt line; undo across a helper adoption after a tab switch can miss the `undid vault-agent's change` notice; Ctrl+Z on a focused report tick does nothing; a draft name reached by Tab (no Enter) leaves the keys on the cursor row; a plain note written at `/classic/` shows only there.
- Visual notes for the feel check: the clock dot on the dark cursor card is 2.39:1 (under 3:1; the white time carries it); a tucked row with a running clock cuts its name short; the wire sheet's token line wraps; the sheet covers the right-hand lanes.
- The helper's "token saved" message still says "turn the bridge on in the menu" (it lives in the old board's code, untouched).
