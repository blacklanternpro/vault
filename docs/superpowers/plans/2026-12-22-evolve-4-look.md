# Phase 4, The look: implementation plan

> **Gated.** Build a task only after Jake approves its mock. The mocks are the source for exact values; this plan holds what they can't show.

**Goal:** raw paper on the left, a living picture on the right, each finishing its own idea.

**Architecture:** CSS and small component changes in `src/home`. Pictures are static files with a manifest. No new dependencies.

**Spec:** the approved mock canvas, linked here on approval. **Global constraints:** Phase 1's, plus: the swap stays at a 17.5 ms median frame on 1,000 rows, and text over every shipped picture clears 4.5:1, measured by pixel, shadows not counted.

## Review focus

1. A 46-card lane beside a 3-card one, scrolled to the bottom.
2. Window widths between 900 and 1100 px.
3. A picture that is mostly snow or sky.
4. A project whose picture fails to load.
5. A forty-word task name.

---

### Task 1: Lanes that use the room
Lanes share the width, 220 to 400 px, done 132 to 240 px. Headings stay put; each lane scrolls alone. Card names wrap to two lines and show as typed. The glass lens is drawn to the card's real size. With one project selected its name leaves the card feet. `no subtasks` goes. Files: `board.css`, `Board.tsx`, `Card.tsx`, `lens.tsx`, `title.ts`.

### Task 2: The card says it once
Path once, status once, next step and subtasks above the description, empty sections behind one quiet `add` line. Files: `Drawer.tsx`, `drawer.css`.

### Task 3: One family of surfaces
What opens over the board wears the task card's glass; what opens over the directory wears its paper. Right-click menu cut to ten in three groups. Files: `sheet.css`, `prompt.css`, `Menu.tsx`.

### Task 4: Pictures
`public/wall/*.webp` at 1600 and 2560 px, under 250 KB and 450 KB. `src/home/walls.ts`: `wallFor(project: Node | null, now: Date): Wall`. A project's picture is chosen in its menu and kept as `wall` on the folder row (schema 4). Cross-fade 0.6 s, none under reduced motion. The veil is set per picture by a script that measures the worst text contrast.

### Task 5: Light by the hour
Four grades (morning, noon, dusk, night) laid over the picture as colour and brightness, not new files. The directory's paper goes to dark paper at night. Follows the clock, or fixed in settings.

### Task 6: Keys
One Tab stop per pane, arrows inside. First card within five Tabs. Files: `Row.tsx`, `Card.tsx`, `Home.tsx`.

### Task 7: The phone
Its own plan, after the connector is live.
