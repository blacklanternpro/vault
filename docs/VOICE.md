# VAULT — the voice sheet

Every string VAULT shows, so every agent writes the same way. The rules they serve are in [`LAW.md`](LAW.md); the actions that produce these strings are in [`ACTIONS.md`](ACTIONS.md).

If you need a string that isn't here, write it by these rules and add its row in the same commit.

---

## 1. Principles

1. **Lower-case machine voice.** `saved 21:14`, not "Saved at 9:14 PM". Caps are for names (`SITE REDESIGN`, `ACTIVE`), never for sentences.
2. **Plain honesty about state.** Say what is true and measurable — the time, the count, the size, the rev. No reassurance ("All good!"), no hedging ("Something went wrong").
3. **Rationed irreverence.** At most **one** line with attitude on screen at a time. The canonical lines in §2 are the budget; don't add jokes.
4. **Never joke about lost or at-risk data.** Save failures, refused writes, conflicts, imports, restores, token problems: flat, exact, with the way out. No `gone.` flourish, no `not a thing.`, no wit.
5. **No exclamation marks. No emoji. No "AI" talk.** Claude's rows carry one `←`; a message that names Claude says `claude`, in mono. Never "AI", "assistant", "magic", "smart", "✨", "generated".
6. **Echo, then say.** A message about a change starts with the machine's echo of what ran (mono), then the short word: `rm SITE REDESIGN · gone. undo`.
7. **Counts, not prose.** `4 of 3`, `3 unpushed`, `9 lines`. Not "You have 4 tasks".
8. **Empty is `_`.** Never "Nothing here yet", never an apology, never a tutorial in an empty state.
9. **Short.** One line. If it needs two, the second is a link-word (`undo`, `show`, `restore mine`, `export now`).
10. **Actions inside messages are bare words** in the accent: `undo`, `show`, `open`, `restore mine`, `y` `n`. Not buttons that say "Click here".

**Where strings appear**

| Place | What goes there | Face |
| --- | --- | --- |
| prompt line | at its right end: the last thing that happened; shell output; exit code; what Enter will do | mono, white on the line; exit code quiet |
| row | inline marks and meta (`3d late`, `←`, `left to rot since 2 Oct`) | mono |
| lane head / rail slot | counts (`4/3`, `today 3`) | the board's sans on the board; mono elsewhere |
| notice | sticky, data-related, needs an answer (`not saved…`, `restore mine`) | sans, ink |
| sheet | settings, snapshots, wire, time, review, report, and man | heading mono, body sans |
| confirm | the one question (`rm -r`) | mono |
| menu | labels, each with its first key | mono |

The prompt line keeps one message at a time; a newer one replaces it. A message carrying `undo` stays until the next action or 8 s, whichever is later *(call: G4)*. A notice about data stays until answered; at the home it is the offer mark on the prompt line.

---

## 2. Canonical lines (from the plan — use exactly)

| id | String | When | Where |
| --- | --- | --- | --- |
| empty | `_` | an empty lane, folder count, Tonight slot, search with nothing | lane, row, slot |
| deleted | `gone. undo` | a task, subtask, empty folder, note, draft or batch is deleted | prompt line, after the echo |
| overdue | `3d late` | due date passed, not done (`1d late`, `12d late`) | row meta, card meta |
| active-full | `no. finish something.` | a card goes into ACTIVE past the cap; the head shows `4/3` in red | prompt line |
| unknown-command | `not a thing.` | the shell or palette gets a verb it doesn't know | prompt line, prompt output |
| rm-r | `this takes 14 things with it. sure?` | `rm -r` / Delete on a folder with things in it (14 = every row inside); with rows marked and a non-empty folder among them, every row that goes besides the marked top rows (one marked folder reads as the same delete unmarked) | the one confirm; answers `y` `n` |
| review-heading | `what actually happened` | the weekly review sheet | sheet heading |
| report-head | `report · NETWORK MAP` | the report sheet's title: the task it is for | sheet heading |
| report-rows | `tick wireframes` · `add QA pass` · `add QA pass, done` · `left off: nav labels half done` | the plan, one row per change, every row ticked to start | report sheet checklist |
| report-asides | `already there: a · b` (`left off: nav labels half done` when the note is already so) · `not applied: a · b` | report lines the task already has; every other line of the text, which is never run | report sheet, quiet |
| report-apply | `apply 3` (`apply` when none is ticked) | the count of ticked rows; one undo step | report sheet button |
| report-dismiss | `dismiss` | a report that was waiting in `inbox/`: it goes, and nothing on the board changes | report sheet button, after `apply` |
| report-placeholder | `## Report` / `- [x] subtask you finished` / `- [ ] something new` / `Left off: where you got to` | the empty report field | report sheet field |
| rot | `left to rot since 2 Oct` | a row untouched for four weeks | row, card meta, review |

`not a thing.` is only for an unknown verb. It is never used for a bad file, a bad paste or anything about data.

---

## 3. Full table — every message class

`Was` is what the old five-lane board said (it went on 22 Dec 2026), where it said anything: a record, not a string in use.

### 3.1 State (raw seams)

| id | Now | When | Where | Was |
| --- | --- | --- | --- | --- |
| saved | `saved 21:14` | after every save to this browser | the prompt line's right end (not built yet) | `saved · 2s ago` (`Saved.tsx`) |
| saving | `saving` | a write is in flight longer than 300 ms | the prompt line's right end (not built yet) | — |
| unpushed | `3 unpushed` | the Wire is on and local changes haven't reached it | the prompt line's right end, beside `saved` (Phase 3) | — |
| size | `184 KB` | always | the settings sheet, beside export, before `last-export` | — |
| last-export | `exported today` · `exported yesterday` · `exported 9 days ago` · `never exported` | always: when this browser last wrote the board to a file, by the local calendar; `never exported` in the late colour | the settings sheet, beside export: `184 KB · exported 9 days ago` | — |
| snapshot-count | `3` | always | the settings sheet, beside snapshots: how many are saved | — |
| wire-switch-state | `on` · `off` | always | the settings sheet, beside wire; the wire sheet's switch, drawn | — |
| rev | `rev 41` | Wire on | beside size (Phase 3) | — |
| done-today | `done today 3` | always (`_` at zero is wrong here: show `0`) | the tucked board's done slot; on the open board the done stack shows it as its `Today` group, and says it for a screen reader | `done today` (proto) |
| done-all | `112 all time` | board arrangement | under the chute | `N all time` (proto) |
| cap | `2/3` · `4/3` (red) | ACTIVE head and rail slot | lane head, rail | `2 of 3` (until 11 Dec) |
| free | `one slot free` · `2 slots free` · `3 slots free` (open board, one dashed slot) · `free` (tucked board, a slot each) | an open ACTIVE slot (fewer than three) | under ACTIVE's cards | `free` a slot (until 11 Dec) |
| waiting | `waits till fri` | a row with a start date later than today; it is off the board until then | row, card meta | — |
| loose-foot | `pulled out of its task` | the foot of a loose card (a subtask pulled onto the board); above its name, the path it came from, lower-case: `harbour/network map/` | card foot | — |
| card-progress | `2 of 5` · `no subtasks` | a card on the open board says its subtasks in words, bold, under its name; the seam under them draws the same thing, a segment a subtask | card | `2/5` in the card's foot (until 11 Dec; the tucked slim card still says `2/5`) |
| card-count | `2 / 4 · 50%` | the task card's SUBTASKS head, right, with a thin bar under it; nothing when there are no subtasks | task card | — |
| card-by | `←`, named `Claude wrote this` | Claude wrote the card and Jake has not touched it: after the folder's name in the card's foot | card foot | `claude` (until 22 Dec) |
| done-none | `nothing yet this week` | the done stack with no card finished since Monday | board, the done column | — |
| done-receipt | `finished` `Fri 09:40` · `due` `12 dec, 2d early` (`on time`, `1d late` in red; `no date`) · `clocked` `2h 40m` (`nothing`) · `subtasks` `4 of 4 ticked` (`none`) · the button `send back to pending` | the task card of a done card opens on it: a section labelled `done`, set like the metadata | task card, top | — |
| rm-rows | `this deletes 8 rows. sure?` | Delete with rows marked and a non-empty folder among them: 8 is every row that goes, the marked ones too (one marked folder alone asks as `rm-r` does) | the one confirm; answers `y` `n` | `this takes N things with it. sure?` for marked rows (until 11 Dec) |
| inbox-empty | `nothing waiting` (tucked, `nothing`) | `inbox/` is empty | `inbox/` | — |
| tonight-none | `nothing on tonight` (tucked, `nothing`) | no card on Tonight | `tonight/` | — |
| exit-code | `0` · `1` · `127` | after every shell or palette line (`127` = unknown verb) | prompt line, right edge, quiet *(call: G4)* | — |
| pulse | `▁▂▅▇▅▂` | fourteen days of ticks (Phase 4) | the spine (Phase 4) | — |

### 3.2 Edits (echo · word)

| id | Now | When | Where | Was |
| --- | --- | --- | --- | --- |
| delete | `rm SITE REDESIGN · gone. undo` | delete one row | prompt line | `Deleted “SITE REDESIGN” and 4 inside` + Undo |
| delete-inside | `rm -r SITE REDESIGN (+4) · gone. undo` | a task with subtasks | prompt line | same |
| delete-batch | `rm 6 rows · gone. undo` | marked rows | prompt line | — |
| delete-clock | `rm SITE REDESIGN · clock off · gone. undo` (`rm -r SITE REDESIGN (+4) · …`, `rm 6 rows · …` the same way) | a delete that takes the running clock's task, or its folder: the time is booked to the task first and the clock stops; undo brings the task back with its time | prompt line | — |
| note-delete | `rm note · gone. undo` | `x` on a note in `inbox/`, `remove` in its sheet, `rm inbox/NAME` | prompt line | `Note removed` + Undo |
| undo | `undone: rm SITE REDESIGN` | Ctrl+Z | prompt line | `Undone` |
| redo | `redone: rm SITE REDESIGN` | Ctrl+Shift+Z / Ctrl+Y | prompt line | `Redone` |
| nothing-to-undo | `nothing to undo.` | Ctrl+Z on an empty stack | prompt line | — |
| make | `mkdir harbour/` · `touch harbour/NETWORK MAP` | a row is created | prompt line | `made harbour/` · `created X in harbour/` |
| rename | `rename NAV → NAV RESTRUCTURE` | rename | prompt line | `renamed X → Y` |
| move | `mv NETWORK MAP → harbour/` | moved into a folder or task | prompt line | `moved X → Y` |
| move-above | `mv NETWORK MAP ↑ above HERO` | dropped above a row; `Alt+↑`; `mv PATH --above ROW` | prompt line | (proto) |
| move-below | `mv NETWORK MAP ↓ below HERO` | `Alt+↓` | prompt line | — |
| status | `NETWORK MAP → ACTIVE` | status set | prompt line | `X → ACTIVE` |
| done | `done. NETWORK MAP ↓` | into the chute | prompt line | (proto) |
| undone | `undone NETWORK MAP → PENDING` | `d` on a done row | prompt line | `undone X` |
| dust | `NETWORK MAP → .dusted/` | dusted | prompt line | (proto) |
| pull | `NETWORK MAP → R&D · own card now` | a subtask sent to a lane | prompt line | (proto: "pulled out as its own card") |
| tick | `[x] wireframes` · `[ ] wireframes` | tick / untick | prompt line | — |
| urgent | `^ NETWORK MAP` · `no ^ NETWORK MAP` | toggle urgent | prompt line | `X is urgent` / `no longer urgent` |
| due | `NETWORK MAP !fri` · `no due` | set / clear due | prompt line | — |
| start | `NETWORK MAP waits till fri` · `no wait` | set / clear the start date (`z`, `defer`) | prompt line | — |
| next | `NETWORK MAP > redraw the hero` · `NETWORK MAP next cleared` | next action set / cleared | prompt line | — |
| left-off | `NETWORK MAP left off set` · `NETWORK MAP left off cleared` | `<` / `leftoff` | prompt line | — |
| note | `NETWORK MAP noted` | `n` / `note` / the note line at the foot of the task card: the line goes on the task's trail as typed | prompt line | — |
| body | `NETWORK MAP body set` · `NETWORK MAP body cleared` | `;` / `body` | prompt line | — |
| prompt-saved | `NETWORK MAP prompt saved` · `NETWORK MAP prompt cleared` | `'` / `prompt PATH "TEXT"` | prompt line | — |
| link | `NETWORK MAP linked repo` | `@` / `link` | prompt line | — |
| unlink | `NETWORK MAP unlinked repo` | `x` on a link line in the task card / `unlink` | prompt line | — |
| fold | `folded harbour` · `unfolded harbour` | `fold` / `unfold` on the prompt line | prompt output | — |
| left-off-ask | `where did you get to?` | drawer closed after ten minutes open | drawer foot | `Where did you get to?` |
| tonight | `→ tonight 2/3` · `off tonight 1/3` | put on / taken off Tonight | prompt line | — |
| tonight-full | `tonight holds three. drop one first.` | a fourth onto Tonight (a hard limit, unlike ACTIVE) | prompt line | `Tonight holds three. Finish or drop one first.` |
| filter-cleared | `cleared p:homepage to show it` | a new row would be hidden by a filter | prompt line | `Cleared the project filter so you can see the new task` |
| batch | `r&d · 4 rows · undo` | an action ran on marked rows (one row changed: that row's own words) | prompt line | — |
| yank | `yanked 1 row` · `yanked 5 rows` | `y` / `Ctrl+C` / right-click → copy / `yank PATH` (on a marked row: the marked rows, a row inside a marked one counted once) | prompt line | — |
| put | `put 1 row → harbour/` · `put 5 rows → harbour/` | `p` / `P` / right-click → paste here / `put DEST/`: the top rows put, and the folder or row they went into (`~` for the top) | prompt line | — |
| nothing-yanked | `nothing yanked.` | `put DEST/` before anything was yanked (`p` and paste here wait for a yank) | prompt line, prompt line hint | — |
| ulimit | `ulimit active 3` · `ulimit active 0 · no cap` | `ulimit` | prompt line | — |
| theme | `night.` · `day.` · `theme follows the system` | `I` / `theme` | prompt line | — |

### 3.3 Shell and palette

| id | Now | When | Where | Was |
| --- | --- | --- | --- | --- |
| unknown | `frob: not a thing.` | unknown verb | prompt output | `unknown command "frob"; try help` |
| no-path | `wiref: no such row` | a path segment matches nothing | prompt output | `no such path: wiref` |
| ambiguous | `si: which one? SITE REDESIGN, SIGNAGE` | a prefix matches several | prompt output | `ambiguous "si": …` |
| which-one | `which one? NAV LABELS, NAV RESTRUCTURE` · `which one? site, sales` | a loose name (`mv na a`) matches several cards; `inbox/NAME` (`rm inbox/s`) the start of several lines' names | prompt output | — |
| which-folder | `which folder? cd into one first.` | a put with no row and no folder in scope (a new task with none goes to `unsorted/`) | prompt line | — |
| tree-only | `tree only. v` | a tree-only action (indent, outdent, fold) on the board | prompt line | — |
| not-a-link | `not a link. http or https only.` | `@` / `link` with anything but http(s) | prompt line, prompt output | — |
| no-link | `figma: no such link` · `rep: which one? repo, report` | `unlink` with a word that matches no link, or several | prompt line, prompt output | — |
| needs-name | `needs a name.` | a capture line with sigils and no name | prompt line, prompt output | — |
| no-manual | `no manual for frob.` | `man` with an unknown verb | prompt output | — |
| grep-what | `grep what? grep WORD` | `grep` alone | prompt output | — |
| quote-text | `next path "TEXT" — quote the text` | `next`, `leftoff`, `body` with an unquoted multi-word name and no text | prompt output | — |
| not-a-row | `homepage/ is a project; due takes a task or subtask` · `wireframes is a line inside a task; tonight takes a task` | a verb given the wrong kind of row (`cowork` too) | prompt output | — |
| not-siblings | `NAV LABELS cannot go above itself` · `NAV LABELS and HERO are not siblings. mv it there first` · `NAV LABELS is already above HERO` | `mv --above` that can't or needn't | prompt output | — |
| lane-end | `nothing after DONE` · `nothing before PENDING` · `OLD PAGE is dusted; give st a lane` | `st PATH next` / `prev` past the ends | prompt output | — |
| top | `that is the top; give a row to mark` · `that is the top; give a row to yank` · `that is the top; give a folder or row to put into` · `that is the top; give something to move` · `that is the top; give a task or subtask` | a path that names the top (`~`, `/`) where a verb wants a row (`mark`, `yank`, `put`, `mv`, `done`, `rm`, `rename`, `open`…) | prompt output | — |
| usage-home | `due path DATE — or due path - to clear` · `link path URL [LABEL]` · `prompt path "TEXT" — or prompt path to copy it` · `restore N — or restore mine` · `mark path` · `yank path` · `put dest/` · `clock path — or clock stop` | a home verb with missing arguments (`put` with more than one destination too) | prompt output | — |
| no-words | `import takes no words` · `export takes no words` · `settings takes no words` · `snapshots takes no words` · `paste takes no words` | a home verb that takes nothing (`export` but `export --tree PATH`, `import`, `settings`, `snapshots`, `paste`) given words; when the words match rows the line stays a search instead | prompt output, prompt line hint | — |
| filter-hits | `4 match · esc clears` | words on the prompt line match rows | prompt line hint | — |
| marked | `3 marked · esc clears` | rows are marked (`Space`, `J`, `K`, `Ctrl+A`, Ctrl+click, `mark PATH`) | prompt line, its own mark left of the hint (`data-testid="marks"`) | — |
| no-match | `no match.` | a folder's name and a slash with no task after it, matching no row (any other words that match nothing are the line that makes them, `preview`) | prompt line hint | — |
| preview | `⏎ touch harbour/NETWORK MAP` · `⏎ touch unsorted/CALL THE BANK` (words that match nothing with no folder in scope; `harbour/ NETWORK MAP` names one) · `⏎ NETWORK MAP → ACTIVE` | the line Enter will run, and what it will print | prompt line hint | — |
| undo-preview | `⏎ undo` · `nothing to undo.` | a bare `undo` on the prompt line, by the undo stack alone (it never names the change: the stack may have moved on) | prompt line hint | — |
| redo-preview | `⏎ redo` · `nothing to redo.` | a bare `redo` on the prompt line | prompt line hint | — |
| completions | `ledger/  vault/` | Tab when several children fit and nothing more can be filled | prompt line hint | — |
| needs-r | `SITE REDESIGN has 4 inside. rm -r takes them too` | `rm` on a row with children | prompt output | `X has 4 children; use rm -r` |
| into-itself | `can't move SITE REDESIGN into itself` | mv into own subtree | prompt output | `cannot move X into itself` |
| already | `NETWORK MAP is already in harbour/` | mv to where it is | prompt output | same idea |
| no-change | `nothing changed.` | a command that asks for what is already so (`done` on a done task, `start` on an ACTIVE one, the same name again) | prompt line, prompt line hint | — |
| usage | `usage: mv path dest/` | a verb with missing arguments | prompt output | `mv path dest/ — or …` |
| bad-date | `!13.05: not a date. try fri, tmrw, +3d, 2026-12-05` | capture or `due` can't read a date | prompt output | — |
| bad-lane | `which lane? pending, rnd, active, done, dusted` · `which lane? done, dusted` | `st` with no or bad lane; `mv PATH d` (a prefix of two lanes that names no row) | prompt output | same |
| create-row | `+ touch harbour/NETWORK MAP` | palette words match nothing | palette's only row | — |
| search-count | `4 rows` | palette words match | palette, right | `N tasks` |
| man | see §5 | `man VERB`, `?` | sheet | `Keyboard shortcuts` sheet |

### 3.4 Arrivals: pushes, drafts, inbox, receipts

| id | Now | When | Where |
| --- | --- | --- | --- |
| since-claude | `claude: 6 added, 3 changed, 2 ticked, 1 waiting` (only the ones there are) and `look` | something Claude did reached this browser: on opening, on coming back to the tab, or while you watch. Once: not looked at, it is not said again | prompt line |
| since-sheet | `While you were out` · a folder `harbour/ 3` · `+ PRESS KIT · 4 subtasks` · `+ NETWORK MAP · legend` · `~ NETWORK MAP · next call petra` · `~ SALES DECK · active` · `~ SALES DECK · note: they want it blue` · `x NETWORK MAP · motion pass` · `? NETWORK MAP · due 24 dec → 30 jan` · `? ALT TEXT · 2 rows` · the time `23:12` (`21 dec 23:12` when it was another day) · `take back` · `take it` `leave it` · `take back all 9` | what Claude did, by folder, oldest first. The signs are blue, being Claude's; a screen reader hears `added`, `changed`, `ticked`, `waits for your yes` | the sheet |
| take-back | `took back: NETWORK MAP · due 30 jan · undo` · `took back 8 · undo` · `took back 7 · left 1: you have worked on it since · undo` · `… left 3: each says why when you take it back alone` | `u`, `U`, `takeback` | prompt line |
| take-back-no | `not taken back: you have worked on it since` · `… claude did more to it since. take that back first` · `… it says something else now` · `… what it said before is only in snapshots` · `… it is not there any more` · `… it waits for your yes: y or n` · `nothing to take back.` · `nothing of claude’s by that name.` · `which one? …` · `takeback NAME — or takeback all` | it cannot be done cleanly, so nothing changed | prompt line |
| claude-marker | `←`, named `Claude wrote this` (the same words on hover) | a row Claude wrote and Jake hasn't touched | row end; after the folder on a card (`card-by`); after the name and each subtask in the task card |
| push-landed | `← claude pushed 4 rows → harbour/` | an asked write lands (rows type in) | prompt line |
| receipt | `→ harbour/ · NETWORK MAP · 4 subtasks · due Fri` · `→ harbour/ · NETWORK MAP · 2 subtasks added · due waits for your yes` · `→ harbour/ · OLD SITE (done) · reopening waits for your yes` · `→ harbour/ · PRESS KIT +2 more · 1 new task · 3 changes wait for your yes` · `→ harbour/ · NETWORK MAP · due already turned down` · `→ harbour/ · PRESS KIT · nothing new` · `→ harbour/ · LAUNCH · 1 ticked · not ticked: hero copy` | what "vault it" answers in the chat: what changed, then what waits, then what Jake said no to before, then finished lines that name no subtask for sure (`src/model/verbs.ts`). More than two tasks: the first and how many more. A finished task says so in brackets | Claude's reply |
| receipt-waits | `→ inbox/ · harbour/ · ALT TEXT · 2 subtasks · waits for your yes` · `… · waits for your yes · 1 already turned down` · `→ inbox/ · harbour/ · ALT TEXT · already turned down` | Claude pushed something nobody asked for: none of it is on the board | Claude's reply |
| receipt-tidy | `→ harbour/ · 3 dusted` · `→ harbour/ · nothing to dust` | he asked Claude to tidy a folder | Claude's reply |
| ask | `NETWORK MAP · due 24 dec → 30 jan` · `NETWORK MAP · next call petra → none` · `OLD SITE · done → active` | Claude wants to change a field Jake filled, clear it, or reopen something finished. A long text shows its first 40 characters, and more under the line while the keys are on it | `inbox/` row, `y` `n` on hover or focus |
| proposal | `harbour/ · 5 rows`, its lines under it: `ALT TEXT · r&d · due 25 dec`, `[ ] home` | a tree Claude noticed unprompted waits whole: the folder it is for, the rows it would make | `inbox/` row, `y` `n` |
| field-words | `due` · `start` · `next` · `description` · `prompt` · `left off` · `reopening` | the field a change is about | receipts, `inbox/` rows, the names `take` and `drop` go by |
| take | `took it: NETWORK MAP · due 30 jan · undo` · `took it: harbour/ · 5 rows · undo` | `y` on what waits, `take NAME` | prompt line |
| drop-proposal | `dropped. undo` · `dropped 3. undo` | `n` on what waits, `drop NAME`; `drop all` | prompt line |
| take-all | `took 5. undo` | `take all` | prompt line |
| nothing-waiting | `nothing waiting.` · `nothing waiting by that name.` · `which one? NETWORK MAP due, NETWORK MAP next` | `take` or `drop` with nothing there, no such name, or several that start so | prompt output |
| pasted | `pasted a tree → inbox/ · 9 lines` · `pasted a tree → inbox/ · 1 line` | Ctrl+V of a tree (not your own yank, which is a put), `paste` on the prompt line, right-click → paste a tree: the lines the draft holds | prompt line |
| pasted-cut | `pasted a tree → inbox/ · 500 lines · 1500 cut` | a paste past 500 lines: the draft keeps the first 500 and says how many it left off | prompt line |
| no-paste | `no clipboard access. press ctrl+v instead` | `paste` on the prompt line, or right-click → paste a tree, when the browser will not give the clipboard | prompt line |
| draft-pushed | `← claude pushed a draft → inbox/ · 9 lines` | `vault_push` to an unknown place, or a paste from a chat | prompt line |
| filed | `filed 9 rows → harbour/ · undo` | a draft dragged or `m`'d onto a folder, or `mv inbox/NAME DEST/`; onto `+ new folder`, the new folder's name (`filed 3 rows → site/ · undo`), the rows its lines made; a note, `filed 1 row → harbour/ · undo` | prompt line |
| draft-dropped | `draft dropped. undo` | `x` / discard on a draft, `rm inbox/NAME` | prompt line |
| not-a-tree | `can't read that as a tree. nothing changed.` | paste that isn't a list | prompt line |
| draft-meta | `3 tasks · 9 lines · drag onto a folder` · `1 task · 1 line · drag onto a folder` | a draft's head row: its top lines (tasks) and all its lines | `inbox/` |
| draft-more | `… 492 more` | under a draft's head, after its first eight lines | `inbox/` |
| untitled | `untitled` | the name of a pasted tree with no one top line `name/` holding the rest: its head `untitled/`, the filing picker's `+ new folder untitled/`, and the folder it becomes there | `inbox/`, the filing picker, the directory |
| report-applied | `report: 2 ticked, 1 added · undo` | a report applied | prompt line (keeps `report.ts` summary) |
| report-empty | `report: nothing to apply` | a report that matched nothing | prompt line |
| report-line | `report · NETWORK MAP · 2h` · `report · no task · 3d` (`now`, `4m`, `2h`, `3d`; tucked, no age) | a report an agent left waits: the task it is for, or none (it named no task, or that task is gone), and how long ago | `inbox/` |
| report-dismissed | `report dismissed. put it back` | `x` on its line, `dismiss` in its sheet, `rm inbox/NAME`. `put it back` is the way back: no row changed, so undo is not | prompt line |
| note-line | `note · call the printer about proofs` · `note · call petra · NETWORK MAP` | a note Jake wrote before there was an `inbox/`: its first line (cut at 80 characters with `…`), and the row it was about | `inbox/`, below drafts |
| notes-more | `+ 12 more` | more than five notes: the rest are counted | under the notes in `inbox/` |
| note-place | `a note goes into a folder or a task` | `mv inbox/NAME /` on a note | prompt line |
| trail-note | `created from a note of 09.09.26` · `added “call petra” from a note of 09.09.26` (no date: `from a note`) | a note was filed: the task's own trail, or its task's | the trail |
| report-gone | `that report is no longer waiting.` | it was applied or dismissed in another tab while its sheet stood open here (the sheet closes), or just before the press | prompt line |

### 3.5 Sync: the local bridge (Phase 1) and the Wire (Phase 3) — data: plain, no jokes

**Phase 1 — the local bridge (what ships now, G1 + G3).** The bridge can't tell who wrote a change, so every string names `vault-agent`, never `claude`, and an outside copy that isn't merged goes to **snapshots**, not `inbox/`. These are the strings in `src/model/sync.ts` (`adoptMessage`), `src/session/useBridge.ts` and `agent/src/http.ts`; keep them in step.

| id | Now | When | Where | Was |
| --- | --- | --- | --- | --- |
| bridge-on | `bridge on · localhost:7331` | the local helper answers | prompt line; the wire sheet's state line | `Agent bridge connected` |
| bridge-offline | `bridge offline · working locally` | the local helper stopped answering | prompt line; the wire sheet's state line | `Agent bridge isn't answering; working locally` |
| bridge-refused | `bridge refused this address. start it with --origin http://localhost:5199` (the address this page is open at) | the helper answers, but was not started for this address | notice; the wire sheet's state line; `wire status` | `bridge offline · working locally` |
| bridge-off | `bridge off · local only` | the bridge is switched off (`wire off`, the switch) | prompt line; the wire sheet's state line | — |
| bridge-connecting | `bridge connecting · localhost:7331` | switched on, not answered yet | the prompt line (`wire on`, the switch; brought up to date once the bridge answers or doesn't); the wire sheet's state line; `wire status` | — |
| token-state | `token saved` · `no token. run vault-agent token (or serve) for the link` | whether a token is saved, never the token | the wire sheet, under the state line; `wire status` | — |
| wire-status | `bridge on · localhost:7331 · token saved` (the state line, then the token line) | `wire status` | prompt line | — |
| usage-wire | `wire on — or wire off, wire status` | `wire` with words it does not take | prompt output | — |
| nothing-to-restore | `nothing to restore.` | `restore mine` or `M` with no `restore mine` standing on the prompt line | prompt line | — |
| token-saved | `bridge token saved` · `bridge token saved. press w to turn the bridge on` | the app read `#bridge-token=` from the link | prompt line | — |
| token-missing | `bridge refused: no token. run vault-agent token (or serve) for the link` | 401 with no stored token | notice | — |
| token-wrong | `bridge refused: wrong token. run vault-agent token (or serve) for the link` | 401 with a stored token | notice | — |
| agent-old | `bridge refused: vault-agent is older than this page. restart it from the latest code` | `/health` names an older board format, or none | notice | — |
| token-server | `missing or wrong bridge token. Run vault-agent token on this PC and open the link it prints …` | the helper's own 401 body (for scripts and curl, not the app) | HTTP response | — |
| merged | `merged 3 changes from vault-agent (rev 41) · restore mine` | both sides changed, and the merge needed no choice | the prompt line, its own mark; stays until answered or the board changes | `An agent changed the board first; took their version` |
| merged-back | `merged 3 changes from vault-agent (rev 41) · 1 you deleted came back · restore mine` | the merge kept a row you deleted because the agent changed it | the prompt line, its own mark; stays until answered or the board changes | — |
| conflict | `you and vault-agent both changed NETWORK MAP. kept yours; theirs is in snapshots · restore mine` (`… and 2 more` when several) | the same field changed on both sides; yours wins, theirs is snapshotted | the prompt line, its own mark; stays until answered or the board changes | — |
| took-theirs | `took vault-agent's copy (rev 41). yours is in snapshots · restore mine` | you changed nothing locally since the last agreed copy (or, on first contact, this tab had nothing saved), so theirs is taken whole after a snapshot | the prompt line, its own mark; stays until answered or the board changes | — |
| restored-mine | `restored yours (21:12). theirs is in snapshots` | `restore mine` | prompt line | — |
| undid-adoption | `undid vault-agent's change · redo` | an undo that crosses an adopted outside copy (G1, landing) | the prompt line, its own mark; stays until answered or the board changes | — |
| stale-refused | `write refused: rev 41 is newer. merging` | a 409 from a versioned write | prompt line, transient | — |

The app strings say `token (or serve)` because both `vault-agent token` and `vault-agent serve` print the link that hands the app its token. *(The app's current text names only `serve`; G1/G3 should align it to the strings above.)*

**The online board** (`src/home/onlineWords.ts`, `src/session/useOnline.ts`). It never says who wrote: a change can be Claude's or Jake's own from another device, so the strings name `the online board`. What Claude did is told apart, by name, in *while you were out*. Quiet by rule: a copy that comes in without a clash says nothing of its own.

| id | Now | When | Where | Was |
| --- | --- | --- | --- | --- |
| online-state | `off` · `connecting` · `on · saved 21:14` (`on · saved 21:14 14 Nov` when it was another day) · `offline · 3 changes waiting` (`1 change waiting`, `nothing waiting`) · `which board?` · `signed out · 3 changes waiting` · `missing · yours is safe here` · `damaged · yours is safe here` · `too big · 3 changes waiting` · `reload the page · 3 changes waiting` · `page is newer · nothing waiting` · `no answer · 3 changes waiting` | always; a change is a row or a note | the settings sheet, beside online; the head of the online sheet | `wire on · synced 21:14`, `wire offline · 3 unpushed` (never built) |
| online-none | `no online board is set up for this site.` | the site has none: this one line and nothing else | the online sheet, Set up Claude | — |
| online-intro | `one board on every device, and Claude can add to it. this browser keeps its own copy and works offline.` | not signed in | the online sheet, quiet | — |
| online-signin | the field `passphrase`, the button `sign in` (`connect this browser` when its sign-in still stands) · `wrong passphrase.` · `too many wrong. locked for 15 min.` · `offline. signing in needs a connection.` · `the online board gives no answer. try again in a minute.` | signing in | the online sheet, under the field in the late colour | — |
| online-choice | `this browser: 31 rows · saved 21:14` (`this browser: only the sample board`) · `online: 42 rows · saved 20:02` (`online: nothing yet`) · `put this board online` · `take the online board` · `start with an empty board` · `the one you do not take goes to snapshots.` · `the online board changed while you were reading. look again.` | the first connection of a browser | the online sheet | — |
| online-chosen | `this board is online · 31 rows` · `took the online board · 42 rows. yours is in snapshots` · `an empty board is online` | the question is answered | prompt line | — |
| online-stands | `the online board is missing. yours is safe here` `look` · `the online board is damaged. yours is safe here` `look` · `online: this sign-in has ended. sign in again to sync` `sign in` · `this page is older than the online board. reload it` `reload` · `too big to go online: over 4 MB. working locally` `look` | from when it is found until it is cured; losing the connection cures nothing. A receipt shows over it for 8 s, then it is back; typing has the line to itself; it is not shown beside the open online sheet, which says the same. One thing stands at a time: a held save, then this, then the offer. A save this browser refused (`save-failed`) is not covered again | prompt line, where the last message is, late-red, with its word; read out once | `wire: logged out. log in to sync` (never built) |
| online-trouble | `offline · working locally` · `this page is newer than the online board. working locally, trying again` · `the online board isn't answering. working locally` · `no online board is set up for this site. working locally` · `online again` | it passes by itself, so it is said once, when it starts; `online again` when it is over | prompt line | — |
| online-help | `this sign-in has ended. sign in again and what waits goes online.` · `the online board is gone. put this one back, or an earlier copy.` · `the online board cannot be read. put this one back, or an earlier copy.` · `a board online can be 4 MB. export this one, then delete what you no longer need.` · `the online board is on a newer version. reload, and what waits goes online.` · `the online board is on an older version. it tries again by itself.` · `the online board gives no answer. it tries again by itself.` · `changes wait here and go online when you are back.` | under the state, while it lasts | the online sheet, quiet | — |
| online-repair | `put this board back online` · `this board is back online · 33 rows` | the online board is missing or damaged, and this browser has it | the online sheet · prompt line | — |
| online-clash | `you and the online board both changed NETWORK MAP. kept yours; theirs is in snapshots` (`… and 2 more`) · `merged 3 changes from the online board (rev 41) · 1 you deleted came back` | the same field changed here and online, or a deleted row was changed online | prompt line, the offer mark, with `look` (opens snapshots) | `you and claude both changed …; theirs is in inbox/` (never built) |
| online-restored | `the online board went back to an earlier copy. yours is in snapshots` | a kept copy was put back, here or on another device | prompt line, the offer mark, with `look` | — |
| online-undid | `undid what came from online · redo` | an undo that steps back over it | prompt line, the offer mark | — |
| online-out | `signed out. this browser keeps its board` | `sign out` | prompt line | — |
| online-devices | `signed in 3` · `Chrome on Windows` `this browser` `sign out` · `Claude (claude.ai)` `since 21:14 14 Nov` `end` · `new sign-ins are locked until 21:30` `unlock` | signed in | the online sheet | — |
| online-copies | `earlier copies 12` · `21:14 14 Nov` `restore` · `a copy goes back for every device. yours goes to snapshots first.` | signed in | the online sheet | — |
| claude-setup | `Set up Claude` · `Once, then say “vault it” in any chat, phone or computer.` · `1 Add the connector` `Paste this address into Claude, under Connectors.` `copy the address` · `2 Sign in once` `With your VAULT passphrase, on VAULT’s own page. If Claude does not ask, say “vault status” to it.` `copy “vault status”` · `3 Try it` `Say “vault it” in a chat. The receipt comes back in one line.` `copy a test line` · `done` · `copied` · `not copied` | the steps a person follows by hand, so they are ordinary sentences in the sans, from the mock | Set up Claude | — |
| claude-heard | `Last heard from Claude 4 minutes ago` (`just now`) · `Not heard from Claude yet` · `Disconnect` · `sign in here too, to see what is done.` · `offline, so what is done cannot be told.` · `this browser is not on the online board yet. see online, in settings.` | under the steps; heard: its last change to the board, or its last sign-in or renewal of one | Set up Claude | — |
| claude-lines | `more lines for Claude` · `project line` · `first sweep` · `nightly sweep` · `copy` | what each copies is in `CLAUDE_LINES`; both sweeps say `agreed: false`, so what they bring waits for a yes | Set up Claude | — |

**The sign-in page** (`wire/page.ts`, served at `/authorize` when Claude connects).

| id | Now | When | Where | Was |
| --- | --- | --- | --- | --- |
| signin-head | `connect Claude (claude.ai)` · `connect localhost` · `it will read and write your board. you go back to claude.ai.` | Claude asks to connect; a client that registered itself goes by the host it sends you back to, never by the name it gives | the page | — |
| signin-claude | `go on only if you just pressed connect in Claude. a link from anyone else connects them, not you.` | the way back is Claude's own | the page | — |
| signin-loopback | `this sends you back to a program on this computer. go on only if you started it.` | the way back is a loopback address (Claude Code) | the page | — |
| signin-wrong | `wrong passphrase.` | a wrong one | under the field | — |
| signin-locked | `too many wrong. locked for 15 min.` | five wrong in 15 minutes, and any try until the lock ends; also for 15 minutes after a damaged sign-in file was put aside | under the field | — |
| signin-expired | `this sign-in page expired. go back to Claude and press connect again.` | the page was open over 10 minutes | the page, under `not connected.` | — |
| signin-down | `the sign-in state could not be read or written, so nobody can sign in. try again in a minute.` | the store cannot be reached | the page, under `not connected.` | — |
| not-set-up | `not set up` | a setting is missing or too short | every connector route, 503; `GET /api/session` says `setUp: false` instead | — |

**What the board API answers** (`wire/api.ts`, the `error` in its JSON). For the app to act on; what Jake reads is written where the app shows it.

| id | Now | When | Where | Was |
| --- | --- | --- | --- | --- |
| api-lost | `the online board is missing` · `the online board is damaged` | the stored board is gone, older than the browser's, or unreadable | 410, with the newest kept copy | — |
| api-newer | `the online board is newer` | someone saved since | 409, with their copy | — |
| api-old-page | `this page is older than the online board. reload it` · `this page is newer than the online board. try again in a minute` | the page and the server are on different board formats | 422 | — |
| api-copy-damaged | `that copy is damaged` · `no such copy` | a kept copy cannot be opened or put back | 422 · 404 | — |
| api-too-big | `the board is over 4 MB` | a save over the limit | 413 | — |
| api-refused | `not signed in` · `not from here` · `unavailable` | no cookie, or its sign-in ended; a write from another site; the store cannot be reached | 401 · 403 · 503 | — |

### 3.6 Files, snapshots, errors (data: plain, no jokes)

| id | Now | When | Where | Was |
| --- | --- | --- | --- | --- |
| save-failed | `not saved: this browser refused the write. export now` | `localStorage` write failed | notice, sticky | `VAULT couldn't save your last change to this browser.` |
| snapshots-trimmed | `snapshots trimmed to fit. export now` | a save had to drop snapshots to make room; once per visit | the prompt line, late-red | — |
| unreadable | `the saved board couldn't be read. set aside as vault:unreadable:…; loaded the 21:04 snapshot` | load found a broken save | notice, sticky | — |
| held-save | `not saving: the saved board couldn't be read or set aside. export first` · `save over it` | the unreadable save could not be set aside (storage full), so saving waits for a yes | the prompt line, left of the hint: its own mark, late-red, that no other message replaces, until `save over it` | — |
| exported | `wrote vault-2026-11-18-2114.json · 184 KB` | export | prompt line | `Exported vault-….json` |
| imported | `read board.json · 212 rows · undo puts yours back` | import | prompt line | `Imported N items from file` |
| import-bad | `board.json isn't a VAULT export or a SPECK save. nothing changed.` | import of a bad file | prompt line | `That file isn't a VAULT export or an old SPECK save.` |
| snapshot-restored | `restored the 21:04 14 Nov snapshot · undo puts the newer one back` | snapshot restore | prompt line | `Restored the snapshot from …` |
| snapshots-head | `snapshots · last 10 · daily · weekly` | the snapshot list | sheet heading | `Restore a snapshot` |
| snapshot-row | `2  21:04 14 Nov · 212 rows` (two spaces after the place, drawn as two non-breaking spaces) | each row of the snapshot list: its place, when, how many rows (the sheet draws the count on the right; the stamp is local 24-hour with the month spelled out) | sheet row | — |
| no-snapshot | `no snapshot 9. snapshots lists them` · `no snapshot 21:04 14 Nov. snapshots lists them` | `restore N` past the list, or `0`; a sheet row whose snapshot has since gone | prompt line | — |
| tree-copied | `copied the tree · 42 lines` · `copied the tree · 1 line` | `export --tree [PATH]` / `E` / right-click a folder or task → copy as tree | prompt line | — |
| brief-copied | `brief copied · 24 lines` | `B` / copy as brief / `brief PATH` | prompt line | `Brief copied (24 lines)` |
| cowork | `copied. opening cowork. you press send.` | `C` / open in cowork / `cowork PATH` | prompt line | — |
| cowork-long | `copied. long card: paste it in cowork, then send.` | the same, when the brief is too long for a link | prompt line | — |
| prompt-copied | `prompt copied.` | `Y` / drawer PROMPT → copy / `prompt PATH` | prompt line | — |
| no-prompt | `no prompt yet.` | copying a prompt that was never saved | prompt line | — |
| brief-written | `wrote site-redesign-brief.md` | brief download | prompt line | `Downloaded …` |
| no-clipboard | `no clipboard access. download .md instead` | clipboard refused | prompt line | `Couldn't reach the clipboard` |
| not-copied | `not copied: this browser refused the clipboard.` | the home: a brief, a prompt, the Cowork text or a yank's tree text the clipboard refused (Cowork still opens; the yanked rows are still held for `p`) | prompt line | — |
| clock-on | `clock on SITE REDESIGN` | session start (`s`, `clock PATH`, the task card's `start clock`); started on another task while one runs, that one is booked first | prompt line | `Session started on X` |
| clock-off | `+1h 02m → SITE REDESIGN · undo` | session stop, the time booked to the task's `spent` | prompt line | `1h 02m logged to X` |
| clock-short | `clock off` | a stop under half a second, or on a task that has gone: nothing booked | prompt line | `Session stopped` |
| clock-none | `no clock running.` | `clock stop` with no clock running | prompt line, prompt line hint | — |
| clock-running | `0:42:10` beside a dot (6px, active green) | while a session runs | the running task's row and card | `Session on X, …` |

### 3.7 Review, rot, notices

| id | Now | When | Where | Was |
| --- | --- | --- | --- | --- |
| review-offer | `sunday. review the week? open` | first open on a Sunday | prompt line | `Sunday. Weekly review?` + Open |
| review-sections | `DONE THIS WEEK` · `STUCK` · `DUE NEXT 7 DAYS` · `ROTTING` | review sheet | plaques | `Done this week` · `Stuck` · `Due next 7 days` |
| time-head | `time · dec 2026` | the timesheet sheet's title: the month it shows, lower-case | sheet heading | `Time this month` |
| time-cols | `folder` · `this month` · `hours` · `all time` · `total` | the timesheet's column heads and its foot row; a folder with none in the month reads `—`, an empty month `_` | sheet table | `Project` · `This month` · `Hours` · `All time` · `Total` |
| not-a-month | `not a month. try nov, 2026-11` | `time` with a word that is no month (`time 13`) | prompt line | — |
| review-dust | `dust` (name `Dust NAV RESTRUCTURE`) | a stuck or rotting line in the review sheet: puts the task in `.dusted/` | sheet row, quiet | `→ DUSTED` |
| since | `since 14 Nov: 4 moved, 2 done · show` (not built: *while you were out*, `since-claude`, tells of Claude's work, and Jake knows his own) | first open after a gap | prompt line | `Since last time (3 days): …` |
| grey | `untouched 15d` | two weeks (tooltip only) | row hover, review, stuck lines | `Untouched for 15 days` |
| bury | `left to rot since 2 Oct. bury it? y n` | eight weeks, in the review (Phase 4) | review sheet | — |
| tonight-empty | `_` | an empty Tonight slot | `tonight/` | `_ t on a card, or drop one here` |
| late-today | `today` · `tmrw` · `fri` · `21 nov` · `21 nov 2027` | due words, one function for both sides (`dueWord`, `src/model/dates.ts`): a weekday 2–6 days out, else day and month lower-case, with the year when it is not this one (never MM.DD). The directory prefixes `!` (`!fri`); a late one is `overdue` | row meta, card chip | `Fri 7 Nov` / `11.20` |

---

## 4. Labels and controls

| Thing | Label | Was |
| --- | --- | --- |
| the swap | no label and no toggle: click the tucked side, or `v` (`pivot` on the prompt line) | `tree ⇄ board` (proto) |
| show dust | `ls -a` | `ls -a` |
| paste | `paste a tree` | `paste a tree` |
| new folder ghost | `+ new folder` | `new project` |
| ghost row | `_` | `new task` / `New job` / `Add subtask` |
| find field placeholder | `find, or : a command` | `Search, or > a command, or p: s: ! to filter` |
| prompt | `$` | `$` |
| help | `?` → sheet titled `man vault` | `Keyboard shortcuts` |
| drawer sections | `description` · `next` · `left off` · `due` · `starts` · `subtasks` · `links` · `handoff` · `prompt` · `trail` (lower-case mono, see §4.3) | `NEXT` · `LEFT OFF` · `DESCRIPTION` · `SUBTASKS` · `LINKS` · `HANDOFF` · `TRAIL` |
| confirm answers | `y` · `n` | — |
| proposal answers | `y` · `n` | `Apply` · `Dismiss` |
| settings list | `export` · `import` · `snapshots` · `online` · `set up claude` · `wire` · `time` · `review` | `Export to file…`, `Local agent bridge` |

### 4.1 The home's frame: accessible names and frame strings

Sentence case, as the paragraph below says. "Code today" is the string in `src/home` at `phase2/base`; where it differs from the row, the code gets fixed at the join.

| Thing | Name or string | Code today |
| --- | --- | --- |
| spine (the nav) | `Main` | same |
| spine: the `_` mark | `Go to the top of the vault` | same |
| spine: the `_` mark while a clock runs | `Go to the running clock` (and the clock's dot on the mark, drawn and hidden from screen readers) | same |
| spine: find | `Find` | same |
| spine: inbox | `Go to the inbox`; while anything waits, `Go to the inbox, 3 waiting` (every line: changes for a yes, reports, drafts and notes; and a small dot on the icon, drawn and hidden from screen readers) | same |
| spine: tonight | `Go to tonight` | same |
| spine: dusted | `Show or hide what was dusted` | same |
| spine: keys | `Keys and man pages` | same |
| spine: settings (the cog, icon only) | `Settings` | same |
| tucked directory's ground | `Open the directory` | same |
| tucked board's ground | `Open the board` | same |
| directory pane | `Directory` | same |
| board pane | `Board` | same |
| new-folder field | `New folder name` | same |
| prompt line input | `Command` | same |
| prompt user | `jake@vault` (drawn, mono, in `#6ea4ff`; hidden from screen readers; not drawn below 900px) | same |
| prompt path | `~/ $` at the top, `~/harbour $` focused (drawn, mono) | same |
| prompt placeholder | `find, or : a command` (§4) | same |
| task card (the drawer) | `Task card` | same |
| right-click menu | `Actions` | same |
| keys sheet | `Keys and man pages` (drawn title: `man vault`) | same |
| the sheet (slides in where the task card does), one name per view | `Settings` · `Snapshots` · `While you were out` · `Online board` · `Set up Claude` · `Sync` · `Time by folder` · `Weekly review` · `Report` (a dialog) | same |
| the report sheet's field and plan | `Report` (the text area) · `Plan` (the checklist) | same |
| the sheet's close | drawn `x`; name `Close the sheet` | same |
| the settings sheet | drawn title `settings` (mono); its rows are the ACTIONS.md verbs (`export`, `import`, `snapshots`, `online`, `claude`, `wire`, `time`, `review`), each once its action is in | same |
| a sheet with an empty list | `_` | same |
| the wire sheet | drawn title `wire` (mono); the state line (§3.5 `bridge-off` …), the token line (`token-state`: whether one is saved, never the token), and one switch: drawn `on` · `off`, name `Sync with the PC helper` (a switch; `aria-checked` carries the state) | same |
| the bridge's offer | its words and its bare action word (`restore mine` · `redo`), the prompt line's own mark left of the hint (`data-testid="offer"`); stays until answered or the board changes, and the next message does not replace it | same |
| right-click menu rows | the ACTIONS.md verb column (`rename`, `delete`, `move` …), the first key on the right | same |
| move picker | `Move to` (the list too) | same |
| move picker input | `Move NAV RESTRUCTURE to` (the real title); filing a draft, `Move site to` (the draft's name) | same |
| move picker echo | `mv NAV RESTRUCTURE →` (drawn, mono); filing a draft, `mv inbox/site/ →` | same |
| move picker places | `harbour/` · `harbour/NETWORK MAP/`; filing a draft, `+ new folder site/` then the folders; none left: `_` | same |
| `undo` on a say | `undo` (a bare word, §1 rule 10) | same |
| held-save notice action | `save over it` (a bare word) | same |
| delete confirm | `this takes 14 things with it. sure?` (the real count) | same |
| confirm answers | drawn `y` · `n`; names `Yes, delete it` · `No, keep it` | same |
| write refused | `not saved: this browser refused the write. export now` | same |

The boot notices (`src/model/store.ts`: `This browser won't let VAULT save…`, `Your saved board couldn't be read…`) are written in sentence case with capitals, unlike §3.6 `save-failed` and `unreadable`. They are in `src/model`, not `src/home`; they differ from the rows and need a pass at the join.

Accessible names (`aria-label`) stay full English sentences in sentence case (`Delete SITE REDESIGN`). The terse voice is for what is drawn, not for what a screen reader says.

### 4.2 The directory and the board: drawn words and names

Drawn words are lower-case mono, as the mock draws them. Names (`aria-label`) are sentence case.

| Thing | Drawn | Name | Where |
| --- | --- | --- | --- |
| directory pane head | `directory` | (the pane is `Directory`) | `Directory.tsx` |
| board pane head | `board` | (the pane is `Board`) | `Board.tsx` |
| the top of the tree | `~/` | — | directory, open |
| status words on a row | `pending` · `r&d` · `active` · `done` · `dusted` (each in its colour: quiet, purple, green, quiet, quiet) | — | directory row meta |
| due on a row | `!fri` · `!19 dec` (the `late-today` word after `!`); late: `2d late` in red | — | directory row meta |
| waiting on a row | `waits till fri` (the `late-today` word) | — | directory row meta |
| urgent on a row | `^` in red | — | directory row meta |
| claude mark on a row | `←` in blue | `Claude wrote this` | directory row, after its last word |
| row handles | `+` · `x` | `New row` · `Delete NAV RESTRUCTURE` | directory row, on hover |
| a draft in inbox/ | its head `site/` (reverse video while the keys are on it), its meta (`draft-meta`), `x` on hover or focus; under it its first eight lines, quiet, with their ticks, then `draft-more` | the head is the draft's name; the `x` is `Discard the draft site` | directory, `inbox/` |
| a change in inbox/ | the task (reverse video while the keys are on it), then the `ask` or `proposal` words; `y` and `n` on hover or focus. Tucked, its name alone and no answers: a click opens the directory on it | `Yes to NETWORK MAP due` · `No to NETWORK MAP due` · `Yes to harbour/` | directory, `inbox/` |
| a report in inbox/ | `report · NETWORK MAP · 2h` (`report-line`; reverse video while the keys are on it), `x` on hover or focus | the line is its words; the `x` is `Dismiss the report for NETWORK MAP` · `Dismiss the report with no task` | directory, `inbox/` |
| a note in inbox/ | `note-line` (reverse video while the keys are on it), `x` on hover or focus; after five, `notes-more` | the line is its words; the `x` is `Remove the note call petra` | directory, `inbox/` |
| a note's sheet | `note · 09.09.26`, the note in full, `file`, `remove` | `Note` | sheet |
| tick box | `[x]` · `[ ]` | `wireframes` (the subtask's name; `aria-checked` carries ticked or not, so the glyph is never read out) | directory subtask |
| ghost row | `_` | `New row` | directory, under a folder or the cursor's task |
| new-folder ghost | `+ new folder` | same | directory foot |
| row fields | placeholder `due` · `start` · `next` · `left off` · `link` · `note` | `Due` · `Start` · `Next` · `Left off` · `Link` · `Note` · `Rename` · `New row` · `New folder name` | directory, typed in place |
| lane heads | `Pending` · `R&D` · `Active` · `Done`, drawn in bold caps by the style (the string stays title case), a small `01` to `04` before (its place in the run; `1` `2` `3` are the keys that send a card there), the count after a dash (`— 2`, `— 2/3`) | — | board lane head; the tucked pile head has no figure before it |
| board project | the selected folder's name, drawn in caps by the style (`HARBOUR`), no slash; nothing when the board shows every project | — | top left of the board, level with `directory` |
| new task in a lane | `+` at the right of the heading (not on Done); the field it opens, at the top of the lane, says `new task` until typed in, or with no folder in scope `name it, or folder/ name it` (with the directory open, the same field at its foot) | `New task in Pending` · `New task in R&D` · `New task in Active` (the field has the same name) | board lane head |
| folder on a card | `harbour`, underlined | — | the foot of every card on the open board (there is no label above a folder's cards) |
| done stack | a day's head `Today` · `Thu` and its count; a tile says its folder (`ledger`); hover says `Tenant Login 9:40`; empty: `nothing yet this week` | a tile: `Tenant Login, ledger, done today 9:40` | board, the done column |
| done slot (tucked) | **`Done`** `today 3` | — | tucked board, foot |
| loose card | `harbour/network map/` above the name as typed, `pulled out of its task` (`loose-foot`) at its foot | — | board card |
| a free ACTIVE slot | `one slot free` · `2 slots free` (open board) · `free` (tucked) | — | board, active lane and the tucked pile |
| empty pile | `_` | — | tucked board |

### 4.3 The task card: drawn words and names

The card is dark glass over the board and speaks the board's sans (Manrope): a bold name, plain words under it. The path above the name, the section labels (small caps, by the style), the small labels in the metadata, the count, the brief, the prompt and the stamps are mono. Strings are lower case as written here; names (`aria-label`) are sentence case. No chips: what a task is, is a word, underlined when it holds.

| Thing | Drawn | Name | Where |
| --- | --- | --- | --- |
| the sheet | — | the task's name (`NETWORK MAP`), a dialog | `Drawer.tsx` |
| path above the name | `harbour / active` (folder, lane; lower case, mono) | — | head |
| close | a drawn cross | `Close the task card` | head, right |
| the name | `Network Map` (title case as on the board) | the field while renaming: `Rename` | head |
| status word | `Pending` · `R&D` · `Active` · `Done` · `Dusted`, underlined (white, purple, green, quiet, quiet) | — | head, first |
| toggles | `tonight` · `urgent` (on: underlined, ink; `urgent` in red. off: quiet, no underline) | `On tonight` · `Urgent` (pressed or not) | head, after the status |
| folder | `harbour`, underlined, as on the cards | — | head, after the toggles |
| claude mark | `←` (pale blue) | `Claude wrote this` | after the name, after a subtask |
| section labels | `done` (a done card only) · `description` · `metadata` · `subtasks` · `links` · `handoff` · `prompt` · `trail` | the label is the field's name where the section is one field | each part |
| metadata labels | `due` · `starts` · `next` · `left off` | the label is the field's name | metadata: due and starts share a line, next and left off take one each |
| an empty field | `_` | — | description, due, starts, next, left off |
| due, starts | the `late-today` word: `today` · `tmrw` · `fri` · `12 dec`; late: `2d late` in red | — | metadata |
| a refused word | `not a date. try fri, tmrw, +3d, 2026-12-05` · `not a link. http or https only.` (red, under the field) | — | under the field |
| subtask count | `card-count`: `2 / 4 · 50%`, a thin bar under it | — | subtasks head |
| tick box | a drawn box, ticked or empty | `wireframes` (`aria-checked` carries the state) | subtasks |
| delete a line | `x` (on hover or focus) | `Delete wireframes` | subtasks |
| add a line | `+ add subtask` (the plus is drawn, not said) | `add subtask`; the field it opens: `New subtask` | subtasks, foot |
| a link | its label, underlined | the label | links |
| remove a link | `x` (on hover or focus) | `Remove the link repo` | links |
| add a link | `+ add a link` (the plus is drawn, not said) | `add a link`; the field: `New link` | links, foot |
| the brief | the thin brief (`Task: harbour/NETWORK MAP` …), a summary; the buttons copy the full one | — | handoff |
| buttons | `open in cowork` · `copy as brief` · `start clock` · `stop clock` (the clock on this task or not) · `paste report`: one outlined family, none louder than the rest | same | handoff |
| no prompt | `no prompt yet.` (the empty prompt field) | — | prompt |
| copy the prompt | `copy` | same | prompt, once one is saved |
| no trail | `_` | — | trail |
| note line | the field says `add a note…` until typed in; the button `add` (never `send`: nothing is sent) | `Add a note to the trail`; the button: `add` | foot of the card, always there |

---

## 5. Man-page tone

`?` opens `man vault`; `man VERB` opens one page. Same sheet, mono headings, sans body.

```
MV(1)

NAME
    mv — move a row

SYNOPSIS
    mv PATH DEST/          into a folder or task
    mv PATH LANE           set its status (pending rnd active done dusted)
    mv PATH .              outdent one level
    mv PATH --above ROW    reorder

KEYS
    m, then pick a target · drag onto a folder, above a row, or onto the rail

EXAMPLES
    mv harbour/net hero/
    mv nav a

SEE ALSO
    rm, st, ls
```

1. Sections: `NAME`, `SYNOPSIS`, `KEYS`, `EXAMPLES`, `SEE ALSO`. Nothing else.
2. One line per form. No paragraphs. Examples are real lines that run.
3. Every page lists the mouse and the key, so the man page teaches all three ways in.
