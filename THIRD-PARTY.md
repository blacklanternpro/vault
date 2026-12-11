# Third-party credits

## crenspire/glass-ui

<https://github.com/crenspire/glass-ui> — "This project is licensed under the MIT License" (its README; read at commit `e74f533`, 14 Oct 2026).

What VAULT took from it is the **recipe**, written again in VAULT's own plain CSS and one small React file; no file of theirs is copied and none of their components is installed:

- the glass material: a clear wash, a hairline rim brightest at two opposite corners, a top highlight, a backdrop that is dimmed and blurred (`src/home/board.css`, `src/home/drawer.css`);
- the bent edge: an SVG displacement map behind `backdrop-filter`, with the three colour channels bent by slightly different amounts (`src/home/lens.tsx`);
- the idea of a budget: glass that falls back to something plain when there is too much of it.

## Fonts

JetBrains Mono, Public Sans, Sofia Sans Semi Condensed, Manrope and Fraunces, all under the SIL Open Font License 1.1, bundled through Fontsource.

## The board's picture

`src/home/wall/alps.jpg` is Jake's own generated image.
