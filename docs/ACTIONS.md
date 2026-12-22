# VAULT — the action table

Every verb, with its three ways in: a **mouse** path, a **key** and a **command**. A test parses this table: an action without all three does not ship, and a feature ships with its row here. The rules behind it are in [`LAW.md`](LAW.md); the strings each action prints are in [`VOICE.md`](VOICE.md).

## How to read the table

There is exactly **one** markdown table in this file, below. The parser can rely on:

- The header row is fixed: `id | verb | kind | mouse | key | focus | command | phase | today | undo | notes`.
- One row per action. `id` is kebab-case and stable: tests and code refer to it, so never rename one; retire it with a note instead.
- **kind**: `action` (must have mouse, key and command) or `entry` (a way in itself — the prompt line, the right-click menu; must have mouse and key, command is `—`). Find, palette and prompt are three ways to focus the same one line at the bottom (core design, 10 Dec), so their rows stay separate but do the same thing.
- **key**: one or more keys in backticks, alternatives separated by ` · `. `Shift+`, `Ctrl+`, `Alt+` are written out. `then` means a second step (`m` then pick).
- **focus**: where the key works, as `ui.zone` in `src/home/state.ts` reads it — `tree` (the directory has the keys), `board` (the board has them), `field` (tree, board or task card), `drawer` (the task card), `any` (anywhere except a text field: the prompt line, a menu, a sheet, the picker or the confirm takes every key; undo and redo pass an open sheet), `all` (anywhere), `inbox` (the keys are on a line in `inbox/`: a change for a yes, a report, a draft or a note), `sheet` (a line of the open sheet has the keys) and `notice` (an offer stands on the prompt line: `restore mine`, `redo`).
- **command**: the shell/palette line, in backticks. Capitals are placeholders (`PATH`, `DEST/`, `NAME`).
- **phase**: when it must work in the new home — `P1` (Phase 1), `P2` (Phase 2: the new home, slices 1 and 2), `P3` (the Wire: captured lines and proposals in `inbox/`), `P4` (second wave). A `P1`–`P3` row the home has not built yet is listed in `LATER` (`src/home/actions.ts`); the table test holds every such row to the registry or `LATER`.
- **today**: what the board before this one had, kept as a record — `yes` (all three ways), `part` (one or two), `no`.
- **undo**: `y` (one Ctrl+Z takes it back; a batch is one step), `n` (not undoable — never used for something that changes the board), `-` (changes no board data).
- Conflicts with today's keys, and calls this file makes that the plan didn't, are marked in **notes**; the calls are also listed under "Calls" at the end.

## The table

| id | verb | kind | mouse | key | focus | command | phase | today | undo | notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| cursor-move | move the cursor | action | click a row or card · tonight in the spine (opens the directory and moves focus to `tonight/`) | `j` · `k` · `↓` · `↑` · `g` · `G` · `Home` · `End` | field | `cd PATH` | P2 | part | - | `cd PATH` puts the cursor on PATH; on a folder it also narrows, as today. Board: `j`/`k` stay in the lane. `g`/`G` (call: G4) |
| cursor-lane | cursor to the next lane | action | click a card in another lane | `h` · `l` | board | `cd PATH` | P2 | part | - | today: `vim.ts` h/l, kept |
| fold | fold a row | action | click the row's stem · right-click → fold | `h` · `←` | tree | `fold PATH` | P2 | part | - | on a folded or leaf row, goes to the parent. Today: ← only |
| unfold | unfold a row | action | click the row's stem · right-click → unfold | `l` · `→` | tree | `unfold PATH` | P2 | part | - | on an open row, goes to the first child. Today: → only |
| jump-inbox | go to inbox/ | action | click inbox in the spine · click `inbox/` | `i` | field | `cd inbox/` | P2 | no | - | the keys go to the first line (changes for a yes, then reports, drafts and notes) and stay on it until the cursor moves. `cd inbox/` is a real folder of that name when there is one. The spine's inbox carries a dot while anything waits (call: G4) |
| new-folder | new folder | action | click `+ new folder` at the foot of the tree · right-click empty ground → new folder | `N` | field | `mkdir NAME` | P2 | part | y | `N` (call: G4). Today: `mkdir`, ghost row |
| new-task | new task | action | click the `_` ghost row at the end of a folder · hover `+` on a folder · click `+` in a lane's heading (the field opens at the top of the lane) | `+` on a folder, or on nothing · `o` on a task, or on nothing | field | `touch FOLDER/NAME` | P2 | part | y | `o` adds below the cursor at the same level; `+` adds inside. Board: `o` adds a card to the cursor's lane and folder. No folder in scope: the field still opens, and the task goes to `unsorted/`, a plain folder made on first use in the same undo step. A line that starts with a folder's name and a slash, `harbour/ SEND THE INVOICE`, goes there instead, from any new-task field and from the prompt line. Conflict: today `o` opens a card on the board (`vim.ts`); Enter now opens |
| new-subtask | new subtask | action | click the `_` ghost row under a task · hover `+` on a task · `+ add subtask` in the drawer's SUBTASKS | `+` on a task · `o` on a subtask | field | `touch FOLDER/TASK/NAME` | P2 | part | y | today: `+` in the tree, `touch`, drawer add |
| capture | one-line capture | action | type sigils into any new row or the palette's create row | `o` · `+` then type `NAME !fri ^urgent > next` | field | `touch PATH/NAME !DATE ^urgent > NEXT` | P2 | no | y | same grammar from Claude (`vault_capture`). See Grammar |
| rename | rename | action | double-click the title · right-click → rename | `r` · `F2` | field | `rename PATH "NAME"` | P2 | part | y | Conflict: today Enter renames in the tree; Enter now opens. `r` (call: G4) |
| drawer-open | open the drawer / go into it | action | click a card · right-click a row or card → open | `Enter` | field | `open PATH` | P2 | part | - | slides in from the right, over the board, from either side |
| drawer-close | close the drawer / back out | action | click `x` on the drawer · click the tree or an empty lane | `Esc` | drawer | `close` | P2 | part | - | Esc backs out one level (focus rule 8) |
| focus-project | focus the board on a folder | action | click a folder name · click `~/` or `_` in the spine to clear | `Enter` on a folder | field | `cd FOLDER` | P2 | part | - | the board shows that folder's cards only; the prompt reads `~/harbour $`; `cd ~` clears |
| delete | delete a row | action | hover `x` · right-click → delete | `x` · `Delete` · `Backspace` | field | `rm PATH` | P2 | part | y | prints `gone. undo`; never asks. A task with subtasks: `rm -r` in the shell, plain Delete by key. Conflict: today `x` ticks in the tree; tick is now `d` |
| rm-r-folder | delete a folder with things in it | action | hover `x` on a folder · right-click → delete | `x` · `Delete` · `Backspace` on a non-empty folder | field | `rm -r FOLDER` | P2 | part | y | the one confirm: `this takes 14 things with it. sure?` — `y` / `n`, focus on `n`, Esc = `n` |
| move | move into a folder or task | action | drag onto a folder or task in the directory · right-click → move | `m` then pick a target | field | `mv PATH DEST/` | P2 | part | y | the picker is a filtered list of folders and tasks; Enter files, Esc cancels. Today: `mv`, lane drag |
| reorder | move above or below a sibling | action | drag onto the top or bottom edge of a sibling row · drop a card between cards in its lane | `Alt+↑` · `Alt+↓` | field | `mv PATH --above ROW` | P2 | part | y | today: Alt+↑↓ in the tree. `--above` (call: G4). Board: reorders within the lane |
| indent | indent | action | drag onto the row above it | `Tab` | tree | `mv PATH SIBLING/` | P2 | part | y | today: Tab |
| outdent | outdent | action | drag out onto its folder | `Shift+Tab` | tree | `mv PATH .` | P2 | part | y | today: Shift+Tab, `mv PATH .` |
| dock | dock a loose card back | action | drag its row onto its own task in the directory · right-click → dock back | `m` then pick its parent | field | `mv PATH PARENT/` | P2 | part | y | clears `loose`; the card becomes a subtask line again |
| set-pending | set PENDING | action | drag a card onto the pending lane · drag a row onto the pending pile (tucked board) · `send back to pending` on a done card's task card · drag a tile out of the done stack | `1` | field | `st PATH pending` | P2 | part | y | `mv PATH pending` works too (a bare lane word is a lane). `1` (call: G4) |
| set-rnd | set R&D | action | drag a card onto the r&d lane · drag a row onto the r&d pile (tucked board) | `2` | field | `st PATH rnd` | P2 | part | y | `2` (call: G4) |
| set-active | set ACTIVE | action | drag a card onto the active lane · drag a row onto the active stack (tucked board) | `3` | field | `st PATH active` | P2 | part | y | the cap is a nudge: a fourth goes in, the head shows `4 of 3` in red, `no. finish something.` `start PATH` does the same. `3` (call: G4) |
| set-done | done (into the chute) | action | drag into the chute · drag a row onto the done slot (tucked board) | `d` | field | `done PATH` | P2 | part | y | `d` toggles: on a done row it goes back to PENDING (`undone PATH`). Feeds `done today` |
| set-dusted | dust (into .dusted/) | action | right-click → dust | `D` | field | `mv PATH dusted` | P2 | part | y | `st PATH dusted` works too. `D` (call: G4). Claude's deletes land here |
| shove | one lane along | action | drag onto the next lane | `Shift+H` · `Shift+L` | field | `st PATH next` | P2 | part | y | order PENDING → R&D → ACTIVE → DONE. Today: `vim.ts` Shift+H/L. `st PATH next` / `prev` (call: G4) |
| tick | tick a subtask | action | click its `[ ]` | `d` | field | `done PATH` | P2 | part | y | `undone PATH` unticks. Conflict: today `x` ticks in the tree; the prototype's `x` ticked too. `x` now deletes everywhere, as on today's board |
| mark | mark rows | action | `Ctrl+click` · `Shift+click` for a range | `Space` · `Shift+↓` · `Shift+↑` · `J` · `K` · `Ctrl+A` | field | `mark PATH` | P2 | no | - | `Space` toggles the cursor row; `J` `K` (`Shift+↓` `Shift+↑`) mark and move; `Ctrl+A` marks every row shown. A click that marks (and `mark PATH`) brings the cursor to the row. A key acts on the marked rows only when the cursor's own row is marked; on an unmarked row it acts on that row alone and the marks stay. Esc clears marks |
| batch | act on marked rows | action | right-click a marked row or card → any action · drag a marked row or card | any data key while rows are marked | field | `done PATH` | P2 | no | y | an action on a marked row — by key, by mouse, or by a command that names one — acts on every marked row. One undo step; the marks go. Any control aimed at a marked row counts (its `[ ]`, its hover `x`, a field in its task card); each action takes only the marked rows it applies to (`Shift+H` `Shift+L` pass over lines), and `d` is one done: it finishes the marked cards and ticks the marked lines |
| yank | yank (copy) rows | action | right-click → copy | `y` · `Ctrl+C` | field | `yank PATH` | P2 | no | - | also puts the rows on the clipboard as tree text (the `export --tree` format). On a marked row it yanks every marked row (a row inside a marked one rides with it), and the marks go. In a text field, or with text selected, `Ctrl+C` is the browser's own copy. What is yanked outlives an import or a restore |
| put | put yanked rows | action | right-click → paste here | `p` (after the cursor) · `P` (inside it) | field | `put DEST/` | P2 | no | y | copies land as yours (no claude mark, not on tonight, no time on them). On a folder, p puts tasks inside it. Clipboard text from elsewhere goes to inbox/ (paste-tree) |
| pivot | tree / board | action | click the tucked side | `v` | field | `pivot` | P2 | no | - | rows morph into cards and back; interruptible; nothing morphs under reduced motion. Below 900px there is one pane and it does nothing |
| find | find / grep | action | click find in the spine · click the prompt line | `/` | any | `grep WORD` | P2 | part | - | narrows the tree and the board to names and descriptions that hold the words. Conflict: today `!` means urgent in the palette; urgent is now `^`, `!` is due |
| palette | the palette | entry | click the prompt line | `Ctrl+K` | all | — | P2 | part | - | the same grammar as the prompt; `>` or a verb + space runs a command |
| prompt | the shell prompt | entry | click the prompt line | `:` | any | — | P2 | part | - | `:` (call: G4). Tab completes a path, ↑↓ recall |
| context-menu | the right-click menu | entry | right-click a row, a card or empty ground | `Shift+F10` · `ContextMenu` | field | — | P2 | no | - | lists every action for that row with its key |
| undo | undo | action | click `undo` on the prompt line | `Ctrl+Z` · `u` | any | `undo` | P2 | part | - | in a text field Ctrl+Z is the field's own undo. `u` works only with field focus, like every single key that changes data (call: G4). Both work with a sheet open, which stays open (a `dust` from the review comes back) |
| redo | redo | action | type `redo` on the prompt line, Enter | `Ctrl+Shift+Z` · `Ctrl+Y` | any | `redo` | P2 | part | - | the home: Ctrl+Shift+Z, Ctrl+Y, or `redo` on the prompt line; with a sheet open too |
| set-due | set or clear a due date | action | click the due column · drawer due field | `!` then type a date | field | `due PATH fri` | P2 | part | y | `due PATH -` clears. Dates: see Grammar |
| set-start | set or clear a start date | action | right-click → start · drawer START field | `z` then type a date | field | `defer PATH fri` | P2 | no | y | not on the board until that day; the row shows `waits till fri`. `defer PATH -` clears |
| set-urgent | toggle urgent | action | right-click → urgent · drawer `^` | `^` | field | `urgent PATH` | P2 | part | y | today: `urgent`, drawer flag |
| set-next | set the next action | action | drawer NEXT field | `>` then type | field | `next PATH "TEXT"` | P2 | part | y | today: drawer only |
| left-off | set the left-off note | action | drawer LEFT OFF field · answer `where did you get to?` | `<` then type | field | `leftoff PATH "TEXT"` | P2 | part | y | today: asked on close after ten minutes, kept |
| note | add a note to the trail | action | the note line at the foot of the task card (Enter or `add`) | `n` then type | field | `note PATH "TEXT"` | P2 | no | y | one line on the task's trail, as typed, 500 characters at most; an empty note is no note. It stays in the board: nothing is sent anywhere. It edits nothing, so it does not claim a row Claude wrote |
| link | add a link | action | drawer LINKS `+ add a link` | `@` then paste | field | `link PATH URL [LABEL]` | P2 | part | y | remove: `link-remove`, the next row |
| link-remove | remove a link | action | `x` on the link line in the card (on hover or focus) | `x` on a focused link line | drawer | `unlink PATH LINK` | P2 | no | y | LINK is the url or the label; a unique prefix will do. `figma: no such link` · `rep: which one? repo, report` when it cannot tell |
| set-body | write the description | action | drawer DESCRIPTION field | `;` then type | field | `body PATH "TEXT"` | P2 | part | y | opens the task card on that field; saved when you leave it |
| set-prompt | write or paste the saved prompt | action | drawer PROMPT field | `'` then type | field | `prompt PATH "TEXT"` | P2 | no | y | at most 20,000 characters; in Phase 3 Claude saves here through the connector |
| brief | copy the task as a brief | action | drawer HANDOFF → copy as brief | `B` | field | `brief PATH` | P2 | part | - | `brief -o PATH` downloads `.md`. Format unchanged (`src/model/brief.ts`) |
| cowork | open the task in Cowork | action | drawer → open in cowork | `C` | field | `cowork PATH` | P2 | no | - | copies the full brief and the grill-me text and opens a prefilled Cowork session; Jake presses send |
| copy-prompt | copy the saved prompt | action | drawer PROMPT → copy | `Y` | field | `prompt PATH` | P2 | no | - | the finished kickoff prompt, saved on the card |
| report | paste a report | action | drawer HANDOFF → paste report | `R` | field | `report PATH` | P2 | part | y | opens the sheet: paste the reply, untick what you don't want, apply. One undo step. The text is only ever read as ticks, new lines and a left-off note |
| clock | start / stop the session clock | action | drawer HANDOFF → start / stop | `s` | field | `clock PATH` | P2 | part | y | `clock stop` stops whichever runs. Runs on the row's card; a dot and the time show on its row and card. Stopping adds to `spent`. A board swap (import, restore) stops it and books it first; so does a delete that takes its task (or the task's folder), which says `clock off`, and undo brings the task back with its time |
| timesheet | time this month | action | cog → time · type `time` on the prompt line, Enter | `T` | any | `time [MONTH]` | P2 | part | - | `time nov`, `time 2026-11` for another month. Hours by folder from the session clock, beside all time. Opens the sheet |
| tonight | on / off Tonight | action | drag onto `tonight/` · drawer pennant | `t` | field | `tonight PATH` | P2 | part | y | three at most (a hard limit) |
| review | weekly review | action | cog → review · type `review` on the prompt line, Enter · `open` on the Sunday line | `W` | any | `review` | P2 | part | - | heading `what actually happened`. Enter on a line opens its task card; `dust` shelves a stuck or rotting one (reached with Tab; `j`/`k` move between lines) |
| paste-tree | paste a tree | action | right-click → paste a tree | `Ctrl+V` | any | `paste` | P2 | no | y | any indented list, checklist or `tree` output becomes a draft in `inbox/`, and the keys go to it; only ever names, nothing in it runs. `Ctrl+V` of your own yank (the clipboard still holds exactly what `y` put there) is a put after the cursor row, as `p`. `paste` and the menu read the clipboard; refused, `no clipboard access. press ctrl+v instead`. In a text field `Ctrl+V` is the field's own |
| file-draft | file a draft | action | drag the draft's head row onto a folder or `+ new folder` | `m` on the draft's head then pick | inbox | `mv inbox/NAME DEST/` | P2 | no | y | onto a folder its top lines become tasks; onto + new folder it becomes a folder named after the draft. Names stay as typed. `NAME` is the start of a draft's name (several: `which one?`), only when the path names no real row; `mv inbox/NAME /` is a new folder |
| discard-draft | discard a draft | action | `x` on the draft's head row | `x` | inbox | `rm inbox/NAME` | P2 | no | y | `draft dropped. undo`; the keys go to the next draft |
| open-report | open a waiting report | action | click the report's line in `inbox/` | `Enter` | inbox | `open inbox/NAME` | P2 | part | - | the report sheet on its task, the text already in; `apply` there (the `report` row) is one undo step, and takes the report off `inbox/` and off the PC helper; undo puts the report back in `inbox/`, redo applies it and takes it out again. With no task, or one that is gone, its words alone. `NAME` is the start of the task's name (or `no task`); several for one task: the oldest |
| dismiss-report | dismiss a waiting report | action | `x` on the report's line (on hover) · `dismiss` in its sheet | `x` | inbox | `rm inbox/NAME` | P2 | part | - | off `inbox/` and off the PC helper; no row changes, so it is not on the undo stack: `put it back` on the prompt line brings it back |
| open-note | read a note in full | action | click the note's line in `inbox/` | `Enter` | inbox | `open inbox/NAME` | P2 | part | - | a note written before there was an `inbox/`: its line is its first words. The sheet shows all of it, with `file` and `remove`. `NAME` is the start of its first line |
| file-line | file a note | action | drag the line onto a folder or task · `file` in its sheet | `m` then pick | inbox | `mv inbox/NAME DEST/` | P2 | part | y | onto a folder it becomes a task, onto a task a subtask. The first line is the name (cut at 80 characters), the rest the description, so every word is kept. The picker puts the row the note was about first |
| remove-note | remove a note | action | `x` on the note's line (on hover) · `remove` in its sheet | `x` | inbox | `rm inbox/NAME` | P2 | part | y | the keys go to the next line |
| more-notes | show every note | action | click `+ 12 more` under the notes | `+` | inbox | `open inbox/` | P2 | no | - | five notes show at most until then; the keys go to the sixth |
| take | yes to what Claude asks | action | `y` on its line in `inbox/` | `y` | inbox | `take NAME` | P3 | part | y | `NAME` is the start of its name: the task and the field (`take network map due`), or the folder; bare, the one the keys are on, else the only one; `take all` is one undo step. A tree lands as work agreed in chat does, so a change inside it to a field Jake filled still asks on its own line. Conflict: elsewhere `y` yanks |
| drop | no to what Claude asks | action | `n` on its line in `inbox/` | `n` | inbox | `drop NAME` | P3 | part | y | as `take`; the board is left as it was, and the same thing is not asked again. Undo takes that back too |
| export-tree | print the board as a tree | action | right-click a folder or task → copy as tree | `E` | any | `export --tree [PATH]` | P2 | no | - | copies the same format paste-tree reads. `E`: the cursor row. with no PATH: the working folder, or the whole board at ~ |
| export-file | export to a file | action | cog → export · type `export` on the prompt line, Enter | `Ctrl+S` | all | `export` | P2 | part | - | `vault-YYYY-MM-DD-HHMM.json`. The settings row says when you last did |
| import-file | import a file | action | cog → import · type `import` on the prompt line, Enter | `Ctrl+O` | all | `import` | P2 | part | y | VAULT export or SPECK save. Yours is snapshotted first; undo puts it back |
| snapshots | restore a snapshot | action | cog → snapshots · type `snapshots` on the prompt line, Enter | `S` | any | `snapshots` | P2 | part | y | the sheet lists them newest first; Enter restores the row, `restore N` the Nth. The board it replaces is snapshotted first |
| ls-a | show .dusted/ | action | click dusted in the spine | `a` | field | `ls -a` | P2 | no | - | from the prototype |
| ulimit | set the ACTIVE cap | action | click `n/3` on the ACTIVE head or rail slot | `=` then a number | field | `ulimit active 3` | P4 | no | y | `ulimit active 0` turns it off. The cap itself (3, a nudge) ships in P2. `=` (call: G4) |
| theme | night / day | action | — (Phase 4) | `I` | any | `theme night` | P4 | part | - | `theme day`, `theme auto`. `I` = invert (call: G4) |
| help | keys and man pages | action | click `?` in the spine · right-click → man | `?` | any | `man VERB` | P2 | part | - | `help` lists verbs; `man vault` is the whole sheet |
| settings | the short list | action | click the cog at the foot of the spine | `,` | any | `settings` | P2 | no | - | opens the sheet on export, import, snapshots, online, set up claude, wire, time, review. A list, never a settings app |
| since | while you were out | action | click `look` on the prompt line, after `claude: 6 added, 2 ticked` | `O` | any | `since` | P3 | no | - | opens the sheet: what Claude did since you last looked, under its folders, each `+` added, `~` changed, `x` ticked, `?` waits for a yes. Enter on a line opens its task, or its line in `inbox/`. Only what Claude signed; opening it, or leaving the board, is having seen it. With nothing new it lists the last lot. `O`: out |
| take-back | take one thing back | action | `take back` on its line in that sheet | `u` | sheet | `takeback NAME` | P3 | no | y | that one thing, and nothing done since: a new row goes, a tick or a lane goes back, a field goes back to what it said. Where you or Claude have been at the same thing since, it changes nothing and says why. `NAME` is the start of its words (`takeback network map due`). Claude is told no if it tries the same value again. On a line that waits, `y` and `n` answer it. Conflict: elsewhere `u` is undo, and here Ctrl+Z still is |
| take-back-all | take all of it back | action | `take back all 9` at the foot of that sheet | `U` | sheet | `takeback all` | P3 | no | y | one undo step, the newest first; what cannot go is left, and counted. What waits for a yes goes on waiting |
| online | the online board | action | cog → online · `sign in` or `look` on the prompt line when it needs you | `A` | any | `online` | P3 | no | - | opens the sheet: sign in with the passphrase, which board to keep the first time, the devices signed in (each with `end`), the earlier copies kept online (each with `restore`; yours goes to snapshots first), `sign out`. A site with no online board says so in one line. `A`: account |
| claude | set up Claude | action | cog → set up claude | `V` | any | `connect claude` | P3 | no | - | three steps with a copy button each, and `done` on each once the server has seen it: a Claude sign-in, then a change Claude made. Under them, when Claude was last heard from, `Disconnect`, and the lines to paste into Claude (project line, first sweep, nightly sweep). `V`: vault it. Bare `connect` works too |
| wire | the Wire / bridge switch | action | cog → wire, then the switch in the sheet | `w` | any | `wire on` | P2 | part | - | `wire off`, `wire status`. `w` opens the sheet; the switch is in it, never a bare toggle. It switches the PC helper's bridge; the online board is its own row (`online`). Both can be on: the online board wins, and the helper syncs through the browser |
| restore-mine | restore mine | action | click `restore mine` on the prompt line | `M` | notice | `restore mine` | P1 | no | y | after a merge or an adopted outside copy (G1). `M` (call: G4) |
| link-blocker | wait on another task | action | `Alt`+drag a task onto the task it waits on | `b` then pick the blocker | field | `ln PATH BLOCKER` | P4 | no | y | tree shows `->`; ticking the blocker wakes the waiter. `b` (call: G4) |
| log | the trail as a log | action | drawer TRAIL → show all | `e` | field | `log [PATH]` | P4 | part | - | `blame PATH` adds who (Jake or Claude) per line. `e` (call: G4) |
| receipt | print a receipt | action | right-click a folder → receipt | `$` | field | `receipt PATH [MONTH]` | P4 | no | - | plain text: what got done, hours, dates. `$` (call: G4) |

## Focus rules

Which keys act where:

1. **Field focus** (tree, board or drawer has focus; no text field is focused): single keys act on the cursor row, or on every marked row when any are marked.
2. **Directory vs board:** identical keys on identical rows; there is no toggle, only which side is open (clicking the tucked side, or `v`, swaps them). Only `h`/`l` differ (directory: fold and parent/child; board: cross lanes). Directory-only actions (indent, outdent, fold) with the board open print `tree only. v` and change nothing.
3. **Task card** (the drawer, which slides over the board from the right): a subtask on it is a row; keys act on the focused line. With focus on its head, keys act on its task, except the destroying keys: `x`, `Delete` and `Backspace` act only on a focused subtask or link line, never on the open task itself. Esc returns focus to the row in the directory or the card on the board.
4. **inbox:** on a waiting report's line, Enter (or a click) opens it and `x` dismisses it. A click on a draft's head, or Enter or Space on its name, puts the keys on the draft (never on the cursor row); on a draft's head, `x` discards and `m` files. On a note's line, Enter (or a click) opens it, `m` files it, `x` removes it, and `+` shows the notes past the fifth. The same on a line Claude asks about: `y` takes and `n` drops. Everywhere else `y` yanks and `n` adds a note.
5. **Text field:** only the field's keys. Enter commits. **Esc:** a long field (the task card's description and prompt) leaves keeping what was typed; a one-line field (the card's next, due, start, link and its name) and every directory field (rename, a new row, a field on a row) leave dropping it. Clicking away keeps what was typed in every field (a refused value is not written). Ctrl+Z is the field's own undo. Ctrl+K, Ctrl+S and Ctrl+O still work.
6. **Menu or sheet:** ↑↓ or `j`/`k` move, Enter picks, Esc closes; `x` also closes a sheet. A sheet's keys work with focus on the page too (after a click on the ground), and undo and redo (`Ctrl+Z`, `u`, `Ctrl+Shift+Z`, `Ctrl+Y`) work with a sheet open. In *while you were out*, `u` on a line takes it back and `U` takes back the lot; Ctrl+Z there is still undo. The one confirm starts on `n` and takes only a bare `y` or `n` (Ctrl+Y is redo, never yes).
7. **any:** `/`, `:`, `?`, `,`, `T`, `W`, `E`, `S`, `O`, `A`, `V`, `w` and `Ctrl+V` (paste a tree) work whenever no text field has focus. The single keys open things (find, the prompt, the sheets) or copy (`E`, the cursor row as a tree); `Ctrl+V` adds a draft to `inbox/` and is undoable. `u` (undo) is a field key.
8. **Esc** backs out one level: confirm or menu → text field → drawer or sheet → marks → find/filter → cursor.
9. A key that changes data never fires from a text field and never asks, except `rm -r` on a non-empty folder.
10. **A focused control keeps its own keys.** Enter and Space on a focused link or button (a spine icon, a link in the task card) do what that control does; they act on the cursor only from a directory row's name or a board card. `Tab` and `Shift+Tab` indent and outdent only while focus is inside the directory, and only when the cursor row can move; anywhere else, and when it cannot, they move focus.

## Grammar (the shell and the palette)

One grammar, one line: the prompt line along the bottom takes find (`/`), the prompt (`:` or a click) and the palette (`Ctrl+K`) alike. There is no separate search box or palette overlay. Claude's `vault_capture` lines use the same grammar.

### What a line is

```
>LINE  or  :LINE         always a command
VERB ARGS                a command (a known verb followed by a space; see below)
anything else            search words
```

- **A verb and a space** is a command when its dry run succeeds, or when its words match nothing. When the dry run fails and the words do match rows, the line stays a filter: `next steps`, `due diligence` keep filtering. `>` or `:` in front always forces the command.
- Plain words **search**. They never create on their own.
- Typing filters the directory and dims the cards that don't match, with matches marked. When search words match nothing, the line offers `+ touch HERE/WORDS`, spelled out; Enter runs exactly that line and Ctrl+Z takes it back. When anything matches, filtering is the default, never the create.
- The right end of the line always says what Enter will do before you press it; Esc clears.
- **One write path.** The shell parses a line and resolves its paths; a line that changes the board is then done by the same registry action as its key and mouse path (`src/home/commands.ts`), so it stamps the same trail line, clears the same claude mark, gets the same ACTIVE nudge and tonight limit, and prints the same words. `done` and `undone` never toggle (the `d` key does): a command that asks for what is already so prints `nothing changed.`.
- Three verbs take loose names (`mv <task> <lane>`, `done <task>`, `start <task>`); lanes complete from their first letter (`mv nav a`).
- Every line ends with an exit code on the prompt line: `0` done, `1` refused, `127` not a verb (call: G4).

### Paths

`folder/TASK/subtask`. Each segment is a case-insensitive prefix of a name, spaces and punctuation ignored; a unique prefix wins, an ambiguous one is refused with the candidates. `.` here, `..` up, `~` or `/` the top. A relative path that finds nothing under the working folder is tried from the top. Tab completes. (Unchanged from `src/model/shell.ts`.)

### Verbs

The home's verbs are `HOME_VERBS` in `src/model/shell.ts`; the table test holds every command in the table to that list.
`ls cd touch mkdir mv rm done undone st urgent rename open pwd help clear man start defer due next leftoff note link unlink tonight brief cowork body prompt fold unfold close pivot undo redo grep settings mark yank put paste export import snapshots restore online connect since takeback wire clock time review report take drop`. (`pivot` is the verb for the swap; there is no toggle to go with it.)
Later: `theme ulimit ln log blame receipt crontab` (P4).

- `mv PATH DEST/` — a destination ending in `/` is always a folder or task. A bare lane word (`pending rnd r&d active done dusted .dusted`) is a lane. `mv PATH .` outdents. `mv PATH --above ROW` reorders.
- `rm PATH` refuses a row with children (`has 4 inside. rm -r takes them too`); `rm -r` on a task doesn't ask; `rm -r` on a non-empty folder asks once.
- Claude's writes go through the same verbs, with two limits: Claude never renames or deletes Jake's rows, and a Claude `rm` moves the row to `.dusted/`.

### One-line capture

```
touch harbour/NETWORK MAP !fri ^urgent > redraw the hero
```

- `!DATE` sets the due date. `^urgent` (or a bare `^`) flags urgent. `> TEXT` sets the next action and runs to the end of the line, so it comes last. `!` and `^` may come in any order before it.
- The same sigils work in the tree's inline new row and in the palette's create row.
- **Dates:** `today`, `tmrw` (`tomorrow`), `mon`…`sun` (the next one; today's weekday means a week from today), `+3d`, `+2w`, `2026-12-05`. Short numeric dates (`5/12`, `12.05`) are refused — `not a date. try fri, tmrw, +3d, 2026-12-05` — because day-month and month-day collide (call: G4).

### Paste a tree / export --tree

What `paste` reads and `export --tree` prints: an indented list (tabs or spaces), `-`/`*`/numbered bullets, `[ ]`/`[x]` ticks, or `tree` output with box-drawing stems. Top level becomes tasks, deeper lines subtasks; a single top line ending in `/` names the folder. The parser is `src/model/draft.ts`; a draft keeps 500 lines; one line is not a tree. A draft waits in `inbox/` as a note (its id starts `draft-`, its text the draft as tree text), so the save file and the helper carry it as they carry any note.

## Calls (made in this file, for Jake to see)

Keys the plan left open: `g`/`G`, `i`, `N`, `o`, `r`, `1` `2` `3`, `D`, `T`, `st PATH next/prev`, `u`, `:`, `=`, `I`, `w`, `M`, `b`, `e`, `$`, `mv --above`, the exit codes, refusing short numeric dates, filing a line replacing the note hitch.
Conflicts resolved against today's keys: Enter opens (was rename in the tree), `o` adds a row (was open on the board), `x` deletes everywhere (was tick in the tree), `d` ticks and finishes (was `x`), urgent's sigil is `^` (the palette used `!`).
Slice 2 (10 Dec) built marks, batch, yank/put and the rest.
