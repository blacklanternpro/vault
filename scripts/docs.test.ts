import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'

/* The docs keep to what is there: every link between them works, and DESIGN.md names no colour the CSS lacks. The archive is left as it was. */

const ROOT = fileURLToPath(new URL('..', import.meta.url))
/** Not ours, not kept, or not to be touched. */
const SKIP = new Set(['node_modules', 'dist', 'test-results', 'playwright-report', '.git', '.agents', 'archive'])

function docs(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    if (SKIP.has(e.name)) return []
    const path = join(dir, e.name)
    return e.isDirectory() ? docs(path) : e.name.endsWith('.md') ? [path] : []
  })
}

/** The relative targets of a page's links and pictures; code is not prose, so what looks like a link in it is none. */
function targets(text: string): string[] {
  const prose = text.replace(/^```[\s\S]*?^```/gm, '').replace(/`[^`\n]*`/g, '`')
  return [...prose.matchAll(/\]\(([^)\s]+)\)/g)].map((m) => m[1]).filter((t) => !/^([a-z][a-z0-9+.-]*:|#)/i.test(t))
}

it('reads links as they are written', () => {
  expect(targets('[a](x.md) [`b`](../y.md#z) [c](https://x.io) [d](#here) `[e](no.md)`\n```\n[f](no.md)\n```\n')).toEqual(['x.md', '../y.md#z'])
})

it('every link between our docs works', () => {
  const pages = docs(ROOT)
  expect(pages.length).toBeGreaterThan(5)
  const dead = pages.flatMap((page) =>
    targets(readFileSync(page, 'utf8'))
      .filter((t) => !existsSync(join(dirname(page), decodeURI(t.replace(/#.*$/, '')))))
      .map((t) => `${relative(ROOT, page)} → ${t}`),
  )
  expect(dead).toEqual([])
})

it('every colour in DESIGN.md is in the CSS', () => {
  const home = join(ROOT, 'src/home')
  const css = readdirSync(home).filter((f) => f.endsWith('.css')).map((f) => readFileSync(join(home, f), 'utf8')).join('\n')
  const named = readFileSync(join(ROOT, 'DESIGN.md'), 'utf8').match(/#[0-9a-f]{6}\b|rgba\([^)]*\)/g) ?? []
  expect(named.length).toBeGreaterThan(20)
  expect([...new Set(named)].filter((c) => !css.includes(c))).toEqual([])
})
