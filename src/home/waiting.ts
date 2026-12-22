import { nameKey } from '../model/match'
import { LANE_LABEL, type Lane } from '../model/types'
import { answerAsk, FIELD_WORD, type AskField, type Proposal } from '../model/verbs'
import { dateOf, dayMonth } from '../session/time'
import type { Ctx, Outcome, Target } from './actions'
import { inboxLines, lineName, type InboxLine } from './inbox'

/*
 * The answers to what waits in inbox/ for a yes: `y` keeps, `n` drops, each
 * one undo step (src/model/verbs.ts does the writing), and the words a value
 * is shown in. The keys are on such a line as on any other: `ui.draft`.
 */

type Asked = Extract<InboxLine, { kind: 'ask' | 'proposal' }>

const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text)

/** A field's value on one line: `24 dec`, `active`, the start of a text, or `none`. */
export function valueWord(field: AskField, value: string, now: number): string {
  if (!value.trim()) return 'none'
  if (field === 'due' || field === 'start') return dayMonth(dateOf(value), new Date(now)).toLowerCase()
  if (field === 'status') return LANE_LABEL[value as Lane].toLowerCase()
  return clip(value.replace(/\s+/g, ' ').trim(), 40)
}

/** The field named and its value: `due 30 jan`; a lane speaks for itself: `active`. */
export const fieldWords = (field: AskField, value: string, now: number): string => `${field === 'status' ? '' : `${FIELD_WORD[field]} `}${valueWord(field, value, now)}`

/** `1 row`, `5 rows`: what a proposal would make at most. */
export function rowsWord(p: Proposal): string {
  const n = p.tasks.reduce((sum, t) => sum + 1 + t.subtasks.length, 0)
  return `${n} ${n === 1 ? 'row' : 'rows'}`
}

const linesNow = (ctx: Ctx, doc = ctx.doc) => inboxLines(doc, ctx.reports?.() ?? [])
const asked = (lines: readonly InboxLine[]) => lines.filter((l): l is Asked => l.kind === 'ask' || l.kind === 'proposal')

/** What a yes did: `NETWORK MAP · due 30 jan`, `harbour/ · 5 rows`. */
function took(line: Asked, now: number): string {
  if (line.kind === 'ask') return `${line.ask.title.trim() || '_'} · ${fieldWords(line.ask.field, line.ask.to, now)}`
  return `${lineName(line)} · ${rowsWord(line.proposal)}`
}

/** What is meant: a note id, `all`, the start of a name, or (nothing said) the one the keys are on, else the only one. */
function meant(ctx: Ctx, text: string | undefined): Asked[] | string {
  const all = asked(linesNow(ctx))
  if (!all.length) return 'nothing waiting.'
  const exact = all.filter((l) => l.id === (text ?? ctx.ui.draft))
  if (exact.length) return exact
  const want = nameKey(text ?? '')
  if (want === 'all') return all
  const fits = all.filter((l) => nameKey(lineName(l)).startsWith(want))
  if (fits.length === 1) return fits
  return fits.length ? `which one? ${fits.map(lineName).join(', ')}` : 'nothing waiting by that name.'
}

/** `y` (`keep`) and `n` on what waits. VOICE `take`, `take-all`, `drop-proposal`. */
export const answer =
  (keep: boolean) =>
  (ctx: Ctx, t: Target): Outcome => {
    const lines = meant(ctx, t.text)
    if (typeof lines === 'string') return { say: { text: lines, code: 1 } }
    const doc = lines.reduce((d, l) => answerAsk(d, l.id, keep, ctx.now), ctx.doc)
    const many = lines.length > 1
    const say = { text: keep ? (many ? `took ${lines.length}. undo` : `took it: ${took(lines[0], ctx.now)} · undo`) : many ? `dropped ${lines.length}. undo` : 'dropped. undo', code: 0 as const }
    if (!lines.some((l) => l.id === ctx.ui.draft)) return { doc, say }
    // The keys go to the line below that still waits, else the one above, else the first (a yes can bring new ones).
    const [was, left] = [linesNow(ctx).map((l) => l.id), linesNow(ctx, doc).map((l) => l.id)]
    const at = was.indexOf(ctx.ui.draft!)
    const next = [...was.slice(at + 1), ...was.slice(0, at).reverse()].find((id) => left.includes(id)) ?? left[0]
    return { doc, say, ui: [{ type: 'draft', id: next ?? null }] }
  }

/** The keys are on something waiting for a yes. */
export const onWaiting = (ctx: Ctx): boolean => ctx.ui.draft != null && asked(linesNow(ctx)).some((l) => l.id === ctx.ui.draft)
