import { byId, childrenOf, depthOf, projectsOf } from './doc.js'
import type { Doc, Node } from './types.js'

/** A name on one line: breaks and runs of spaces are one space; an empty name is `_`. */
const oneLine = (title: string): string => title.replace(/\s+/g, ' ').trim() || '_'

/**
 * What `export --tree` prints and `paste` reads: a folder is `name/`, each
 * level two spaces in; a done row is `[x] name`, an open subtask `[ ] name`,
 * an open task its bare name. `null` prints every folder. What a row is comes
 * from where it sits on the board, whichever row the text starts at.
 */
export function treeText(doc: Doc, id: number | null): string {
  const roots = id == null ? projectsOf(doc) : [byId(doc, id)].filter((n): n is Node => n !== undefined)
  const lines: string[] = []
  const walk = (node: Node, depth: number, level: number) => {
    const title = oneLine(node.title)
    const label = depth === 0 ? `${title}/` : node.status === 'done' ? `[x] ${title}` : depth >= 2 ? `[ ] ${title}` : title
    lines.push('  '.repeat(level) + label)
    for (const kid of childrenOf(doc, node.id)) walk(kid, depth + 1, level + 1)
  }
  for (const root of roots) walk(root, depthOf(doc, root.id), 0)
  return lines.join('\n')
}
