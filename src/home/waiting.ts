import { nameKey } from '../model/match'
import { answerAsk, asksOf, FIELD_WORD, proposalsOf, type Ask, type AskField, type Proposal } from '../model/verbs'
import { LANE_LABEL, type Doc, type Lane } from '../model/types'
import { dateOf, dayMonth } from '../shell/time'
import type { Ctx, Outcome, Target } from './actions'

/*
 * What waits in inbox/ for a yes: Claude's changes to what Jake filled, one
 * line each, and the trees it noticed unprompted. `y` keeps, `n` drops, each
 * one undo step (src/model/verbs.ts does the writing). The keys are on one as
 * they are on a draft: `ui.draft` holds its note id. The lines are drawn by
 * Asks.tsx.
 */

const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text)

/** A field's value on one line: `24 dec`, `active`, the start of a text, or `none`. */
export function valueWord(field: AskField, value: string, now: number): string {
  if (!value.trim()) return 'none'
  if (field === 'due' || field === 'start') return dayMonth(dateOf(value), new Date(now)).toLowerCase()
  if (field === 'status') return LANE_LABEL[value as Lane].toLowerCase()
  return clip(value.replace(/\s+/g, ' ').trim(), 40)
}

const title = (text: string) => text.trim() || '_'
const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`
export const rowsOf = (p: Proposal): number => p.tasks.reduce((n, t) => n + 1 + t.subtasks.length, 0)

/** One thing waiting: `name` is what it goes by on the prompt line. */
export type Item = { id: string; name: string; ask?: Ask; proposal?: Proposal }

/** Everything waiting for a yes, in the order inbox/ lists it. */
export function waitingOf(doc: Doc): Item[] {
  return [
    ...asksOf(doc).map((ask) => ({ id: ask.id, name: `${title(ask.title)} ${FIELD_WORD[ask.field]}`, ask })),
    ...proposalsOf(doc).map((proposal) => ({ id: proposal.id, name: `${proposal.folder}/`, proposal })),
  ]
}

/** What a yes did: `NETWORK MAP · due 30 jan`, `harbour/ · 5 rows`. */
function took(item: Item, now: number): string {
  if (item.ask) return `${title(item.ask.title)} · ${item.ask.field === 'status' ? '' : `${FIELD_WORD[item.ask.field]} `}${valueWord(item.ask.field, item.ask.to, now)}`
  return `${item.name} · ${plural(rowsOf(item.proposal!), 'row')}`
}

/** What is meant: a note id, `all`, the start of a name, or (nothing said) the one the keys are on, else the only one. */
function meant(ctx: Ctx, text: string | undefined): Item[] | string {
  const all = waitingOf(ctx.doc)
  if (!all.length) return 'nothing waiting.'
  const exact = all.filter((x) => x.id === (text ?? ctx.ui.draft))
  if (exact.length) return exact
  const want = nameKey(text ?? '')
  if (want === 'all') return all
  const fits = all.filter((x) => nameKey(x.name).startsWith(want))
  if (fits.length === 1) return fits
  return fits.length ? `which one? ${fits.map((x) => x.name).join(', ')}` : 'nothing waiting by that name.'
}

/** `y` (`keep`) and `n` on what waits. The keys go to the next one. VOICE `take`, `take-all`, `drop-proposal`. */
export const answer =
  (keep: boolean) =>
  (ctx: Ctx, t: Target): Outcome => {
    const items = meant(ctx, t.text)
    if (typeof items === 'string') return { say: { text: items, code: 1 } }
    const doc = items.reduce((d, x) => answerAsk(d, x.id, keep, ctx.now), ctx.doc)
    const many = items.length > 1
    const text = keep ? (many ? `took ${items.length}. undo` : `took it: ${took(items[0], ctx.now)} · undo`) : many ? `dropped ${items.length}. undo` : 'dropped. undo'
    const at = waitingOf(ctx.doc).findIndex((x) => x.id === ctx.ui.draft)
    if (!items.some((x) => x.id === ctx.ui.draft)) return { doc, say: { text, code: 0 } }
    const left = waitingOf(doc)
    return { doc, say: { text, code: 0 }, ui: [{ type: 'draft', id: (left[at] ?? left[left.length - 1])?.id ?? null }] }
  }

/** The keys are on something waiting for a yes. */
export const onWaiting = (ctx: Ctx): boolean => ctx.ui.draft != null && waitingOf(ctx.doc).some((x) => x.id === ctx.ui.draft)
