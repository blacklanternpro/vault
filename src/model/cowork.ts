import { byId, progressOf, projectOf } from './doc'
import type { Doc } from './types'

/*
 * The "open in cowork" button: a thin brief of a task plus a fixed grill-me
 * instruction, and a link that prefills a new Cowork chat with it. VAULT only
 * produces the text and the link; the person opens it and presses send.
 */

/** The most characters the prefilled text may hold. */
export const COWORK_MAX = 14000

export const GRILL = [
  'Read the full card in VAULT first. Then grill me: one question',
  'at a time, on anything a builder would otherwise have to guess',
  '(the goal, what done looks like, constraints, what not to touch).',
  'Stop when nothing important is open. Then write the kickoff',
  'prompt for the agent that will build this, and save it to the card.',
].join('\n')

/** The task in a few lines; a line with nothing to say is left out. */
export function thinBrief(doc: Doc, id: number): string {
  const node = byId(doc, id)
  if (!node) return ''
  const project = projectOf(doc, id)
  const lines = [`Task: ${project && project.id !== id ? `${project.title}/` : ''}${node.title}`]
  if (node.next) lines.push(`Next: ${node.next}`)
  if (node.leftOff) lines.push(`Left off: ${node.leftOff}`)
  const { done, total } = progressOf(doc, id)
  if (total > 0) lines.push(`Subtasks: ${done} of ${total} done`)
  const labels = (node.links ?? []).map((l) => l.label).filter(Boolean)
  if (labels.length) lines.push(`Links: ${labels.join(', ')}`)
  return lines.join('\n')
}

/** The thin brief, then the grill-me text. A long brief is cut; the instruction never is. */
export function coworkText(doc: Doc, id: number): string {
  const tail = `\n\n${GRILL}`
  const brief = thinBrief(doc, id)
  let cut = Math.max(0, COWORK_MAX - tail.length)
  // Never split a surrogate pair: a lone half would make encodeURIComponent throw.
  if (cut > 0 && cut < brief.length && /[\uD800-\uDBFF]/.test(brief[cut - 1])) cut -= 1
  return brief.slice(0, cut) + tail
}

export function coworkLink(text: string): string {
  return `claude://cowork/new?q=${encodeURIComponent(text)}`
}
