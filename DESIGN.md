---
name: VAULT
description: A mono directory on pale paper beside a board of glass cards on a picture, between a dark spine and a dark prompt line.
colors:
  ground: "#e7e9ed"
  paper: "#f3f4f6"
  sheet: "#fffffe"
  ink: "#16181d"
  quiet: "#565b66"
  line: "#7b808a"
  edge: "#dfe2e8"
  night: "#111318"
  claude: "#0b5fe0"
  late: "#c4291d"
  active: "#0b6337"
  rnd: "#6b3fd4"
  mark: "#ffe27a"
typography:
  mono:
    fontFamily: "JetBrains Mono Variable, ui-monospace, monospace"
  board:
    fontFamily: "Manrope Variable, system-ui, sans-serif"
rounded:
  task-card: "18px"
  card: "14px"
  slim: "10px"
  tile: "5px"
spacing:
  spine: "52px"
  directory-tucked: "300px"
  board-tucked: "292px"
  prompt: "38px"
  task-card-width: "420px"
---

# Design values

What is in `src/home/*.css`, and nothing that isn't: a test checks that every colour here is there. The rules these serve are in [`docs/LAW.md`](docs/LAW.md). Contrast is the WCAG 2 ratio.

## Colour on paper

The directory, the sheets, menus and pickers. Tokens are custom properties on `.home`.

| Token | Value | For | On the paper | On a sheet | On the cursor's wash |
| --- | --- | --- | --- | --- | --- |
| `--ground` | `#e7e9ed` | behind everything | | | |
| `--sheet` | `#f3f4f6` in the directory, `#fffffe` elsewhere | the paper; sheets, menus, pickers | | | |
| `--ink` | `#16181d` | words | 16.14 | 17.75 | 14.34 |
| `--quiet` | `#565b66` | second words: counts, dates, hints | 6.19 | 6.81 | 5.50 |
| `--claude` | `#0b5fe0` | the `←`, the caret, focus, a drop | 5.12 | 5.63 | 4.55 |
| `--late` | `#c4291d` | late, urgent, over the cap | 5.18 | 5.70 | 4.60 |
| `--active` | `#0b6337` | active, the clock | 6.69 | 7.35 | 5.94 |
| `--rnd` | `#6b3fd4` | r&d | 5.81 | 6.39 | 5.16 |
| `--mark` | `#ffe27a` | behind a search match; ink on it 13.88 | | | |
| `--line` | `#7b808a` | stems and marked rows. **Never a word** | 3.60 | 3.96 | 3.20 |
| `--edge` | `#dfe2e8` | hairlines between parts | | | |

The cursor's wash is `#e4e7ed`; the hover wash `#dfe6f3`. On the hover wash `--claude` is 4.49, so no word is set in it there; the arrow sits outside the wash.

## Colour on the dark strips

The spine and the prompt line, on `--night` `#111318`.

| Value | For | Contrast |
| --- | --- | --- |
| `#ffffff` | what is typed, an icon in use | 18.58 |
| `#aeb3bc` | icons at rest, hints, messages | 8.83 |
| `#5b9bff` | the caret, the focus line, the `_` | 6.70 |
| `#6ea4ff` | `jake@vault` | 7.45 |
| `#9cc0ff` | what Enter will do | 10.08 |
| `#ff8a7a` | refused, or not saved | 8.11 |
| `#7d828c` | the placeholder | 4.82 |

Buttons there sit on `#25282f`.

## Colour on glass

White type. What keeps a colour is lightened: late and urgent `#ffb9b1`; the clock `#9be8c0`, its dot `#6fdca6`. On the task card also Claude's `←` `#b8d2ff`, r&d `#d2c3ff`, active `#9be8c0`, second words `#d3d8d5`. The cursor's card turns to white frost with ink `#12151a` on it.

## Glass

| Part | Wash | Behind it |
| --- | --- | --- |
| the picture | a dark veil: 50% at the top, 20% at a quarter, 14% at 60%, 30% at the foot | `src/home/wall/alps.jpg` |
| a card's pane | `rgba(6, 14, 11, 0.14)` | `blur(2px) saturate(150%) brightness(0.64)` |
| a card's foot, 32px | white, 20% to 12% | `blur(18px) saturate(160%) brightness(0.88)` |
| the cursor's card | `rgba(250, 251, 252, 0.84)` | `blur(10px) saturate(150%)` |
| a done tile | white 14% | `blur(8px) saturate(150%) brightness(0.74)` |
| the task card | `rgba(10, 16, 14, 0.46)` | `blur(26px) saturate(150%) brightness(0.58)` |

A card's rim is 1px, white 78% at two corners and 10% between. The seam above its foot is 2px, a segment a subtask, white when done and 24% when not; past 12 subtasks it is one bar.

Plain glass, past 90 cards: no blur, panes `rgba(16, 26, 22, 0.66)`. For reduced transparency: 0.86, and the task card solid `#141b18`, as it is below 900px.

## Type

| Where | Setting |
| --- | --- |
| directory | mono 13px on 26px lines; names 500, folders 700 |
| prompt line | mono 12.5px |
| sheets | mono 13px on 30px rows; titles 700 |
| menus, pickers | mono 12px on 22px rows |
| lane heading | Manrope 800, 22px capitals; its number 10.5px, its count 300 at 17px |
| project name over the board | Manrope 800, 12.5px capitals |
| card | name 500 at 14px; second line 12px; foot 600 at 11.5px |
| slim card, done tile | 13.5px; 600 at 11px |
| task card | name 700 at 26px (22px below 900px); body 14.5px; subtasks 14px |
| task card, mono parts | labels 600 at 10.5px capitals; path, counts and stamps 11.5px; brief 12px, prompt 12.5px |

## Sizes

- **Spine** 52px; buttons 36px, the `_` tile 30px. **Prompt line** 38px.
- **Directory** 300px tucked. Open, the folder column is 132 to 240px and the task column 318 to 460px, each as wide as its longest line (`columns.ts`); subtasks keep 220px. Stems 1.25px; the path to the cursor 2px.
- **Board** 292px tucked. Lanes 244px, done 132px, 24px between. Cards 96px tall, slim cards 40px, done tiles 24px.
- **Task card** 420px, 10px clear of every edge. **Sheets** 420px, edge to edge. Below 900px both are the screen's width less 8px a side.
- **Corners** task card 18px, card 14px, slim card 10px, menu 6px, tile 5px.
- **Targets** at least 24px each way.

## Motion

| What | How |
| --- | --- |
| the swap | 0.6s `cubic-bezier(0.22, 0.8, 0.2, 1)`: only the two panes' widths move |
| the task card and sheets coming in | 0.25s, the same curve |
| a card under the pointer | 0.18s, up 2px |
| a menu | 0.12s |

Under reduced motion every one of these is 0s.
