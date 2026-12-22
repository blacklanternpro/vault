import { briefOf, type BriefOptions } from './brief.js'
import { byId, progressOf, projectOf } from './doc.js'
import type { Doc } from './types.js'

/*
 * The "open in cowork" button: the full brief of a task plus a fixed grill-me
 * instruction, and a link that prefills a new Cowork chat with it. The text
 * stands on its own: until the connector exists, Claude cannot read a card or
 * save to one, so nothing in it says to. VAULT only produces the text and the
 * link; the person opens it and presses send.
 */

/** The most characters the prefilled text may hold. */
export const COWORK_MAX = 14000

export const GRILL =
  'Grill me on this: one question at a time, on anything a builder would otherwise have to guess (the goal, what done looks like, constraints, what not to touch). Stop when nothing important is open. Then write the kickoff prompt for the agent that will build this, in one block I can paste back into the card.'

/** The task in a few lines, as the card shows it above its handoff buttons; a line with nothing to say is left out. */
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

/** The first `max` characters. Never half a surrogate pair: a lone half would make encodeURIComponent throw. */
function cut(text: string, max: number): string {
  if (text.length <= max) return text
  const at = Math.max(0, max)
  return text.slice(0, at > 0 && /[\uD800-\uDBFF]/.test(text[at - 1]) ? at - 1 : at)
}

/**
 * The full brief, then the grill-me text. Past the cap the trail goes first,
 * then the end of the description (`…`), and only then the end of the brief;
 * the instruction is never cut.
 */
export function coworkText(doc: Doc, id: number, now = Date.now()): string {
  const tail = `\n\n${GRILL}`
  const room = COWORK_MAX - tail.length
  const write = (opts: BriefOptions) => briefOf(doc, id, now, { report: false, ...opts }).trimEnd()
  let brief = write({})
  if (brief.length > room) brief = write({ trail: false })
  const body = byId(doc, id)?.body?.trim()
  if (brief.length > room && body) brief = write({ trail: false, body: `${cut(body, body.length - (brief.length - room) - 1)}…` })
  return cut(brief, room) + tail
}

export function coworkLink(text: string): string {
  return `claude://cowork/new?q=${encodeURIComponent(text)}`
}

/** The longest link Windows is sure to hand over whole: older Chromium drops one past 2,048 characters without a word, and Windows may cut one past 2,083. */
export const LINK_MAX = 2000

const LONG = 'The full brief is on my clipboard. Ask me to paste it before you start.'

export type Handoff = {
  /** For the clipboard: always the full text. */
  text: string
  /** Prefills a new Cowork chat: the full text when it fits a link, else the task in a few lines and a word to paste the rest. */
  link: string
  /** The receipt. */
  say: string
}

/** Everything "open in cowork" does, for the button, the key and the command alike. */
export function coworkHandoff(doc: Doc, id: number, now = Date.now()): Handoff {
  const text = coworkText(doc, id, now)
  const whole = coworkLink(text)
  if (whole.length <= LINK_MAX) return { text, link: whole, say: 'copied. opening cowork. you press send.' }
  const tail = `\n\n${LONG}\n\n${GRILL}`
  let brief = thinBrief(doc, id)
  while (brief && coworkLink(brief + tail).length > LINK_MAX) brief = cut(brief, Math.floor(brief.length * 0.9))
  return { text, link: coworkLink(brief + tail), say: 'copied. long card: paste it in cowork, then send.' }
}
