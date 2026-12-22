import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { draftStats, readDraft, type Draft } from '../model/draft'
import { endDrag, startDraftDrag } from './drag'
import { ageWord, lineName, type InboxLine } from './inbox'
import type { Acts } from './Row'

/*
 * The lines of inbox/ as the directory draws them, one component per kind
 * (`LINES`); which lines there are is inbox.ts's. A line's root carries
 * `data-inbox`: Enter and Space on its button are the button's own, never the
 * cursor row's (Home.tsx).
 */

/** How many of a draft's lines show under its head; the rest are counted. */
const PREVIEW = 8
const count = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`

type DraftLine = Draft['lines'][number]
type Stem = { line: DraftLine; at: number; kids: Stem[] }

/** A draft's lines as a tree: each line under the nearest line above it at a lower level. */
function stemsOf(lines: readonly DraftLine[]): Stem[] {
  const top: Stem[] = []
  const open: Array<{ level: number; kids: Stem[] }> = [{ level: -1, kids: top }]
  lines.forEach((line, at) => {
    while (open[open.length - 1].level >= line.level) open.pop()
    const stem: Stem = { line, at, kids: [] }
    open[open.length - 1].kids.push(stem)
    open.push({ level: line.level, kids: stem.kids })
  })
  return top
}

/** A draft's lines on the directory's stems, dashed (`┆ ├╌╌ └╌╌`): not filed yet. */
function DraftStems({ stems }: { stems: Stem[] }) {
  return stems.map((s, i) => (
    <div key={s.at} className={'dr-c dr-pc' + (i === stems.length - 1 ? ' l' : '')}>
      <div className="dr-pl">
        {s.line.done === undefined ? '' : s.line.done ? '[x] ' : '[ ] '}
        {s.line.text}
      </div>
      {s.kids.length > 0 && <DraftStems stems={s.kids} />}
    </div>
  ))
}

type LineProps<K extends InboxLine['kind']> = { line: Extract<InboxLine, { kind: K }>; on: boolean; acts: Acts }

/**
 * A draft waiting in inbox/: its head (the name, what it holds, a hover `x`;
 * dragged onto a folder or `+ new folder` it files there; reverse video while
 * the keys are on it), then its first lines, quiet, with their ticks, on
 * dashed stems until it is filed. Drawn by the Directory itself on every
 * pass, so it follows the draft and `ui.draft`.
 */
function DraftItem({ line: { id, note }, on, acts }: LineProps<'draft'>) {
  const { run, send } = acts
  const draft = useMemo(() => readDraft(note.text), [note.text])
  const stats = draftStats(draft)
  const more = draft.lines.length - PREVIEW
  return (
    <div className="dr-dh" data-inbox="draft">
      <span
        className="dr-row"
        data-testid={`draft-${id}`}
        data-cursor={on ? '' : undefined}
        draggable
        onDragStart={(e) => {
          startDraftDrag(e, id)
          e.currentTarget.setAttribute('data-dragging', '')
        }}
        onDragEnd={(e) => {
          e.currentTarget.removeAttribute('data-dragging')
          endDrag()
        }}
        // A click anywhere on the head puts the keys on the draft (its x drops it instead); the name is the keyboard's way in.
        onClick={(e) => {
          if (!(e.target instanceof Element && e.target.closest('.dr-handles'))) send({ type: 'draft', id })
        }}
      >
        <button type="button" className={on ? 'dr-name live dr-cur' : 'dr-name live'} data-part="name">
          {draft.name}/{on && <span className="dr-cc">_</span>}
        </button>
        <em className="dr-meta">
          {count(stats.tasks, 'task')} · {count(stats.lines, 'line')} · drag onto a folder
        </em>
        <span className="dr-handles">
          <button type="button" className="dr-handle live" aria-label={`Discard the draft ${draft.name}`} onClick={() => run('discard-draft', { text: id })}>
            x
          </button>
        </span>
      </span>
      <div className="dr-pv">
        <DraftStems stems={stemsOf(draft.lines.slice(0, PREVIEW))} />
        {more > 0 && <div className="dr-pl dr-pm">… {more} more</div>}
      </div>
    </div>
  )
}

/** How long ago, kept true while the page stands open: it repaints itself once a minute, and nothing else. */
function Age({ at }: { at: number }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 60_000)
    return () => window.clearInterval(t)
  }, [])
  const age = ageWord(at, now)
  return age && <em className="dr-meta">· {age}</em>
}

/** A report waiting in inbox/, one line: `report · NETWORK MAP · 2h`. A click opens it on its sheet; the hover `x` dismisses it. VOICE `report-line`. */
function ReportItem({ line, on, acts }: LineProps<'report'>) {
  const { run } = acts
  const name = lineName(line)
  const label = `report · ${name}`
  return (
    <div className="dr-dh" data-inbox="report">
      <span className="dr-row" data-testid={line.id} data-cursor={on ? '' : undefined} title={label}>
        <button type="button" className={on ? 'dr-name live dr-cur' : 'dr-name live'} data-part="name" onClick={() => run('open-report', { text: line.id })}>
          {label}
          {on && <span className="dr-cc">_</span>}
        </button>
        <Age at={line.report.at} />
        <span className="dr-handles">
          <button type="button" className="dr-handle live" aria-label={line.task ? `Dismiss the report for ${name}` : 'Dismiss the report with no task'} onClick={() => run('dismiss-report', { text: line.id })}>
            x
          </button>
        </span>
      </span>
    </div>
  )
}

/** One look per kind of line. */
const LINES: { [K in InboxLine['kind']]: (p: LineProps<K>) => ReactNode } = { report: ReportItem, draft: DraftItem }

export function InboxItem({ line, on, acts }: { line: InboxLine; on: boolean; acts: Acts }) {
  const Line = LINES[line.kind] as (p: { line: InboxLine; on: boolean; acts: Acts }) => ReactNode
  return <Line line={line} on={on} acts={acts} />
}
