/*
 * The bent edge of a glass card: an SVG filter the card's pane names in its
 * backdrop-filter (Chromium; other browsers ignore that one declaration and
 * keep the plain blur). A displacement map, red across and green down, holds
 * the picture still in the middle and pulls it inward along a band at each
 * edge; the three colours are bent by slightly different amounts, so the rim
 * splits the light a little.
 *
 * The technique (an feImage displacement map behind backdrop-filter, with a
 * per-channel split) follows crenspire/glass-ui's liquid filters
 * (https://github.com/crenspire/glass-ui, MIT). See THIRD-PARTY.md.
 */

/** The card's size on the open board (board.css `.bk-lane`, `.bk-full`): the map is drawn for it. */
const CARD_W = 244
const CARD_H = 96
const BAND = 16
const BEND = 44

/** One axis of the map: full at the near edge, easing to the still middle, mirrored at the far edge. */
function stops(size: number, channel: 'r' | 'g'): string {
  const band = BAND / size
  const ease = [0, 0.12, 0.26, 0.42, 0.6, 0.8, 1]
  const colour = (v: number) => (channel === 'r' ? `rgb(${v},0,0)` : `rgb(0,${v},0)`)
  const near = ease.map((t) => [band * t, Math.round(127.5 + 127.5 * (1 - t) ** 1.6)] as const)
  const far = [...ease].reverse().map((t) => [1 - band * t, Math.round(127.5 - 127.5 * (1 - t) ** 1.6)] as const)
  return [...near, ...far].map(([at, v]) => `<stop offset="${at.toFixed(4)}" stop-color="${colour(v)}"/>`).join('')
}

/** The displacement map for a `w` × `h` pane, as a data URI. */
function lensMap(w: number, h: number): string {
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" preserveAspectRatio="none"><defs>` +
    `<linearGradient id="x" x1="0" y1="0" x2="1" y2="0">${stops(w, 'r')}</linearGradient>` +
    `<linearGradient id="y" x1="0" y1="0" x2="0" y2="1">${stops(h, 'g')}</linearGradient></defs>` +
    `<rect width="${w}" height="${h}" fill="url(#x)"/><rect width="${w}" height="${h}" fill="url(#y)" style="mix-blend-mode:screen"/></svg>`
  return `data:image/svg+xml,${encodeURIComponent(svg)}`
}

const ONLY = { r: '1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0', g: '0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0', b: '0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0' }
const SPLIT = [['r', 1], ['g', 0.86], ['b', 0.72]] as const

const MAP = lensMap(CARD_W, CARD_H)

/** The filter itself, once on the page (Board): `url(#vault-lens)`. */
export function LensDefs() {
  return (
    <svg className="bk-defs" aria-hidden="true" width="0" height="0">
      <filter id="vault-lens" x="0" y="0" width="100%" height="100%" colorInterpolationFilters="sRGB">
        <feImage href={MAP} x="0" y="0" width={CARD_W} height={CARD_H} preserveAspectRatio="none" result="map" />
        {SPLIT.map(([c, k]) => [
          <feDisplacementMap key={`d${c}`} in="SourceGraphic" in2="map" scale={BEND * k} xChannelSelector="R" yChannelSelector="G" result={`d${c}`} />,
          <feColorMatrix key={c} in={`d${c}`} type="matrix" values={ONLY[c]} result={c} />,
        ])}
        <feBlend in="r" in2="g" mode="screen" result="rg" />
        <feBlend in="rg" in2="b" mode="screen" />
      </filter>
    </svg>
  )
}
