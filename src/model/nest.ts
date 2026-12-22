import { byId, childrenOf, projectsOf } from './doc.js'
import type { Doc } from './types.js'

export type NestOpts = { folded: readonly number[]; tucked: boolean; dusted: boolean; keep?: ReadonlySet<number> }

/** Ids in the order the cursor walks them: depth-first, skipping folded children, dusted rows unless `dusted`, subtasks when `tucked`, and anything not in `keep` when given. */
export function nestOrder(doc: Doc, opts: NestOpts): number[] {
  const out: number[] = []
  const folded = new Set(opts.folded)
  const walk = (id: number, depth: number, seen: Set<number>) => {
    out.push(id)
    if (folded.has(id) || seen.has(id)) return
    const next = new Set(seen).add(id)
    for (const child of childrenOf(doc, id)) {
      if (child.status === 'dusted' && !opts.dusted) continue
      if (opts.tucked && depth + 1 >= 2) continue
      if (opts.keep && !opts.keep.has(child.id)) continue
      walk(child.id, depth + 1, next)
    }
  }
  for (const project of projectsOf(doc)) {
    if (opts.keep && !opts.keep.has(project.id)) continue
    walk(project.id, 0, new Set())
  }
  return out
}

/** The row's ancestors from the top down, ending with the row itself. */
export function pathTo(doc: Doc, id: number): number[] {
  const path: number[] = []
  const seen = new Set<number>()
  let node = byId(doc, id)
  while (node && !seen.has(node.id)) {
    seen.add(node.id)
    path.unshift(node.id)
    node = byId(doc, node.parent)
  }
  return path
}
