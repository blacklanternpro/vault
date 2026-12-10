# The new home: calls made during the build

Every decision the build made on Jake's behalf while executing [`2026-12-10-new-home.md`](2026-12-10-new-home.md), in the order made, with what it costs if it is wrong. Anything here can be reversed; say which.

Branch `phase2/home` · preview `vault-git-phase2-home-jake1987king-1642s-projects.vercel.app` · nothing is on `main`.

## For the feel check: questions only Jake can answer

1. **A click on a row in the directory moves the cursor; Enter or a click on a card opens the task card.** The design doc says a click on a row opens it too. A row click that opened the card would fight double-click-to-rename. *If wrong:* one line to change.
2. **The `_` "add a subtask" row shows only under the task the cursor is on.** Folder-level `_` rows and `+ new folder` always show; the hover `+` adds a subtask anywhere. With a `_` under every task the tree was twice as tall as the approved mock. *If wrong:* show them everywhere again.
3. **In the tucked directory:** a folder name focuses the board, a task name moves the cursor, anything else opens the directory.
4. **Tab indents the cursor row while focus is in the open directory** (and only when the row can go in); elsewhere Tab moves focus. *If wrong:* make Tab indent only from the cursor row's own name.
5. **A verb and a space is a command** (`mv nav a`, `done hero`), **unless it fails and the words match rows**, in which case it keeps filtering ("next steps", "due diligence"). `:` or `>` in front always forces a command.
6. **The swap on a very large board.** On the 1,000-item test board the swap holds 60 fps at the median with 0–4 slow frames per five swaps (the budget is 3) on the build machine, which draws in software. Directory columns snap into place at the end of the swap rather than sliding, and cards dim instantly when filtering, both for speed. *If it hitches for you:* the next step is drawing only the rows on screen.
7. **Search matches dim the other cards; card names get no yellow mark** (the directory marks them). The mock marked card names too.
8. **A task with a future start date** stays in the directory marked `waits till fri` and is off the board until that day.

## Product behaviour

- **The old board is untouched.** The home's commands exist only at `/`; everything `/classic/` does and prints is as on `main` (checked by running both versions side by side on 46 command lines).
- **One way to change the board.** Keys, mouse, the right-click menu and typed commands all go through the same action list, so each leaves the same trail line, counts toward "done today" and gets the same nudge at four active.
- **Plain words never run anything.** `not a thing.` appears only for an explicit `:command`. A bare `undo` shows `⏎ undo` and never names the change (a hint that guesses could be wrong).
- **Links can be removed** (`x` on the link line in the card, or `unlink PATH LINK`). The action table promised it; nothing did it.
- **Inside the task card, `x` / Delete / Backspace act only on a focused subtask or link line.** The open task cannot be deleted by a stray key from inside its own card.
- **Typed text is kept** when you click away, press Esc in the description or prompt, close the card, switch tabs or reload. One-line fields still drop on Esc.
- **Adding a subtask while the directory is tucked opens the directory**, because subtasks are folded away there.
- **Hover handles in the tucked directory** sit at the strip's right edge so long names cannot hide them.
- **The path reads `~/ $` at the top**, as drawn in the design doc.
- **Due words are lower-case** (`19 dec`, `2d late`, `tmrw`), as in the mock.
- **Colours taken from the mock** that the plan's list left out are allowed and recorded in `DESIGN.md`: `#dfe2e8`, `#25282f`, `#aeb3bc`, `#5b9bff`.
- **A pulled-out subtask's card** is outlined, with its name as typed and `pulled out of its task`, as in the mock.
- **Speed budgets are hard checks** (keypress under 50 ms, swap as above). `PERF_SOFT=1` turns a miss into a note for slow machines.

## How the build was run

- Building started without waiting for a plan review, on "Lets get to building" and the standing "make the calls yourself"; the calls were sent at the time.
- Tracks ran in two waves (directory, board, rule docs; then prompt line and task card on top), not five at once, so the later two tested against real rows and cards.
- A test-only hook (`window.__vault`, on only when the e2e helper sets `vault:test`) let one track drive pieces another owned.
- `man` was added as an alias of `help`, because the action table already documented it.
- Review fixes that crossed file ownership (rule-doc rows, small fixes in other tracks' files) were assigned by ruling each time, and each was reviewed.

## Left open, on purpose

- **Before merging: restart `vault-agent` and reload every open VAULT tab** (in `docs/HANDOFF.md`'s merge steps). A helper or tab still running the old code would strip the new start date, saved prompt and "Claude wrote it" mark. The helper now reports a schema number; making the browser refuse an older helper needs a small change in the old board's sync file (`src/shell/useBridge.ts`), which this build was not allowed to touch. Jake's call whether to allow it.
- **"Done today" can miss a task Claude finishes through the PC helper** if that task had been done once before and reopened (the helper words its trail line differently). Small; next pass.
- **A "copied." message can arrive late** and replace a newer message if you act within the same instant. Small; next pass.
- **`e2e/vault.e2e.ts` "a hostile import loads safely" and the old board's own speed test** fail on the build machine on every branch, `main` included. Not caused by this work; worth a look on Jake's PC or in GitHub's CI.
- **Still to prove by hand:** press `open in cowork` on a task from the Windows PC. If the link does nothing, the text is already on the clipboard.
