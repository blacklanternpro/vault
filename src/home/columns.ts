import { dueWord } from '../model/dates'
import { childrenOf, daysUntil, isCard, isWaiting, progressOf } from '../model/doc'
import type { Doc, Lane, Node } from '../model/types'

/*
 * What a directory line says after its name, and how wide the folder and task
 * columns must be for the longest line in each. The face is monospaced and
 * every gap in a line is one character (0.6em), so a width is a count of
 * characters: nothing here reads the page. directory.css turns the counts into
 * widths (`--c1`, `--c2`, in `ch`) and holds them to their limits.
 */

export type Tone = 'quiet' | 'rnd' | 'active'

const STATUS: Partial<Record<Lane, [string, Tone]>> = {
  pending: ['pending', 'quiet'],
  rnd: ['r&d', 'rnd'],
  active: ['active', 'active'],
  done: ['done', 'quiet'],
  dusted: ['dusted', 'quiet'],
}

/** The words after a row's name, in the order they are drawn. A folder has none. */
export type Words = {
  status: [string, Tone] | undefined
  /** `2/5 !fri` */
  meta: string
  /** `^`, in red. */
  urgent: boolean
  /** `waits till 12 dec` */
  wait: string
  /** `2d late`, in red. */
  late: string
}

export function wordsOf(doc: Doc, node: Node, now: Date, today: string): Words {
  if (node.parent === null) return { status: undefined, meta: '', urgent: false, wait: '', late: '' }
  const card = isCard(doc, node)
  const meta: string[] = []
  let late = ''
  const prog = card ? progressOf(doc, node.id) : null
  if (prog?.total) meta.push(`${prog.done}/${prog.total}`)
  if (node.due && node.status !== 'done') {
    if (daysUntil(node.due, now) < 0) late = dueWord(node.due, now)
    else meta.push(`!${dueWord(node.due, now)}`)
  }
  return {
    status: card && node.status !== 'none' ? STATUS[node.status] : undefined,
    meta: meta.join(' '),
    urgent: !!node.urgent,
    wait: node.start && isWaiting(node, today) ? `waits till ${dueWord(node.start, now)}` : '',
    late,
  }
}

/** Characters two columns wide in a monospaced face: CJK, full-width forms, emoji. */
const WIDE = /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\u{1f300}-\u{1faff}\u{20000}-\u{3fffd}]/gu

/** How many columns `text` takes. */
function cells(text: string): number {
  // Nearly every name is plain: its length is its width.
  // oxlint-disable-next-line no-control-regex -- the whole ASCII range, meant
  if (/^[\x00-\x7f]*$/.test(text)) return text.length
  return [...text].length + (text.match(WIDE)?.length ?? 0)
}

/** The clock's dot and time after a name (`● 0:42:10`), and the space before it. */
const CLOCK = 10
/** ` ←` */
const MARK = 2

/**
 * The counts stop where the widths do (directory.css: 132 to 240px, 318 to
 * 460px), so a change to a name past the limit moves nothing and restyles no row.
 */
const FOLDER = [13, 27] as const
const TASK = [36, 56] as const
const hold = (n: number, [least, most]: readonly [number, number]) => Math.min(most, Math.max(least, n))

type View = { folded: ReadonlySet<number>; dusted: boolean; clocked: number | null; now: Date; today: string }

/**
 * The longest folder line and the longest task line on screen, in characters.
 * A task with nothing under it counts too: it grows a branch (its `_`) when
 * the cursor lands on it, and must not be cut when it does. What is typed on
 * the prompt line is no part of it, so the stems hold still while a search
 * narrows the rows.
 */
export function columnsOf(doc: Doc, v: View): { folder: number; task: number } {
  let folder = 0
  let task = 0
  for (const f of childrenOf(doc, null)) {
    if (!v.dusted && f.status === 'dusted') continue
    folder = Math.max(folder, cells(f.title) + 1 + (f.by === 'claude' ? MARK : 0))
    if (v.folded.has(f.id)) continue
    for (const n of childrenOf(doc, f.id)) {
      if (!v.dusted && n.status === 'dusted') continue
      const w = wordsOf(doc, n, v.now, v.today)
      let size = cells(n.title || '_') + (n.by === 'claude' ? MARK : 0) + (v.clocked === n.id ? CLOCK : 0)
      if (w.status) size += 1 + w.status[0].length
      if (w.meta) size += 1 + w.meta.length
      if (w.urgent) size += 2
      if (w.wait) size += 1 + w.wait.length
      if (w.late) size += 1 + w.late.length
      task = Math.max(task, size)
    }
  }
  return { folder: hold(folder, FOLDER), task: hold(task, TASK) }
}
