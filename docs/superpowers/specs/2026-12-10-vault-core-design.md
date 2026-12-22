# VAULT — the core (design)

> Repo copy of the design doc Jake approved, revision 22 (10 Dec 2026). The live doc is
> <https://claude.ai/artifact/HJ575K29pTZ9rqVzosJrYK>; if the two ever differ, the live doc wins
> and this copy gets refreshed. The mocks it refers to are in [`mocks/`](mocks/):
> `round3-live.dc.html` (*Round 3 live*, the one to build from) and `round3-board-open.dc.html`
> (the connector wires).

## What this is

VAULT is a personal task ledger where Jake and his Claudes both write, shown as a directory tree beside a card board. This doc fixes three calls: the look and layout, the phone, and how Claude connects. Everything else from the brainstorm is parked at the end, not lost.

The look was settled on 5 Dec after three rounds of mocks. Every round is on the [VAULT design canvas](https://claude.ai/artifact/3x9iKZ5Kvo75kaq1ZBLUyU); the board to play is *Round 3 live*.

It sits on top of the [Phase 2 build plan](https://claude.ai/artifact/RG53xfnrCoBXJaKAEqmA73). Where the two disagree, this doc wins. The rule docs in the repo get updated to match once Jake approves it.

**Why.** Jake wants a tool that is intuitive and elite to use, and that people want on sight. Things 3 sets that bar, but only on Apple devices. VAULT has to reach it on Windows and Android, with agents writing in.

## Goals, limits and what failure looks like

**Goals**

- The three calls are built completely before anything comes off the parked list.
- Claude can file work into VAULT from any chat, on Jake's subscription, with the PC switched off.
- The phone app feels like the same tool with fewer moves.

**Not doing**

- No API key, and no AI running inside VAULT.
- VAULT never starts an agent and never sends a message.
- No accounts and no other users. It is built for Jake; other people see it, they don't log in.

**It has failed if**

- Something Claude filed on its own shows up on the real board without Jake saying yes.
- The phone feels like the desktop squeezed down.
- Features pile up before the new home screen exists.
- A thin brief gets run as though it were a finished prompt.

## Call 1: the look and the layout

Three columns: a thin icon spine, the directory, and the card board. One of the last two is open and the other tucked beside it; clicking the tucked one swaps them.

```
┌──┬──────────────┬──────────────────────────────────────┐
│▪ │ directory    │ board                                │
│⌕ │ tonight/ ─┬─ │ pending    r&d        active   done  │
│✉ │ inbox/  ──┘  │ ┌──────┐   ┌──────┐   ┌──────┐  ┌──┐  │
│☾ │ harbour/ ┬─  │ │      │   │      │   │▓▓▓▓▓▓│  │↓ │  │
│◷ │          ├─  │ └──────┘   └──────┘   └──────┘  │  │  │
│  │          └─  │ ┌──────┐   ┌──────┐   ┌──────┐  │  │  │
│⚙ │ ledger/      │ └──────┘   └──────┘   └──────┘  └──┘  │
├──┴──────────────┴──────────────────────────────────────┤
│ jake@vault ~/ $ _                                      │
└────────────────────────────────────────────────────────┘
```

### Layout

- **Spine.** A dark strip 52px wide, icons only: the `_` mark, find, inbox (a dot when something waits), tonight, trail, dusted, and day or night and settings at the foot. No numbers, no labels.
- **It opens with the board open** and the directory tucked at 300px.
- **The swap.** Click the tucked side to open it. The directory widens over 0.6s while subtasks unfold out of each task, and the board slides into its tucked form. There is no toggle anywhere. With reduced motion the swap is instant.
- **Prompt line.** A dark strip along the bottom holds the one input (see How it behaves).

### The directory

- All mono, hard thin lines, branching sideways like a printed `tree`: `~/`, then folders, then tasks, then subtasks, each level in its own column.
- The path from `~/` to the cursor is drawn heavier. The cursor is a plain reverse-video block ending in `_`.
- `tonight/` and `inbox/` sit at the top.
- Tucked, it keeps folders and task names only; subtasks fold away.

### The board

- Lanes: pending, r&d, active (`2 of 3`), and done as a sunken chute with today's count.
- Cards are the only things with soft depth. Spine, directory and prompt line stay flat, so the two never fight.
- The cursor's card is ink-dark. Claude's untouched cards are blue, with mono lower-case names.
- **Tucked, the board has its own layout.** Active shows in full as slim cards plus the free slot. R&D and pending become piles: the top card, with the edges of the rest beneath. Done becomes a slot.
- **Connectors** show only for the card you're on: a solid line to a subtask pulled out of it, and a dotted "waits on" line to a task it blocks.

### Colour and type

- Ground #e7e9ed, white sheets, ink #16181d, spine and prompt line #111318.
- Blue #0b5fe0 means Claude wrote it and you haven't touched it. Red means late. Green is active, purple is r&d. Search matches are marked in yellow, the only use of that colour.
- JetBrains Mono for the directory, the prompt and machine text. Sofia Sans Semi Condensed caps for task names on cards. Public Sans for anything typed at length.
- Night is the same layout on a dark ground. It has not been mocked for round 3 yet.

This overturns three earlier rules: the tree as home with a toggle, one accent only, and status told by weight alone.

## How it behaves

Three behaviours tie the two sides together. All three work in *Round 3 live*.

1. **Drag across.** Drag a row from the open directory onto a tucked pile, the active list or done, and the task changes status. On the open board, drag cards between lanes or into the chute. Drop targets outline while you drag.
2. **One prompt line.** Typing filters the directory and dims the cards that don't match, with matches marked. Three verbs run on Enter: `mv <task> <lane>`, `done <task>` and `start <task>`. Lanes complete from their first letter (`mv nav a`). The right end of the line says what Enter will do before you press it; Esc clears. This replaces a separate search box.
3. **Point at either side.** Hover a card and its row lights in the directory. Hover a row and its card lifts, coming to the top of its pile if it was buried. Clicking either moves the cursor on both sides.

Every move is one undo step, offered at the right end of the prompt line. A fourth task can go into active: the lane shows `4 of 3` in red and the line says `no. finish something.`

### Telling projects apart on the board

Added 10 Dec. The directory does the filtering; there are no project toggles.

- **Focus on a project.** Click a folder name in the directory, or type `cd harbour`, and the board shows only that project's cards. The prompt reads `~/harbour $`. Click `~/` or type `cd ~` to see everything again.
- **Preview by hovering.** Hover a folder and its cards stay lit while the rest dim.
- **Grouped in the lanes.** With everything showing, each lane groups its cards by project in directory order. The folder name sits once above its group, not on every card.
- **Clicking the tucked directory.** A click on a folder name focuses the board. A click anywhere else on the strip opens the directory. This is the one part to feel-check on the first preview.

```
pending              4
harbour/
  redraw the hero
  NAV RESTRUCTURE
ledger/
  LEDGER IMPORT
vault/
  PHONE APP
```

## Editing in the directory

The directory is a full editor, not a viewer: everything the board can do to a project, task or subtask can be done here, and more. The canvas mock only shows moving and filtering; that is a limit of the mock, not of the design. The complete list of actions, each with a mouse path, a key and a command, is `docs/ACTIONS.md` in the repo. This section says how the main ones look in the sideways tree.

| To do this | With the mouse | Key | Command |
| --- | --- | --- | --- |
| Add a project | `+ new folder` at the foot of the first column | `N` | `mkdir NAME` |
| Add a task | The `_` ghost row at the end of a folder's branch, or `+` beside the folder on hover | `+` on a folder, `o` on a task | `touch harbour/NAME` |
| Add a subtask | The `_` ghost row at the end of a task's branch, or `+` beside the task on hover | `+` on a task, `o` on a subtask | `touch harbour/TASK/NAME` |
| Rename anything | Double-click the name | `r` or `F2` | `rename PATH "NAME"` |
| Tick a subtask | Click its `[ ]` | `d` | `done PATH` |
| Delete | `x` beside the row on hover | `x` or `Delete` | `rm PATH` |
| Move to another project or task | Drag the row onto it | `m`, then pick | `mv PATH DEST/` |
| Reorder | Drag above or below a sibling | `Alt+↑` `Alt+↓` | `mv PATH --above ROW` |
| Change status | Drag onto a lane or pile | `1` `2` `3`, `d` for done | `st PATH active` |
| Set due, urgent, next action | Right-click the row | `!` `^` `>` | `due PATH fri` |

- **Typing happens in place.** A new or renamed row becomes a text field on its branch. Enter keeps it, Esc backs out, and an empty new row disappears.
- **One line can carry the details.** `NAV RESTRUCTURE !fri ^urgent > call petra` sets the due date, urgency and next action as the row is made.
- **Hover shows the handles.** `+` and `x` appear at the end of the row under the pointer. Right-click lists every action for that row with its key, so the mouse teaches the keyboard.
- **Nothing asks "are you sure"** except deleting a folder that still has things in it. Everything else is one undo step.
- **Tucked, the directory still edits.** Rename, add, delete and drag all work in the narrow strip; only the subtask column is folded away.

The task card opens from either side: Enter or a click on a row or card slides it in from the right, over the board, holding the description, links, next action, left-off note, the brief and the Cowork button.

## Call 2: the phone

An Android app, installed from the browser, that shows the directory only and keeps room to breathe at the top. Mocks: *Round 3 · phone* and *phone, something late* on the canvas.

- **The top third** is dark and roomy: the date, one line of voice ("Two on tonight. Finish something."), tonight's picks as a small branch, and 14 days of finished work as bars with today in blue. It is meant to grow to hold more later.
- **When something is late** the whole top turns red and names it ("Nav restructure is two days late.").
- **Scroll to aim.** A black bar sits at thumb height. The tree scrolls under it and snaps row by row.
- **Thumb to fire.** Four keys act on the row under the bar: `+` add, `[x]` tick, `→` move, `x` remove. On a proposal they become `y take` and `n drop`.
- **No sideways swipes.** Android's back gesture owns both edges. Back means up one folder.
- **Capture from anywhere.** Sharing text or a link from any app lands it in `inbox/`. Long-pressing the icon offers capture, `tonight/` and `inbox/`. Proposals can be answered from the notification.
- **Offline is normal.** The top line says `3 unpushed` and sends when signal returns.

The giant number from round 2 is gone. The phone has nothing to show until the board lives online, so it is built straight after the connector.

## Call 3: Claude integration

Claude reaches VAULT through one connector: an MCP server that sits on Vercel beside the app. It runs on Jake's Claude subscription and works from the phone, the web and Cowork with the PC off.

### How tasks arrive

| Route | What triggers it | Where it lands |
| --- | --- | --- |
| On command | Jake says "vault it" in any chat | Straight onto the board, as one undo step |
| As you go | Each Claude Project carries two lines telling it to file work once it is agreed | `inbox/`, as a proposal |
| The sweep | A nightly scheduled task reads recent chats for todos that were discussed and never filed | `inbox/`, as a proposal |

### Proposals and cleaning up

- `y` keeps a proposal and `n` drops it. Nothing automatic touches the real board.
- Claude never deletes or renames Jake's rows. When Claude removes something, it moves to the dusted folder.
- Jake can ask Claude to tidy up ("clear what's done in harbour"), and that lands directly because he asked.

### The button on the card

1. Jake presses the button on a task card.
2. VAULT gathers a thin brief from the card: title, next action, left-off note, subtasks and links.
3. VAULT opens a new Cowork session with that text typed in, plus the grill-me instruction below. If the VAULT folder has a PC folder mapped to it, that folder is attached and Claude Desktop asks Jake to confirm it.
4. Jake reads it and presses send. VAULT never sends.
5. Claude reads the full card through the connector, asks its questions one at a time, then writes the kickoff prompt.
6. Claude saves the finished prompt onto the card. Jake runs it now or parks it.

```
Task: harbour/NETWORK MAP
Next: redraw the hero
Left off: nav labels half done
Subtasks: 2 of 5 done
Links: repo, preview

Read the full card in VAULT first. Then grill me: one question
at a time, on anything a builder would otherwise have to guess
(the goal, what done looks like, constraints, what not to touch).
Stop when nothing important is open. Then write the kickoff
prompt for the agent that will build this, and save it to the card.
```

**Changed 22 Dec, until the connector exists:** the text carries the full brief (description, dates, every subtask, links, next, left off, trail) instead of the thin one, and no longer asks Claude to read the card in VAULT or save to it, since it can't. The finished prompt comes back as one block to paste into the card. The words are `GRILL` in `src/model/cowork.ts`; steps 2, 5 and 6 above describe the connector's version.

The thin brief rides along in case the connector is switched off in that session. The link cannot place the session inside a Claude Project, so Jake moves it if he wants it there. On the phone the button copies the text, until testing shows the Android app accepts the link.

### Coming back

The agent that runs the prompt ticks subtasks and leaves a short report on the card, both through the connector. Whether those ticks need Jake's confirmation, and whether he can watch the agent's cursor move in the tree, is parked (see the decision near the end of this doc).

### Never

- An API key, or AI running inside VAULT.
- VAULT starting an agent, or sending anything on Jake's behalf.

## From Things 3

Four lessons are folded in. Things 3 is Apple-only, so this comes from Cultured Code's own pages and current reviews, not from using it.

1. **Open on the day.** Things opens on Today, with a separate place for the evening. In VAULT, `tonight/` and `inbox/` sit at the top of the directory, and the phone opens on tonight.
2. **"Not yet" is separate from "due".** Things keeps the date you will start a job apart from its deadline, and hides the job until the start date arrives. VAULT rows gain an optional start date that does the same. Today VAULT only has due dates.
3. **Add where you point.** In Things you drag the + button to the spot the new to-do belongs. On the VAULT phone, the `+` key can be dragged into the tree the same way.
4. **Restraint.** Things has few features and finishes every one. That is the reason this doc holds three calls and a parked list.

Where VAULT goes past it: it runs on Windows, Android and the web; Claude can write to it; and it shows who wrote what.

Sources: [scheduling in Things](https://culturedcode.com/things/support/articles/2803579/) · [Things features](https://culturedcode.com/things/features/) · [where Things runs](https://culturedcode.com/things/mac/store)

## Approaches considered

Each call had real alternatives. This is what was picked and why the others lost.

| Call | Picked | Also considered | Why the others lost |
| --- | --- | --- | --- |
| Layout | Icon spine, directory and board side by side, swapped by clicking the tucked one | The tree as home, with a tree/board toggle (rounds 1–2) | A toggle is a mode switch; the swap keeps both in view |
|  |  | A wide dark sidebar with big status numbers (round 2) | It wasted space and read as a dashboard |
| The look | Flat structure, soft cards, the tree drawn hard and mono (round 3) | Lift, Weight and Touch as whole looks (round 1) | Each alone was one-note; flat beside skeuomorphic didn't sit right |
|  |  | The tree as a tidy indented list (round 2) | It lost the unix nest that makes VAULT itself |
| Who wrote it | Blue for Claude's untouched rows | Typeface alone, or a second accent colour | Typeface can't be read from a distance; blue already does the job |
| The phone | A still bar with four keys, roomy top | Swipe gestures on each row | They clash with Android's back gesture on both edges |
|  |  | One giant number at the top (round 2) | Loud without saying anything useful |
| Claude | Connector only, on the subscription | An API key inside VAULT | Pay per use, more to build and secure; it can be added later |
|  |  | A helper on the PC running Claude | It only works while the PC is on |

## Build order

The existing phases stand. This doc changes what goes into them and pulls the phone forward. Phase 1 is already on `main`.

| Step | What this doc adds or changes |
| --- | --- |
| Phase 2: the new home | Built to Call 1 from the first line: spine, directory, board, the swap and the tucked board, plus the behaviours (drag across, the prompt line, hover linking, focus on a project) and full editing in the directory. Rows gain a start date. Cards gain a prompt field and the button, which works as copy-and-open before the connector exists. |
| Phase 3: the connector | The MCP server, proposals in `inbox/`, the nightly sweep, the tool that saves a finished prompt to a card, and the VAULT-folder-to-PC-folder mapping. |
| The phone | Straight after Phase 3. It was planned for after Phase 4. |
| Phase 4: polish | Night for the new layout, then whatever Jake pulls off the parked list. |

## To prove before we rely on it

Six things are assumed here and not yet tested. Each gets a quick test before the work that depends on it starts.

| Test | Who | What depends on it |
| --- | --- | --- |
| "vault it" from Jake's phone, on the spike | Jake | The whole connector direction |
| The Cowork link opened from the browser on Windows, with text and a folder | Claude, with Jake at the PC | The button on the card |
| Whether one scheduled task can read chats across all of Jake's Projects | Claude | The sweep. If it can't, the sweep runs once per Project |
| Whether the Android app accepts the link | Jake | Whether the phone button opens Claude or copies the text |
| The still bar at 60 frames a second with 300 rows on a mid-range Android | Claude | The phone design |
| The swap and dragging at full speed on a 1,000-item board | Claude | Call 1's layout, against the existing speed budget |

Sources for the Claude side: [custom connectors](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp) · [opening Claude Desktop with a link](https://support.claude.com/en/articles/14729294-open-claude-desktop-with-a-link) · [scheduled tasks](https://support.claude.com/en/articles/13854387-schedule-recurring-tasks-in-claude-cowork) · [API billing](https://support.claude.com/en/articles/9876003-i-have-a-paid-claude-subscription-pro-max-team-or-enterprise-plans-why-is-claude-api-usage-billed-separately-from-my-paid-claude-plan)

## Decisions, Claude's calls, and what's left to the builder

**Decided 4 Dec: the two richer pieces stay parked.** The core Jake agreed to included "watch it get worked, check it back in". This doc keeps the plain version: the agent ticks subtasks and leaves a report on the card. Parked: the agent's ticks landing as `[?]` until Jake confirms them, and a live blue cursor moving in the tree while the agent works.

**Calls Claude made. Say so if any is wrong.**

- VAULT is built for Jake and seen by others. No accounts.
- It opens with the board open and the directory tucked, as Jake described the layout. This reverses the earlier "tree is home".
- The directory is all mono, which settles the old all-mono or three-typeface question.
- Status words keep their colours (green active, purple r&d), since flat monotone was the complaint.
- Work Claude files "as you go" arrives as a proposal, not straight onto the board. This follows the earlier plan's rule that only asked-for writes land.
- The prompt line takes three verbs (`mv`, `done`, `start`), and lanes complete from their first letter.
- The finished prompt is stored in its own field on the card, separate from the thin brief.
- The four phone keys are `+`, `[x]`, `→` and `x`.
- The start date from Things 3 is in.

**Left to the builder**

- Key and command names for the new actions.
- Exact colour values, checked for contrast in day and night.
- Field names in the save file for the start date, the prompt and the folder mapping.
- How Jake sets which PC folder goes with a VAULT folder.
- Final wording of the grill-me instruction, starting from the draft above.

## Parked

None of this is in the build. It is kept here so nothing from the brainstorm is lost.

| Group | Ideas |
| --- | --- |
| Agents | Backgrounding a task with `&` and a `jobs` list · Claude's live cursor in the tree · `[?]` ticks awaiting confirmation · per-folder permissions, including public read-only folders |
| Time | The year line you can scrub · the past as a folder, with a replay of the week · a week view of seven nights |
| Daily use | A floating one-line strip on the PC · the task as a lock-screen card on Android · editing a folder as plain text · saved searches as folders · scripts and templates as rows · a web address for every row |
| Leaving the app | Exporting a folder as a typeset image · unbilled hours on a folder, and a bill command |
| Look and motion | A pivot you can drag by hand · two speeds of motion, with done typing itself out · the cold open on first run · an age mark on each row · a night lamp · a flash on refusal · the drawer as a printed file |
| Needs something this doc rules out | Plain words turned into a command (needs the API) |
| Other | The tree mirrored as real folders on the PC · passkey lock · a close-of-day ritual · a one-line web API · an e-ink desk panel · NFC stickers |
