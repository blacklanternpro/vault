import { expect, it } from 'vitest'

// Vercel runs the functions that share this folder as plain ES modules, and Node will not guess an extension.
const files = import.meta.glob<string>(['./*.ts', '!./*.test.ts'], { query: '?raw', import: 'default', eager: true })

it('every relative import in src/model names its .js file', () => {
  expect(Object.keys(files).length).toBeGreaterThan(10)
  for (const [name, text] of Object.entries(files)) {
    const bare = [...text.matchAll(/(?:from|import\()\s*'(\.[^']+)'/g)].map((m) => m[1]).filter((s) => !s.endsWith('.js'))
    expect(bare, name).toEqual([])
  }
})
