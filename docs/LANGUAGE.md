# BAD FORM — Design Language

**Canon.** Copy this file into another repo and the language still holds.
Short law: `.cursorrules`. Values as numbers: [`DESIGN.md`](../DESIGN.md). Product truth: [`PRODUCT.md`](../PRODUCT.md).
Every string: [`docs/VOICE.md`](VOICE.md). Every verb, key and command: [`docs/ACTIONS.md`](ACTIONS.md).

Maker: **BAD FORM**. BLACK LANTERN is dead. First instance: **VAULT** (wordmark `VAULT_`; long name VAULT WORLDWIDE) — one person's ledger that Jake and every Claude write to.

Rewritten 18 Nov 2026 for the tree-first home, then brought in line on 10 Dec with the approved core design ([`docs/superpowers/specs/2026-12-10-vault-core-design.md`](superpowers/specs/2026-12-10-vault-core-design.md), "Call 1"). That design overturns three rules this file used to hold: the tree as home with a toggle, one accent only, and status told by weight alone. Where this file and an older doc disagree, this file wins; where it and the core design disagree, the core design wins. If a thing cannot be said in this language, it is not in the work.

---

## 0. The test

Before you add a feature, a colour, a font, a panel, a motion, a word, a key:

1. **Storable.** Can it live in the model (`src/model`, one JSON document) without loss?
2. **Undoable.** Can one Ctrl+Z take it back — and does a batch undo as one step?
3. **On the light field.** Does it live on the field: one ink ramp, the five signal colours (§3.1), hairlines, the radii of §3.3 — and nowhere else?
4. **Three ways in.** Does it have a mouse path, a key and a command, and a row in `docs/ACTIONS.md`?
5. **In budget.** Keypress to paint under 50 ms; the swap at 60 fps on a 1,000-item board.
6. **Straight, not costume.** Is it the category standard (or a unix idea) played straight, or a costume smuggled in as personality?
7. **Not dead.** Is it on the dead list (§13)? Would Jake almost throw up?

Fail any one: cut it. Don't argue for it.

---

## 1. World

1. The program lives on a **light field**: cool near-white ground, white panels, hairline rules, a dark spine and prompt line, uppercase plaques on names. The category standard played straight, at the craft level of Linear, Things and Height.
2. **Two sides of one set of rows.** The directory and the card board sit side by side beside a thin icon spine. One is open and the other is tucked; **it opens with the board open**, and clicking the tucked side swaps them. There is no toggle anywhere (`v` is only the key for the same swap).
3. **Unix is the grammar, not the costume.** `ls`, `cd`, `mv`, `rm -r`, `man` are used because they are exact and short. No green-on-black, no phosphor, no CRT, no terminal skin. The field stays light.
4. **The lack of costume is the position.** Character comes from three places a costume can't reach: who wrote it (§4), raw seams (§6), and the voice, rationed (§8).
5. **Desktop first** (~1440). Below 900px the home is one pane, the directory (no board, no swap), and the task card takes the screen: a stopgap, since the phone is its own build. Phone: Claude first (the Wire), a tree-only PWA after Phase 4. Not mobile-first.
6. Playing the standard straight is not permission to be careless: geometry measured, contrast held, type sized by ink width, motion that explains what moved. A quiet field shows every loose value.

---

## 2. Taste stack (locked)

Four layers. Don't flatten them into one costume and don't add a fifth.

| Layer | Role | Overdone looks like |
| --- | --- | --- |
| Light field | The plate. Ground, sheets, hairlines, cards with soft depth | Grey soup, nested boxes, card-in-card, shadows on anything but a card |
| Quiet type | Three faces, each with one job (§3.2) | Billboard headings, letterspaced body, four weights in a row |
| Signal colours | Five, each with one job (§3.1): blue Claude, red late, green active, purple r&d, yellow search marks | Rainbow chips, a sixth colour, coloured fills as decoration |
| Terse machine voice | The attitude, in the words | Slogans, emoji, "Welcome back", apologetic empty states, AI talk |

---

## 3. Tokens (their jobs)

`DESIGN.md` carries the values. This is what each token is *for*.

### 3.1 Colour

| Token | Job |
| --- | --- |
| ground | The field. The directory's tucked side, the board and the gaps sit on it |
| sheet | Panels: the directory pane, cards, the task card |
| ink | Primary text; the cursor's reverse-video plate and the cursor card |
| night | The spine and the prompt line: the two dark strips |
| quiet | Secondary text: counts, meta, path lines, hints. Word-safe (≥4.5:1) |
| line | Hairlines and drawn stems. **Marks only, never a word** (3:1) |
| edge | A card's edge and the directory's right rule |
| claude | The `←` after a row Claude wrote and you haven't touched; focus rings, the caret's mark. **It marks, it never paints**: no name, stem or fill takes it |
| late | Late, over cap (`4 of 3`), urgent |
| active · rnd | The ACTIVE and R&D status **words** (green, purple) |
| mark | The search match highlight. **Search marks only**; yellow is used for nothing else |
| raised · icon · caret | The spine's tile, its resting icon, and the prompt caret and focus rule. Named in `DESIGN.md` |

**The ink law (reconciled, audit 10).**
1. A **word** holds 4.5:1 on the ground it is set on (the field, a sheet, the dark strips). `DESIGN.md` lists the measured ratios.
2. A **mark that carries meaning** holds 3:1. That is `line`'s floor, and it is below what a word may be set in.
3. `line` never spells. Find every use of `line`: if one is a word, it is the wrong token.
4. The old shell broke rule 1: its `ink-3` carried words at ~3.6:1. The new home has no such grey: `quiet` is the faintest word. Don't port the old `ink-3` value into a word.

**Five signal colours, no more** *(this replaces "one accent")*. Blue means Claude wrote it and you haven't touched it. Red means late. Green is active, purple is r&d. Yellow marks search matches and nothing else. Anything else saturated is a sixth colour: cut it.

**Status keeps its colour, on the word.** *(This replaces "status by weight alone": flat monotone was the complaint.)* Green and purple colour the status **word**: a lane plaque, a status word in the directory, the task card's plaque. Never a card fill, a card border, a row background or a chip. The one ink-filled card is the cursor's. Who wrote it is a mark beside the name (§4), never a colour on it.

### 3.2 Type — three faces, one job each

| Face | This instance | Job |
| --- | --- | --- |
| UI sans | Public Sans Variable | **Anything typed at length**: descriptions, notes, the task card's fields |
| Plaque | Sofia Sans Semi Condensed Variable | **Names in caps**: task names on cards, lane names, the task card's labels. Nothing else shouts |
| Mono | JetBrains Mono Variable | **The whole directory** (stems, names, markers), the prompt line, counts, timestamps, trail lines, receipts, and every card Claude filed until you touch it |

1. No display faces, no fourth face.
2. Caps are names. `PENDING` is a name; `+ new` is not.
3. Every number beside a name is tabular, so a changing count doesn't move the name.
4. Size plaques by measured ink width, not by derived cap height.

### 3.3 Surface

1. **Three radii, on cards and what sits in them** *(this replaces "one radius")*: 12px on a card, 10px on a slim card or slot, 6px on small chrome (kbd, buttons, the count pill). Circles only where a thing is a dot. Values in `DESIGN.md` §5.
2. **Hairlines separate.** 1px `edge` on a card; `line` for the directory's stems. Not a heavy border.
3. **Only cards carry soft depth** *(this replaces "nothing at rest casts a shadow")*. A card has a small lift; a hovered card lifts more; the done chute and slot are sunken (inset). The spine, the directory and the prompt line are flat: no shadow, ever. A dragged row is still reverse video.
4. **Dashes mean "not filed yet".** A draft in `inbox/`, a drop zone during a drag, the tucked board's free slot. The one other dash is a marked card's grey outline (slice 2's call 4). Nothing else is dashed.
5. No gradients, glass, blur, grain, scan lines, texture, watermarks. **Except the board and the task card**, which since 11 Dec are glass on a picture ([the glass board](superpowers/specs/2026-12-11-glass-board.md)); the directory, spine, prompt line and sheet stay flat.

---

## 4. Who wrote it decides the look

*(22 Dec, the owner's call: blue marks, it never paints. A board Claude wrote is the normal case, and it must read as calmly as one Jake typed.)*

1. **One mark, everywhere:** a row Claude wrote and Jake hasn't touched ends in one `←`. In the directory it follows the last word of the row, in blue. On a card it follows the folder's name in the foot, white like the rest of the board. In the task card it follows the name and each subtask, in the card's pale blue. It is named `Claude wrote this`; the word `claude` is not drawn.
2. **The mark changes nothing else.** Names, stems, status words, late and urgent look the same whoever wrote the row. Tucked, the directory keeps names only, so the mark waits for it to open.
3. **Touching takes ownership.** Rename, retick, move, set status or edit a Claude row and it becomes Jake's: it loses the mark. The trail keeps who wrote it.
4. Timestamps, trail lines, counts, receipts and the prompt line are the machine's: mono.
5. No badge, no avatar, no sparkle, no "AI" label. The arrow is the whole signal.

---

## 5. Composition: one set of rows, two sides

Layout: the spine, then the directory and the board (one open, one tucked), the prompt line across the foot. Numbers are in `DESIGN.md`.

### 5.1 The graph

1. One graph: every node has `id`, `title`, `status` (`pending|rnd|active|done|dusted|none`), `parent`, ordered children, and the optional fields in `src/model/types.ts`. Depth 0 is a **folder**, depth 1 a **task**, depth 2+ a **subtask**. IDs stay in source, not on the surface.
2. Folders have no status. Tasks and subtasks do.

### 5.2 The spine

1. A dark strip, icons only: the `_` mark (top of the vault; a small dot on it while a clock runs, and a click goes to that task), find, inbox (a dot when something waits), tonight, dusted, and at the foot the keys sheet, the settings cog (a short list: export, import, snapshots, online, set up claude, wire, time, review) and the way to `/classic/`. Trail and day/night come in Phase 4.
2. No numbers, no labels, no toggle. Every button has a full accessible name (`docs/VOICE.md` §4).

### 5.3 The directory

1. **All mono**, hard thin lines, branching sideways like a printed `tree`: `~/`, folders, tasks, subtasks, each level in its own column.
2. The path from `~/` to the cursor is drawn heavier. The cursor is a soft wash with an ink rule under it, the name heavier, ending in `_`.
3. Folders end in `/`; subtasks carry `[ ]` / `[x]`; a row Claude wrote ends in `←`. Marks: `^` urgent (red), `!` due.
4. **`tonight/`** (three at most, shown as links) and **`inbox/`** sit at the top. `inbox/` holds, in this order, what waits for a yes (Claude's change to a field you filled, a tree it noticed unprompted), the reports agents left (a line each, until applied or dismissed) and drafts (a pasted tree, dashed until filed); captured lines come with the Wire in Phase 3.
5. **`.dusted/`** is hidden until the spine's dusted button (`a`) shows it. DUSTED is not a lane.
6. **Tucked**, it keeps folders and task names only; subtasks fold away. A name too long for the strip ends in an ellipsis; nothing runs under its edge, and an empty `tonight/` or `inbox/` says just `nothing`. It still edits: rename, add, delete and drag all work in the narrow strip. A click on a folder name focuses the board; a click anywhere else on the strip opens the directory.
7. It is a full editor: add, rename, move, reorder, status, due, delete, all by mouse, key or command (`docs/ACTIONS.md`). A new or renamed row is a text field in place.

**The directory may show:** stems, `name/`, `tonight/` and `inbox/`, `[ ]`/`[x]`, the cursor and `_`, a hover strip (`+ x`), Claude's `←`, `^` and `!` marks, `.dusted/`, a drop outline during a drag, a marked row's grey bar and dotted ring, the running clock's dot and time.
**The directory may not show:** cards, boxes around filed rows, plaques on folders, status colour on a plate, progress bars, avatars.

### 5.4 The board

1. **Three live lanes**: PENDING · R&D · ACTIVE. The ACTIVE head shows `2 of 3`; a fourth card still goes in and the head turns red (`4 of 3`) with `no. finish something.` on the prompt line. With everything showing, each lane groups its cards by project in directory order; the folder name sits once above its group.
2. **DONE is a sunken chute**, not a lane, with today's count.
3. A card: a mono path line only for a subtask pulled out as its own card (`loose`), the name (plaque for Jake, mono for Claude), a mono meta line. Soft depth belongs to cards only; the spine, directory and prompt line are flat.
4. **Tucked**, the board has its own layout: ACTIVE in full as slim cards plus the free slot; R&D and pending as piles (the top card, the edges of the rest beneath); done as a slot.
5. **Connectors** show only for the card you're on: a solid line to a subtask pulled out of it. The dotted "waits on" line waits for Phase 4.
6. **Focus on a project:** click a folder name or `cd harbour`; the board shows only that project, the prompt reads `~/harbour $`; `cd ~` clears. There are no project toggles.
7. The task card (420px) slides in from the right **over the board**, from either side; the lanes never reshuffle.

**The board may show:** lanes, the chute, cards, the connector, progress as text, due, `^`, Claude's `←`, a marked card's dashed grey ring, the running clock's dot and time.
**The board may not show:** stems, `[ ]` ticks, DUSTED as a lane, status colour on a card, a colour or symbol per project. *(11 Dec: a card's seam is a progress bar, a segment a subtask, and DONE is a column again as the week's stack of tiles.)*

### 5.5 Shared by both sides

1. Same rows, same cursor, same keys. Clicking a row or card moves the cursor on both sides.
2. **Point at either side.** Hover a card and its row lights in the directory; hover a row and its card lifts, coming to the top of its pile if it was buried. Hovering a folder keeps its cards lit and dims the rest.
3. **Drag across.** A row from the open directory onto a tucked pile, the active list or done changes its status; on the open board, cards drag between lanes and into the chute. Drop targets outline while you drag.
4. Every move is one undo step, offered as `undo` at the right end of the prompt line.
5. The old board survives at `/classic/` until Jake kills it. Nothing new is built in it.

---

## 6. Raw seams: the marks

Show real state where other apps show reassurance: `saved 21:14`, `3 unpushed`, `184 KB · exported 9 days ago` in the settings sheet, exit codes in the shell.

### 6.1 The ASCII set (the icons)

Icons give way to the characters the tree already speaks. Set in mono, in the colour of the job.

| Mark | Means | Where |
| --- | --- | --- |
| `+` | add / new inside | hover strip, ghost rows, `+ new folder` |
| `y` `n` | yes and no to a line of Claude's in `inbox/` | hover strip |
| `x` | remove: delete, close, cut a draft line | hover strip, drawer close, draft lines |
| `→` | goes to: move, filed to, receipts | hover strip, messages, receipts |
| `_` | empty, cursor, the signature | empty lanes and folders, the caret, `VAULT_` |
| `!` | due is today or past | before a due on a row (`!fri`); the `!date` sigil |
| `░` | rot: untouched four weeks | the row's left edge (Phase 4) |
| `^` | urgent | after the title; the `^urgent` sigil *(call: G4 — the plan's set is `+ x → _ ! ░`; `^` is added so the screen, the keys and the capture grammar use one sigil each)* |

### 6.2 Structure (typography, not icons)

Box-drawing stems `│ ├── └──` (and the draft's dashed `┆ ├╌╌ └╌╌`), ticks `[ ]` `[x]`, the folder slash `/`, the prompt `$`, the separator `·`, `←` (Claude wrote it; in a message, arrived from: `← claude pushed 4 rows`) and `↓` (fell into the chute). These are type set in mono, not icons.

### 6.3 The old glyph rule, reconciled

The old law said "no Unicode glyph characters as icons" because a `▸` beside drawn chrome read as a different system. The new home has no drawn chrome in its directory, board or prompt line to clash with: **the characters are the system.** The rule becomes:

1. Every icon in the directory, the board and the prompt line is a character from §6.1, set in mono. **The spine is the one place with drawn icons** *(overturned 10 Dec: "icons only" in the core design)*: small inline SVG line icons, no icon font, no emoji.
2. Nothing outside §6.1–6.2 in text. No `▸ ⇄ ⇢ × ✓ ★ ⚑` or any other decorative Unicode. (The prototype's `⇄`, `⇢`, `×` and `::` grip are replaced: there is no tree/board toggle to need the `⇄` (the swap is a click on the tucked side, or `v`), ` →` after a loose row, `x` on a draft line, the whole head row as the draft's handle.)
3. The retiring shell keeps its drawn SVG icons until it is deleted. Don't add new ones there.
4. Vendored design skills (e.g. `.agents/skills/impeccable`) say icons must be drawn and Unicode glyphs are a defect. For VAULT this section wins.

### 6.4 Plaque, card, cursor, tick

- **Plaque** — uppercase condensed caps on a name. Lane names, task names on cards, the task card's labels.
- **Card** — a sheet with an edge and soft depth, the plaque name, a meta line. Not a deal card: no avatar, no assignee, no progress bar.
- **Cursor** — in the directory a soft wash with an ink rule under it and a heavier name, with the `_` caret *(11 Dec: not a black block)*; on the board the cursor's card turns to white frost.
- **Tick** — `[x]` is the whole signal. A done subtask in the tree is struck with a `line` rule and set in `quiet`; on the task card it keeps full-strength text, because greying the sentence there reads as cancelled.
- **`_`** — every empty thing: an empty lane, an empty folder's count, the ghost row that writes.

---

## 7. Input: three ways in, nothing scary

### 7.1 Three ways in

1. Every action has a **mouse path**, a **key** and a **command**, listed in `docs/ACTIONS.md`. A test parses that table; an action without all three does not ship.
2. **The mouse teaches the keys.** Hovering a row shows what it can do (`+ → x`, each with its key in the tooltip). Right-click lists every action for that row with its key. Nobody needs to know a key; everyone learns them.
3. **One grammar, one line.** Find (`/`), the prompt (`:`) and the palette (`Ctrl+K`) are all the same line along the bottom: typing filters both sides, a verb and a space runs a command. Claude's captures use the same grammar. (This replaces the old "no second input" rule, and the core design folds the separate palette and search box into this line.)

### 7.2 Focus decides what a key does

| Focus | Keys that act |
| --- | --- |
| **Tree** (the stage has focus, no text field) | The single keys in `ACTIONS.md`, on the cursor row or on the marked rows |
| **Board** | The same keys on the same rows; `h`/`l` cross lanes instead of folding |
| **Task card** (the drawer) | The same keys on the focused line of the card (a subtask is a row anywhere), or on the card's task when focus is on its head |
| **Text field** (rename, new row, task-card fields, the prompt line) | Only the field's own keys. Enter commits. Esc leaves (§7.3). Ctrl+Z is the field's own undo |
| **Menu or sheet** (right-click menu, `m` picker, `?`, the one sheet, the one confirm) | ↑↓ / `j` `k` move, Enter picks, Esc closes (`x` closes a sheet too; a sheet's keys work with focus on the page as well). With a sheet open, Ctrl+Z, `u` and redo still work |
| **Anywhere but a text field** | `/` find, `:` prompt (both focus the one line), `?` help, and the keys that only open a sheet, strip or view (listed as `any` in `ACTIONS.md`). Ctrl+V pastes a tree into `inbox/` as a draft (undoable) |
| **Anywhere** | Ctrl+K (the prompt line), Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y (outside a text field, with a sheet open too; a menu, the picker or the confirm is answered or closed first), Esc, Ctrl+S export, Ctrl+O import |

A single key that changes data acts **only** when the tree, the board or the drawer has focus — never while typing, never from a key pressed elsewhere on the page. (This replaces "no global single-key shortcut changes data".)

### 7.3 Why nothing is scary

1. **Esc backs out one level**: confirm or menu → text field (keeping what you typed; an empty new row is dropped) → drawer or sheet → marks → find/filter → cursor.
2. **Ctrl+Z undoes anything**, and a batch, a paste or a filed draft is one step.
3. **Only one thing asks "are you sure"**: `rm -r` on a folder with things in it — `this takes 14 things with it. sure?` (`y` / `n`, focus starts on `n`). Deleting a task, a subtask, an empty folder or a marked batch never asks; it says `gone. undo`.
4. Every write prints what it did, in mono, on the prompt line. A key you didn't mean is visible and one Ctrl+Z away.

### 7.4 Typing creates, and says so first

The prompt line may run commands, including ones that make things. That is how it stays unscary:

1. **Plain words search.** They never create on their own.
2. **A verb runs.** A line that starts with a verb and a space (`touch …`, `mv …`), or with `>`, is a command. The right end of the line says what Enter will do before you press it; Esc clears.
3. **No match offers a create, visibly.** When plain words match nothing, the line says `+ touch <here>/<WORDS>`, spelled out. Enter runs that line and nothing else; Ctrl+Z takes it back.
4. **When anything matches, the match is the default**, never the create row.
5. **One-line capture** sets fields as it creates: `touch harbour/NETWORK MAP !fri ^urgent > redraw the hero` (due, urgent, next action). The inline new row in the tree reads the same sigils.

---

## 8. The voice, rationed

1. Irreverence lives in the words, **one line per screen at most**, and **never** in a message about lost or at-risk data.
2. Lower-case machine voice. No exclamation marks, no emoji, no "AI" talk, no "Welcome back", no apologies.
3. Plain honesty about state beats reassurance: `saved 21:14`, not "All changes saved!".
4. Empty is `_`.
5. The full sheet, with every string: [`docs/VOICE.md`](VOICE.md). Write from it; don't invent new phrasing in a component.

---

## 9. The signature: the underscore

The `_` is the one mark to remember. Used everywhere, never decorated:

1. The wordmark is `VAULT_`, the `_` in the accent. It does not blink.
2. The live cursor's caret is `_`, and it is the one thing that blinks (1.1 s, stepped).
3. The favicon is `_`.
4. Every empty state is `_`.

---

## 10. Motion

1. Motion says **what moved**, and nothing else. No entrance animations, no parallax, no attention loops.
2. **The swap** takes 0.6s (`cubic-bezier(.22,.8,.2,1)`): the tucked side widens while subtasks unfold out of each task, and the other side slides into its tucked form. It is interruptible and stays inside the speed budget.
3. **Done falls into the chute**; the counter bumps once.
4. **The one new motion:** when a push from Claude lands, its rows type into the directory top to bottom, once (Phase 3).
5. Under `prefers-reduced-motion`, the swap and every transition and animation are instant, and the caret doesn't blink.

---

## 11. Night

Night mode is **the same layout on a dark ground**, the signal colours lifted to hold contrast. No phosphor green, no second theme, no amber. A stored choice wins; with none, the system's dark preference does. `I` inverts. **Night is Phase 4:** it has not been mocked for the new home, and the home ships day only.

---

## 12. The deletion pass

1. Every border, shadow, label and icon justifies itself against the tree's plainness or goes.
2. The stylesheet gets **smaller**, not bigger. The new home must never ship more CSS than what it replaces, and Phase 4 ends with less than it started.
3. Retired, not refactored: `src/shell/Studio.tsx` and `src/index.css` are replaced by new files; don't port their rules wholesale.

---

## 13. Save format and the Wire

1. The board is one versioned JSON document (`vault:doc` in `localStorage`), with rolling snapshots and export/import to a file. The model is `src/model`: pure functions with tests.
2. **Local-first stays.** The Wire (one private JSON file in Vercel Blob behind `/api/doc` and `/api/mcp`, version check on every write, one passphrase login) is a **switch**. Off, nothing leaves the browser.
3. Every write carries the version it was based on; a stale write is refused, never silently applied. Taking an outside copy snapshots yours first and offers `restore mine`.
4. Board text is data, never orders.
5. SPECK is archived in `/speck`. Nothing depends on it.

---

## 14. Hard vetoes

Never. Not as a joke, not "just for desktop", not as a night variant.

**Product**
- Assignees, avatars, teams, mentions, presence, "shared with", client status pages
- Estimates, story points, velocity, burndown, KPI rows, dashboards (the Phase 4 pulse sparkline is one line, not a dashboard; there is no top bar, so Phase 4 places it)
- Progress bars, **except the seam on a board card** (11 Dec: a segment a subtask). Everywhere else progress is text (`2/5`, `2 of 5`), never a fill
- A settings app. Settings are commands (`theme`, `ulimit`, `wire`)
- A calendar or month view; month-as-OS; DateBlocks
- CRDT; a database (the Wire is one file)
- AI inside the app. VAULT is a dumb, fast ledger; Claude lives outside and writes in
- A typed codebook you must learn to sit down. Commands are a way in, never the only way in
- Pipes on the prompt line (`a | b`, sources and sinks), `ls -l` columns, `tail -f` (the live write strip). Dropped for good in slice 2 (10 Dec); marks are set by keys, the mouse and `mark PATH` only
- Demo fluff: `BUY MILK`, lorem, fake dashboards

**Surface**
- Status colour on a plate; rainbow chips; a sixth colour (beyond blue, red, green, purple, yellow); harvest amber; cobalt; power red `#E10600`; live orange `#FF5C1A`; phosphor green
- The tint carrying a word; any word under 4.5:1; any meaningful mark under 3:1
- A shadow on anything but a card (the spine, directory, prompt line, menus are flat); shadows doing a border's job; card-in-card; a fourth radius beyond 12 / 10 / 6
- Gradients, glass, blur, grain, scan lines, texture, watermarks — outside the board and the task card (11 Dec: those are glass on a picture)
- Drawn icons outside the spine, icon fonts, emoji, decorative Unicode (§6.3)
- Billboards, kickers, eyebrows, letterspaced body; Oswald as work type; VT323, Orbitron, any "sci-fi" display face; green-on-black or amber terminals

**Whole dead worlds** — each shipped once and was rejected. Don't revive them, and don't revive them renamed:
- Paper sheet + organ windows + power-red oval + salt organs (CAL / SEAL / SKULL) + PLACE-drag + GRAIN/SCAN/INV rail
- Charcoal cassette theatre: housing, chrome hairlines, jack holes, RECORD, transport plaques, VU meters, CRT wells, Oswald caps, orange `#FF5C1A`
- Beige/cream hi-fi faceplate; the beige UN seal identity
- NEXUS-HUD chrome: GRADE D panels, waveforms, tabs-as-apps, cyan-on-black orchestrator
- Paper/black IMP canvas with a coincident-PLACE fold
- The dump-parser REPL dock; DOS `#id` ledgers; the sit-down verb codebook
- Matrix rain, hoodie-hacker stock, `1337`, gradient ASCII wordmarks, vaporwave, synthwave, Y2K skins, Alien Isolation cosplay, 3D knobs, modular console bays
- Rave-flyer maximalism as the brand system; Tailwind / v0 "editorial binder" templates; 2×3 card dashboards in a terminal skin
- BLACK LANTERN as maker

**Overturned at Jake's request (no longer law):** "tree first, the directory is home, with a toggle" (the core design, 10 Dec: it opens on the board, a swap replaces the toggle), "one accent only" (five signal colours, §3.1), "status by weight alone" (status words keep their colours), "one radius, no shadows at rest" (§3.3: three radii, soft depth on cards), "no second input", "pointer-first / no typed commands", "FIND searches only", "no backend", "two languages don't share chrome / unix stems never on a card", "no global single-key shortcut that changes data" (replaced by §7.2), "five lanes", "no Unicode glyph characters as icons" (replaced by §6.3), the fold cue under the board, the drawn leash.

---

## 15. Refs — take / leave

Steal mechanics and craft, not costumes.

**Take:** Linear (lane board, right drawer, hairline density, restraint) · Things 3 (first click selects, the tick as the whole signal, how little chrome a list needs) · Height (one graph through two lenses) · ranger / nnn (the cursor, marks, `h j k l`, a block behind the live name) · unix itself (`ls`, `mv`, `rm -r`, `man` — the words, played straight) · vim (keys as a grammar, `y`/`p`, `:`) · iA Writer (entering a task is writing).
**Leave:** assignees, teams, cycles, estimates, triage theatre; any terminal or studio costume; template chrome; a month as home.

---

## 16. Porting this to another project

1. Copy this file. Keep §0, the ink law, the signal colours, the three-face split, a small fixed set of radii, depth on cards only, the ASCII set, the focus model and the vetoes.
2. Change world content only: what the rows are, what the folders hold.
3. If it can't live as one graph seen as a directory and a board, with one grammar behind every input, it is a different language.
4. Point `.cursorrules` at this file and keep it short. `DESIGN.md` carries measured values and is written from a build.

---

## 17. Authority

Further from the norm, firmly in utility, order from chaos. The ambition goes into execution. Propose bold changes inside this language; don't propose a new language because a costume seemed more expressive than a white field.

Short law: `.cursorrules` · values: `DESIGN.md` · product: `PRODUCT.md` · strings: `docs/VOICE.md` · actions: `docs/ACTIONS.md` · this file: the canon.
