import { nameKey } from '../model/match'
import { takeAllBack, takeBack, type Change } from '../model/since'
import type { Ctx, Outcome, Target } from './actions'
import { fieldWords, rowsWord, valueWord } from './waiting'

/* The words of *while you were out*, and `u` and `U` in it. VOICE `since-…`, `take-back`. */

export const SIGN: Record<Change['kind'], string> = { added: '+', changed: '~', ticked: 'x', waiting: '?' }
/** For a screen reader, where the sign says nothing. */
export const SAID: Record<Change['kind'], string> = { added: 'added', changed: 'changed', ticked: 'ticked', waiting: 'waits for your yes' }

/** What of the task: `4 subtasks`, `legend`, `due 30 jan`, `due 24 dec → 30 jan`; '' for the task itself. */
export function detailOf(c: Change, now: number): string {
  const { act } = c
  switch (act.do) {
    case 'add': {
      const subs = c.lines.flatMap((e) => /added subtask "([\s\S]*?)"(?: \(done\))?$/.exec(e.text)?.[1] ?? [])
      return subs.length === 1 ? subs[0] : subs.length ? `${subs.length} subtasks` : ''
    }
    case 'tick':
      return /ticked "([\s\S]*)"/.exec(c.lines[0].text)?.[1] ?? ''
    case 'lane':
      return act.to === 'done' ? '' : valueWord('status', act.to, now)
    case 'field':
      return act.value ? fieldWords(act.field, act.value, now) : `${c.lines[0].text.replace(/^claude: /, '')}`
    case 'note':
      return `note: ${c.lines[0].text.replace(/^claude: /, '')}`
    case 'ask':
      return `${fieldWords(act.ask.field, act.ask.from, now)} → ${valueWord(act.ask.field, act.ask.to, now)}`
    case 'proposal':
      return rowsWord(act.proposal)
  }
}

export const changeWords = (c: Change, now: number): string => [c.name, detailOf(c, now)].filter(Boolean).join(' · ')

const refuse = (text: string): Outcome => ({ say: { text, code: 1 } })

/** One of the lot: by its id from the sheet, or by the start of its words. */
function meant(ctx: Ctx, text: string): Change | string {
  const all = ctx.since?.() ?? []
  const exact = all.find((c) => c.id === text)
  if (exact) return exact
  const hits = all.filter((c) => nameKey(changeWords(c, ctx.now)).startsWith(nameKey(text)))
  if (hits.length === 1) return hits[0]
  return hits.length ? `which one? ${hits.map((c) => changeWords(c, ctx.now)).join(', ')}` : all.length ? 'nothing of claude’s by that name.' : 'nothing to take back.'
}

export function takeOneBack(ctx: Ctx, t: Target): Outcome {
  if (!t.text?.trim()) return refuse('takeback NAME — or takeback all')
  const c = meant(ctx, t.text)
  if (typeof c === 'string') return refuse(c)
  const r = takeBack(ctx.doc, c, ctx.now)
  return r.doc ? { doc: r.doc, say: { text: `took back: ${changeWords(c, ctx.now)} · undo`, code: 0 } } : refuse(`not taken back: ${r.no}`)
}

export function takeLotBack(ctx: Ctx): Outcome {
  const landed = (ctx.since?.() ?? []).filter((c) => c.kind !== 'waiting')
  if (!landed.length) return refuse('nothing to take back.')
  const { doc, back, left } = takeAllBack(ctx.doc, landed, ctx.now)
  const why = [...new Set(left.map((l) => l.no))]
  const rest = left.length ? ` · left ${left.length}: ${why.length === 1 ? why[0] : 'each says why when you take it back alone'}` : ''
  return back ? { doc, say: { text: `took back ${back}${rest} · undo`, code: 0 } } : refuse(`not taken back: ${why.length === 1 ? why[0] : `${left.length} have changed since`}`)
}
