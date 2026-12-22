import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { draftStats, readDraft, type Draft } from '../model/draft'
import type { AskField } from '../model/verbs'
import { DRAFT_MIME, endDrag, NOTE_MIME, startLineDrag } from './drag'
import { ageWord, lineName, type InboxLine } from './inbox'
import type { Acts } from './Row'
import { fieldWords, rowsWord, valueWord } from './waiting'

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

/** The first lines a head holds, the rest counted. */
function Preview({ lines }: { lines: readonly DraftLine[] }) {
  const more = lines.length - PREVIEW
  return (
    <div className="dr-pv">
      <DraftStems stems={stemsOf(lines.slice(0, PREVIEW))} />
      {more > 0 && <div className="dr-pl dr-pm">… {more} more</div>}
    </div>
  )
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
  return (
    <div className="dr-dh" data-inbox="draft">
      <span
        className="dr-row"
        data-testid={`draft-${id}`}
        data-cursor={on ? '' : undefined}
        draggable
        onDragStart={(e) => {
          startLineDrag(e, id, DRAFT_MIME)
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
      <Preview lines={draft.lines} />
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

/**
 * A line that waits for a yes: its name, what it would do, and `y` and `n` on
 * hover or focus. A click puts the keys on it. Tucked there is no room to say
 * what it would do, so it takes no answer there: a click opens the directory on it.
 */
function Asked({ line, on, acts, name, says, children }: LineProps<'ask' | 'proposal'> & { name: string; says: string; children?: ReactNode }) {
  const { run, send, ctx } = acts
  const called = lineName(line)
  return (
    <div className="dr-dh" data-inbox={line.kind}>
      <span
        className="dr-row"
        data-testid={`waits-${line.id}`}
        data-cursor={on ? '' : undefined}
        title={`${name} · ${says}`}
        onClick={(e) => {
          if (e.target instanceof Element && e.target.closest('.dr-handles')) return
          if (ctx().ui.face === 'board') send({ type: 'face', face: 'tree' })
          send({ type: 'draft', id: line.id })
        }}
      >
        <button type="button" className={on ? 'dr-name live dr-cur' : 'dr-name live'} data-part="name">
          {name}
          {on && <span className="dr-cc">_</span>}
        </button>
        <em className="dr-meta">· {says}</em>
        <span className="dr-handles">
          <button type="button" className="dr-handle live" aria-label={`Yes to ${called}`} onClick={() => run('take', { text: line.id })}>
            y
          </button>
          <button type="button" className="dr-handle live" aria-label={`No to ${called}`} onClick={() => run('drop', { text: line.id })}>
            n
          </button>
        </span>
      </span>
      {children}
    </div>
  )
}

/** A long text is there to be read before a yes, so this much of it shows. */
const TEXT_PREVIEW = 40

/** A change to what Jake wrote: `NETWORK MAP · due 24 dec → 30 jan`. With the keys on it, the whole of a text it would write. VOICE `ask`. */
function AskLine({ line, on, acts }: LineProps<'ask'>) {
  const { field, from, to, title } = line.ask
  const now = Date.now()
  const text = on && to && field !== 'due' && field !== 'start' && field !== 'status' ? to.split('\n') : []
  return (
    <Asked line={line} on={on} acts={acts} name={title.trim() || '_'} says={`${fieldWords(field, from, now)} → ${valueWord(field, to, now)}`}>
      {text.length > 0 && (
        <div className="dr-pv" data-testid="ask-text">
          {text.slice(0, TEXT_PREVIEW).map((l, i) => (
            <div key={i} className="dr-pl dr-pw">
              {l || ' '}
            </div>
          ))}
          {text.length > TEXT_PREVIEW && <div className="dr-pl dr-pm">… {text.length - TEXT_PREVIEW} more</div>}
        </div>
      )}
    </Asked>
  )
}

/** A tree Claude noticed unprompted, for one folder: what it holds shows as a draft's does, with what each task carries. VOICE `proposal`. */
function ProposalLine({ line, on, acts }: LineProps<'proposal'>) {
  const now = Date.now()
  const { tasks } = line.proposal
  const lines = tasks.flatMap((t): DraftLine[] => {
    const carries = [...(t.status ? [fieldWords('status', t.status, now)] : []), ...Object.entries(t.fields).map(([f, v]) => fieldWords(f as AskField, v, now))]
    return [{ level: 0, text: [t.title, ...carries].join(' · ') }, ...t.subtasks.map((s) => ({ level: 1, text: s.title, done: s.done }))]
  })
  return (
    <Asked line={line} on={on} acts={acts} name={lineName(line)} says={rowsWord(line.proposal)}>
      <Preview lines={lines} />
    </Asked>
  )
}

/** A note Jake wrote, one line: `note · call the printer`, and the row it was about. A click opens it to read; dragged onto a folder or a task it files there; the hover `x` removes it. VOICE `note-line`. */
function NoteItem({ line, on, acts }: LineProps<'note'>) {
  const { run } = acts
  const name = lineName(line)
  return (
    <div className="dr-dh" data-inbox="note">
      <span
        className="dr-row"
        data-testid={`note-${line.id}`}
        data-cursor={on ? '' : undefined}
        title={line.note.text}
        draggable
        onDragStart={(e) => {
          startLineDrag(e, line.id, NOTE_MIME)
          e.currentTarget.setAttribute('data-dragging', '')
        }}
        onDragEnd={(e) => {
          e.currentTarget.removeAttribute('data-dragging')
          endDrag()
        }}
      >
        <button type="button" className={on ? 'dr-name live dr-cur' : 'dr-name live'} data-part="name" onClick={() => run('open-note', { text: line.id })}>
          note · {name}
          {on && <span className="dr-cc">_</span>}
        </button>
        {line.about && <em className="dr-meta">· {line.about.title.trim() || '_'}</em>}
        <span className="dr-handles">
          <button type="button" className="dr-handle live" aria-label={`Remove the note ${name}`} onClick={() => run('remove-note', { text: line.id })}>
            x
          </button>
        </span>
      </span>
    </div>
  )
}

/** One look per kind of line. */
const LINES: { [K in InboxLine['kind']]: (p: LineProps<K>) => ReactNode } = { ask: AskLine, proposal: ProposalLine, report: ReportItem, draft: DraftItem, note: NoteItem }

export function InboxItem({ line, on, acts }: { line: InboxLine; on: boolean; acts: Acts }) {
  const Line = LINES[line.kind] as (p: { line: InboxLine; on: boolean; acts: Acts }) => ReactNode
  return <Line line={line} on={on} acts={acts} />
}
