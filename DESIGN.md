---
name: VAULT
description: One person's ledger as a directory and a card board side by side on a cool light field, a dark spine and prompt line, blue for Claude's mark.
colors:
  ground: "#e7e9ed"
  sheet: "#fffffe"
  paper: "#f3f4f6"
  ink: "#16181d"
  night: "#111318"
  line: "#7b808a"
  claude: "#0b5fe0"
  late: "#c4291d"
  active: "#0b6337"
  rnd: "#6b3fd4"
  mark: "#ffe27a"
  quiet: "#565b66"
  edge: "#dfe2e8"
  raised: "#25282f"
  icon: "#aeb3bc"
  caret: "#5b9bff"
typography:
  plaque:
    fontFamily: "Sofia Sans Semi Condensed Variable, Public Sans Variable, sans-serif"
    fontWeight: 700
    letterSpacing: "0.02em"
  mono:
    fontFamily: "JetBrains Mono Variable, ui-monospace, monospace"
    fontWeight: 400
  typed:
    fontFamily: "Public Sans Variable, system-ui, sans-serif"
    fontWeight: 400
rounded:
  card: "12px"
  slim: "10px"
  inner: "6px"
spacing:
  spine-width: "52px"
  dir-tucked: "300px"
  brd-tucked: "292px"
  prompt-height: "38px"
  card-height: "88px"
  slim-card-height: "40px"
  task-card-width: "420px"
  dir-column-open: "52px 132px 318px"
  dir-column-tucked: "0 96px 150px"
  swap: "0.6s cubic-bezier(.22,.8,.2,1)"
components:
  spine:
    backgroundColor: "{colors.night}"
    width: "52px"
  prompt-line:
    backgroundColor: "{colors.night}"
    textColor: "#ffffff"
    height: "38px"
  card:
    backgroundColor: "{colors.sheet}"
    textColor: "{colors.ink}"
    height: "88px"
  card-cursor:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.sheet}"
---

# Design System: VAULT (spine, directory, board)

The rules are in [`docs/LANGUAGE.md`](docs/LANGUAGE.md); the design they follow is [`docs/superpowers/specs/2026-12-10-vault-core-design.md`](docs/superpowers/specs/2026-12-10-vault-core-design.md) ("Call 1", approved 10 Dec). This file is the values. Exact CSS for the layout is the reference mock, [`round3-live.dc.html`](docs/superpowers/specs/mocks/round3-live.dc.html); the build is `src/home/*.css` (1,600 lines at most). Strings: [`docs/VOICE.md`](docs/VOICE.md). Actions: [`docs/ACTIONS.md`](docs/ACTIONS.md).

Two builds live in this repo during Phase 2:

- **The new home** at `/`: new files beside the old screen. Every value above and in §1–§8 is for it. It is **day only**; night is Phase 4.
- **The retiring shell** at `/classic/`: `src/shell/*` and `src/index.css`. Its values are listed in §9 so nobody ports them by accident. Don't refactor it; don't add to it.

## 1. North star

**"The directory, played straight."** A cool near-white field, hard thin lines, a tree you can drive with the mouse, the keys or a line of shell, and a board of cards beside it. Two sides, one set of rows. Character comes from who wrote what (the blue `←` is Claude's), from real state shown plainly, and from a voice used once a screen.

- Three columns: a dark icon spine, the directory, the board. The prompt line runs along the foot. It opens with the board open and the directory tucked; clicking the tucked side swaps them.
- Cards are the only things with soft depth. The spine, the directory and the prompt line stay flat.
- Five signal colours, each with one job: blue Claude, red late, green active, purple r&d, yellow search marks.
- No toggle for the two sides anywhere. No project toggles. No numbers or labels in the spine.

## 2. Colour

Day only. Tokens are named once here, and `src/home/home.css` uses the same names as custom properties on `.home`.

### 2.1 Tokens and measured contrast

Contrast is the WCAG 2.x ratio (relative luminance of the sRGB values, `(L1 + .05) / (L2 + .05)`), computed in a few lines of node for every text and ground pair the frame uses. A word must clear **4.5:1** on the ground it sits on; a mark that carries meaning **3:1**. Every pair below passes; nothing was changed to make it pass.

| Token | Value | Job |
| --- | --- | --- |
| ground | `#e7e9ed` | the field: the board, the tucked directory, the gaps |
| sheet | `#fffffe` | popups (the prompt's menu) and the settings sheet |
| paper | `#f3f4f6` | the directory pane: a cool off-white, set as the pane's own `--sheet` (12 Dec: the full white was a harsh expanse) |
| ink | `#16181d` | primary text; the cursor plate and the cursor card (sheet text on it) |
| night | `#111318` | the spine and the prompt line |
| line | `#7b808a` | hairlines and the directory's drawn stems. **A mark, never a word** |
| claude | `#0b5fe0` | the `←` after a row Claude wrote and you haven't touched; focus ring. Never a name, a stem or a fill |
| late | `#c4291d` | late, over cap (`4 of 3`), urgent |
| active | `#0b6337` | the ACTIVE status word |
| rnd | `#6b3fd4` | the R&D status word |
| mark | `#ffe27a` | the search match highlight. **Search marks only** |
| quiet | `#565b66` | secondary words: counts, meta, path lines, hints, pending and done words |
| edge | `#dfe2e8` | a card's edge and the directory's right rule. Verbatim from the mock; not in the plan's list |
| raised | `#25282f` | the spine's `_` tile and the hover plate of a spine button. Verbatim from the mock |
| icon | `#aeb3bc` | a spine icon at rest. Verbatim from the mock |
| caret | `#5b9bff` | the prompt's caret and its focus rule, and the `_` in the spine tile. Verbatim from the mock |

**Words on the light grounds**

| Text | on ground `#e7e9ed` | on sheet `#fffffe` | other |
| --- | --- | --- | --- |
| ink | 14.61 | 17.75 | 13.88 on mark |
| quiet | 5.60 | 6.81 | 5.25 on edge |
| claude | 4.63 | 5.63 | 5.63 sheet text on a claude fill; 4.63 ground text on it |
| late | 4.69 | 5.70 | |
| active | 6.05 | 7.35 | |
| rnd | 5.26 | 6.39 | |

The cursor plate: sheet on ink 17.75, ground on ink 14.61.

**Words and marks on the dark strips** (`night` `#111318`)

| Colour | on night | on raised `#25282f` | Job |
| --- | --- | --- | --- |
| `#ffffff` | 18.58 | 14.76 | prompt text; spine icon on hover |
| icon `#aeb3bc` | 8.83 | 7.01 | spine icons at rest, prompt hints |
| caret `#5b9bff` | 6.70 | 5.32 | caret, focus rule, the spine's `_` |

**Marks (3:1):** `line` on ground 3.26, on sheet 3.96. These are the stems; the 2px path to the cursor is drawn in `night`. The marked look (§5) is drawn in `line` too: on the sheet (the open directory) 3.96, on the ground (the tucked directory, the ring around a card) 3.26, on the hover wash `#dfe6f3` 3.16.

**Not allowed, because they fail:** `quiet` on `night` (2.73), `late` on `night` (3.26) and `claude` on `night` (3.30). On the dark strips use `#ffffff`, `icon` or `caret`. A word set in `claude` on a hover wash `#dfe6f3` is 4.49, a hair under: on a hovered row keep the word in `ink`, or hold the wash lighter than `#dfe6f3`.

**Values the mock has that the tracks must check before using as words.** The mock sets a struck done row in `#6c717b` (4.90 on sheet, but 4.03 on ground and 3.91 on the hover wash: use it only on the sheet, or darken it to `quiet`), the free-slot and chute grounds `#dcdfe5` / `#d6d9e0` (with `quiet`: 5.10 / 4.82, passes), and prompt hints `#ff8a7a` and `#9cc0ff` on `night` (8.11 / 10.08, passes). The placeholder `#7d828c` on `night` is 4.82.

### 2.2 Rules

1. **Five signal colours and no more.** Blue (claude), red (late), green (active), purple (rnd), yellow (mark). Yellow is for search marks and nothing else. A sixth saturated colour is cut.
2. **Status keeps its colour, on the word.** Green and purple colour the status word (lane plaque, status word, task card plaque). Never a card fill, border, row background or chip. The one ink-filled card is the cursor's (`#17191e`); Who wrote it is the `←` mark, never a colour on the card or the row.
3. **`line` is a mark.** If a word is set in `line`, it is the wrong token.
4. **Ground decides the pair.** Check a word against the ground it sits on, not against the page.
5. **Night** (Phase 4) has not been mocked. Don't ship a dark variant of the home before it is.

## 3. Type

Faces (self-hosted through Fontsource, variable weights): **JetBrains Mono Variable** (`@fontsource-variable/jetbrains-mono`), **Sofia Sans Semi Condensed Variable**, **Public Sans Variable**. No fourth face.

| Role | Face | Size / line | Notes |
| --- | --- | --- | --- |
| directory (all of it) | mono | 13 / 26 | names weight 500, folders 700; stems 1.25px `line` (a draft's lines in `inbox/`: the same stems, dashed, until filed) |
| prompt line, hints, counts | mono | 12.5 / 12 | |
| card name (Jake) | plaque | 16.5 / 1.1 | caps, .02em |
| slim card name | plaque | 15 | caps, .02em |
| card path line | mono | 11.5 | `quiet` |
| card meta | mono | 12 | |
| lane head | sans | 13 | 700; status word in its colour; count `2 of 3` |
| anything typed at length (task card fields) | sans | 14 | |

Rules: caps are names; numbers beside names are `tabular-nums`; size plaques by measured ink width.

## 4. Layout (desktop, ~1440)

- **Spine:** 52px, `night`, padding `14px 8px`, buttons 36px (the `_` tile 30px), 6px apart; the keys sheet, the settings cog and the link to `/classic/` sit at the foot.
- **Directory:** tucked 300px, open `100% − 292px`. Columns open: 52px, then the folder column 132 to 240px and the task column 318 to 460px, each as wide as its longest line on screen (counted in characters, `src/home/columns.ts`, plus 30px for the least of the rule after it and the cursor's own room). A search never moves them; on a narrower window the task column gives way before the subtasks lose 220px. Tucked 0 / 96 / 150px. Subtasks fold away tucked.
- **Board:** open `100% − 300px`, tucked 292px. Card 88px tall, slim card 40px, free slot 88px, done slot 44px. Tucked: ACTIVE as slim cards plus the free slot, R&D and pending as piles (the top card, then edges of the rest at 7px steps), done as a slot.
- **The swap:** `0.6s cubic-bezier(.22,.8,.2,1)` on width, with subtasks unfolding as the directory widens. The tucked side's ground is a click target; it is off while a drag is on, and anything live on the tucked side sits above it.
- **Prompt line:** 38px, `night`, padding `0 8px 0 16px`, gap 10px. Focus draws a 2px `caret` rule along its top edge.
- **Task card:** 420px wide, over the board from the right; it slides in over 0.25s `cubic-bezier(.22,.8,.2,1)` (`dw-in`).
- **The sheet:** the same 420px frame and the same slide, where the task card comes in. Settings, snapshots, wire, time, review and the report paste open in it; one sheet or the task card at a time, never both. A mono title (13px, 700) over a list of 30px rows that the keys walk; a row under the keys or the pointer reads in reverse (`ink` plate, white text), as the menu's does.
- **Below 900px** (a stopgap; the phone is its own build): the spine and the directory at its full width, padding `16px 14px`. No board, no swap. Folders, tasks and subtasks stack on one set of stems, 20px a step; names wrap and are never cut, and the words after a name wrap under it together. The task card and the sheets are the screen's width less 8px each side; the card is solid `#141b18`, its name 22px. The prompt line drops `jake@vault`.

## 5. Shapes and surface

- **Cards:** `sheet`, 1px `edge`, radius 12px, a soft lift (`0 6px 12px -10px rgba(17,19,24,.4)`). Slim cards 10px. Who wrote a card changes nothing about it but the `←` in its foot.
- **The cursor's card** is ink-dark (`#17191e`, sheet text). **The cursor row** in the directory is a plain reverse-video block (`night` plate, white text) ending in `_`.
- **Sunken things:** the done chute and the done slot (`#d6d9e0`, inset shadow); the free slot `#dcdfe5`.
- **Spine, directory, prompt line:** flat. No shadow.
- **Drop targets** outline in `claude` with a faint blue wash while a drag is on.
- **Marked rows and cards** (slice 2, call 4) have a quiet look of their own, all in `line` `#7b808a`: a row gets a 3px bar at its left edge (`box-shadow: -4px 0 0 -1px`) and a 1px dotted ring on its name (offset 1px); a card a 2px dashed ring (offset 2px). Never `claude` blue, never the search yellow, never ink-filled (that is the cursor), never a fill. The prompt line says how many: `3 marked · esc clears`, in `icon` on `night` (8.83).
- **The running clock:** a 6px dot in `active` and the time (`0:42:10`) in mono `active` after the name, on the running task's row and card. `active` on the sheet 7.35, on the ground 6.05. On the cursor's ink card the time turns white and the dot stays green: 2.39 on `#17191e`, under the 3:1 mark floor (the white time carries the clock there; for Jake's feel check). The spine's `_` tile carries the same dot while a clock runs, ringed 1.5px in `icon` (8.83 on `night`, 7.01 on `raised`) so it reads on the dark strip.
- **Hover** lifts a card 3px with a 2px ink ring; the matching directory row takes a `#dfe6f3` plate.

## 6. Motion

| Motion | Value |
| --- | --- |
| the swap | 0.6s `cubic-bezier(.22,.8,.2,1)`; width, fold, and the tucked board's layout |
| hover, drop outline | 150–200ms |
| caret blink | 1.1s stepped (the live caret only) |

`prefers-reduced-motion: reduce` sets `--t: 0s` and every transition and animation under `.home` to 0.

## 7. Components

- **Spine:** `_` tile (top of the vault; the clock's dot while one runs), find, inbox (a dot when a report or a draft waits), tonight, dusted; at the foot the keys sheet, the settings cog (icon only; white while the settings sheet is open) and the old board. Inline SVG line icons, 20px, `icon` at rest, white on `raised` at hover. Every button has a sentence-case `aria-label` ([`docs/VOICE.md`](docs/VOICE.md) §4).
- **Directory:** see §3–4. `tonight/` and `inbox/` first. A row Claude wrote ends in one `←` in `claude`, a character's gap after its last word; its name, stems and status words are drawn like any other's. `^` and a late word are `late` on every row.
- **Board:** lanes grouped by project, the folder name once above its group; the ACTIVE head `2 of 3`, red `4 of 3`; the done chute with today's count.
- **Prompt line:** `~/harbour $` (path), the one input, the say at the right end with its `undo`. Left of the hint, a held offer (`restore mine`, `redo`) and the marked count keep their own quiet marks, which the next message does not replace. While the confirm is up it reads `this takes 14 things with it. sure?`.
- **Task card:** 420px, over the board. Plaque labels, sans body.
- **Sheet:** 420px, in the task card's place and motion (§4). Mono title, mono rows; the timesheet is a real table; the report paste is a text area, a checklist and one `apply` button.

## 7a. The glass board (11 Dec) — the board and the task card only

The look is [`docs/superpowers/specs/2026-12-11-glass-board.md`](docs/superpowers/specs/2026-12-11-glass-board.md); the values live in `src/home/board.css` and `src/home/drawer.css`. Sections 2 to 7 still hold for the directory, spine, prompt line and sheet.

| Thing | Value |
| --- | --- |
| The picture | `src/home/wall/alps.jpg`, cover, under a dark veil: 50% at the top, 20% at a quarter, 14% at 60%, 30% at the foot |
| Board type | Manrope Variable. Heading 800 / 22px caps, a 500 / 10.5px figure before it (01 to 04), the count 300 / 17px after a dash, a 28px `+` at the far end; card name 500 / 14px; card small print 600 / 11.5px; subtasks in words 700 / 12px |
| Column lines | one solid hairline (white 62%) under all four headings, first column to last; a 1px line (white 34% to 20%) in the middle of each gap, from under the rule to the foot of the board |
| Board project name | Manrope 800 / 12.5px caps, white, top left of the board in the 28px row level with the directory's label; shown only when one project is selected; it sits above the headings and moves nothing |
| Task card type | No serif. Name Manrope 700 / 26px, white; Claude's `←` 20px after it, 14px after a subtask, `#b8d2ff`; status words 500 / 13px, 700 and underlined when they hold; section labels JetBrains Mono 600 / 10.5px caps, 0.13em; metadata labels and the count mono 500 / 11.5px; body 14.5px Manrope; brief and prompt mono 12 to 12.5px |
| Task card parts | a hairline (white 14%) between sections; tick box 16px, radius 4.5, white when ticked; progress bar 2px; buttons 30px high, radius 8, a 1px white 32% outline, all alike; the note line in a foot strip under a hairline |
| Card | 244 × 96, radius 14. Pane: wash `rgba(6,14,11,.14)`, backdrop `blur(2px) saturate(150%) brightness(.64)`. Foot: 32px, wash white 20%→12%, backdrop `blur(18px) saturate(160%) brightness(.88)`. Rim 1px, white 78% at two corners, 10% between. Shadow `0 20px 36px -20px rgba(0,0,0,.55)` |
| Seam | 2px, a segment a subtask (2px gaps), lit `#ffffff`, unlit white 24% |
| Cursor's card | pane `rgba(250,251,252,.84)` over `blur(10px)`, type `#12151a` |
| Done tile | 132 × 24, radius 5, tucked 7px under the one above; wash white 14%, backdrop `blur(8px) brightness(.74)`; type 600 / 11px |
| Task card | 420 wide, 10px clear of every edge, radius 18; `rgba(10,16,14,.46)` over `blur(26px) saturate(150%) brightness(.58)` |
| Late on glass | `#ffb9b1`; on the white cursor card the usual `late` |
| Directory paper | `#f3f4f6`. On it: ink 16.14, quiet 6.19, claude 5.12, late 5.18, active 6.69, rnd 5.81; `line` (stems) 3.60 |
| Directory cursor | wash `#e4e7ed` (claude 4.55 and late 4.60 on it), a 2px ink rule under it, name 700 |
| Directory hover | wash `#dfe6f3` behind the name only (Claude's `←` sits outside it); a field typed in place is `#ffffff` |
| Glass budget | more than 90 cards in the lanes, or `prefers-reduced-transparency`: no backdrop-filter; pane `rgba(16,26,22,.66)` (`.86` for reduced transparency) |

Measured on the built app over the picture's brightest parts (snow, sky): card name 11:1 or better, small print in the foot 6.5:1 or better, headings 7:1 or better.

## 8. Do / don't

Do: put a word on a ground it clears (§2.1) · set the whole directory in mono · say who wrote it with the `←`, never with a colour on the name · put status ink on the word only · keep soft depth for cards · hold the reduced-motion block for every new transition · measure before you set a value.

Don't: add a sixth colour · use yellow for anything but search marks · set a word in `line` · put a shadow on the spine, directory or prompt line · colour a card by status · add a progress bar · add a toggle between the two sides · let opening the task card move a lane · port a rule from `index.css` without a reason.

## 9. The retiring shell's values (`src/shell`, `src/index.css`) — reference, don't port

Kept at `/classic/` until Jake kills it. Values as shipped:

| Thing | Retiring value | New home |
| --- | --- | --- |
| ground | `#f2f3f6` | `#e7e9ed` |
| surface | `#ffffff` | `#fffffe` |
| ink | `#151515` | `#16181d` |
| ink-2, ink-3 | `#666a70`, `#83878e` (3.61 on white, a word at 3.25 on the ground) | `quiet` `#565b66`; there is no ink-3 |
| accent | `#0b6ef3`, deep `#0a5cdd` | `claude` `#0b5fe0` |
| urgent | `#d92c20` | `late` `#c4291d` |
| status inks | rnd `#7a4ddb`, done `#157f4a` | rnd `#6b3fd4`, active `#0b6337` |
| night | shipped in `src/index.css` | Phase 4 |
| radii | 8 slab/control, 6 mark, 5 row, 4 tick, 50% | cards 12, slim 10, inner 6 |
| type | display 32/32, headline 17/22, title 15.5/20, body 13.5/20 | §3 |
| layout | top bar 69px, five lanes of 196px, drawer 286px over the board | §4 |
| mono | `ui-monospace, SFMono-Regular, Menlo, Consolas` | JetBrains Mono Variable |
| icons | inline SVG, 1.3–1.8px stroke | spine only; characters elsewhere |
| motion | drawer arrival 170 ms; lane slide; leash | §6 |
| shadow | airborne `0 8px 20px rgb(21 21 21 / .13)`; focus halo | cards only; focus is a `claude` outline |
| retired with it | five lanes, the leash and jacks, the fold cue, filter chips, the `+ New` button, the notes tape, the Tonight shelf's dim, the top bar, the tree/board segment | |
