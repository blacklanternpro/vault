# The glass board — design (approved by Jake, 11 Dec 2026)

Where this and an older doc disagree about **the board or the task card**, this wins. The directory, the spine, the prompt line and the one sheet are untouched: mono, raw, flat.

The comp is "Round 9 · the board as a picture" on the design canvas ("VAULT — three looks"), with Jake's own type edits and his notes of 11 Dec.

## Intent

Jake: "The directory should stay mono sans unix nest hell. The board is pure design driven by a need to actually enjoy looking at it. A testament to the aesthetic behind the data." The contrast is the point: raw paper on the left, a picture with the work resting on it in glass on the right.

## What it is

- **The picture.** The board sits on a wallpaper (Jake's alpine image, `src/home/wall/alps.jpg`), dimmed a little, more at the top, so white type reads on snow and sky. It is as wide as the board ever gets and pinned to the board's right edge, so the swap slides the pane over it and never rescales it.
- **Headings claim the column.** Thin Manrope (200, 24px, 2px tracking), white, on a dashed rule the column's width. `Pending` `R&D` `Active` `Done`; the count at the right in the same weight (`2/3` for active).
- **A card is one clear pane with a frosted foot.** The name in the pane (Manrope 500, 14px; a name typed all in capitals is set in title case), under it the subtasks in words, bold (`2 of 5`, `no subtasks`), then the next step. The foot holds the small print: the folder's name, underlined, on the left (and `claude` when Claude wrote it); the clock, `^` and the due word on the right. No pills, no badges, no symbols, no colour per project.
- **The seam is the progress.** The line between pane and foot is a segment per subtask, the done ones lit. (Past twelve subtasks it is one bar in proportion.)
- **The cursor's card turns to white frost**, its type to ink. A hovered card lifts with a white ring and a glint that follows the pointer. A marked card wears a dashed white ring. A loose card wears a solid one.
- **The done stack.** The chute is gone. The done column holds this week's finished cards (since Monday) as small glass tiles named for their folder, a group a day, today first, each tucked a little under the one above. Hover slides a tile out and says the task and the time; a click opens its task card; a tile drags back out to a lane. The whole column takes a drop.
- **The task card** (superseded 12 Dec by [`2026-12-12-task-card.md`](2026-12-12-task-card.md): no serif, sections, a note line) was a sheet of dark frosted glass with a gap all round it, a serif name (Fraunces), the board's sans for the rest. A done card opens on what was done: finished, due (`12 dec, 2d early`), clocked, subtasks, and `send back to pending`.
- **The directory's cursor** is a soft wash with an ink rule under it and a heavier name. Not a black block.
- **No squish.** Nothing scales when pressed.

## The glass, and its budget

Clear wash, a one-pixel rim bright at two corners (a ring only: a gradient under the glass greys the pane), a top highlight, the picture behind dimmed and barely blurred; the foot blurs it properly. In Chromium the pane's edge bends the picture and splits its colours a little (`src/home/lens.tsx`). The recipe and the bent edge follow crenspire/glass-ui (MIT); see `THIRD-PARTY.md`.

**The speed budget still rules.** Past 90 cards in the lanes the glass goes plain (`data-glass="lite"`: no live blur, no bent edge, a steady wash), and the same for `prefers-reduced-transparency`. The lanes' layer is promised for transform only: promised for opacity it becomes its own backdrop and the cards lose the picture.

## Overturned at Jake's request (the board and task card only)

- "No gradients, glass, blur" (LANGUAGE §surface, the vetoes).
- "Progress bars" as a hard veto: the seam on a card is one. Progress is still also said in words.
- "Status colour"/lane colours on the board's heads, and blue for Claude on a card: the board is white type on a picture. Claude is named in the foot. (The directory keeps every colour.)
- The plaque face (Sofia Sans, capitals) on cards and the task card's name.
- The reverse-video cursor in the directory.
- "Marks left behind act with a key" (call 1): a key acts on the marked rows only when its own row is marked.

## Left open

- Dark mode: the board is the same picture; the directory, spine and sheet get their night values in the dark-mode leg.
- A way to choose the picture (one ships). The settings sheet is still paper and mono.
- The phone layout.
