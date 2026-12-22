import { memo, type DragEvent, type MouseEvent } from 'react'
import { daysUntil } from '../model/doc'
import { dueWord } from '../model/dates'
import { dateOf } from '../session/time'
import { ByClaude } from './ByClaude'
import { ClockMark, useClockOn } from './Clock'
import { endDrag, startDrag } from './drag'
import { setHover, useHot } from './hover'
import { useMarked } from './marks'
import { boardTitle } from './title'

/*
 * One task on the board, in two sizes: the open board's 96px card and the
 * tucked board's 40px slim card. Every prop is a plain value, so a change to
 * one row repaints only its own card. The full card is one clear pane of glass
 * with a frosted foot for the small print (its folder underlined on the left,
 * the due word on the right); the seam between them is the subtasks' progress,
 * a segment each. The running clock's dot and time sit in the foot (slim:
 * before the count), ticking on their own (Clock.tsx).
 */

/** What a card shows, read once per doc change (Board). */
export type CardView = {
  id: number
  project: number
  /** The folder's name, as typed: the foot of the card. */
  folder: string
  title: string
  next?: string
  /** A loose card (a subtask pulled onto the board): the path of the task it came out of, `harbour/network map`. */
  from?: string
  /** `2/5`, or empty with no subtasks. */
  progress: string
  due?: string
  urgent?: boolean
  claude: boolean
}

/** What a card can ask of the board; one stable object for every card. */
export type CardActs = {
  open: (id: number) => void
  menu: (id: number, x: number, y: number) => void
  /** Ctrl/Cmd+click marks the card; Shift+click (`range`) marks from the cursor to it. */
  mark: (id: number, range: boolean) => void
}

type Props = CardView & { slim?: boolean; cursor: boolean; dim: boolean; today: string; acts: CardActs }

/** The due chip: the shared due word (VOICE `overdue`, `late-today`), red once late. */
function dueChip(due: string, today: string): { text: string; late: boolean } {
  const now = dateOf(today)
  return { text: dueWord(due, now), late: daysUntil(due, now) < 0 }
}

/** The seam draws a segment a subtask up to here; past it, one bar in proportion. */
const SEGMENTS = 12

/** `2/5` as the card says it and draws it: `2 of 5`, and the seam's segments (VOICE `card-progress`). */
function progressOf(progress: string): { words: string; done: number; total: number } {
  const [done, total] = progress.split('/').map(Number)
  return total ? { words: `${done} of ${total}`, done, total } : { words: 'no subtasks', done: 0, total: 0 }
}

/** The glint follows the pointer across the pane: two custom properties on the card, no render. */
function glint(e: MouseEvent<HTMLButtonElement>) {
  const el = e.currentTarget
  const r = el.getBoundingClientRect()
  if (!r.width) return
  el.style.setProperty('--mx', `${(((e.clientX - r.left) / r.width) * 100).toFixed(1)}%`)
  el.style.setProperty('--my', `${(((e.clientY - r.top) / r.height) * 100).toFixed(1)}%`)
}

function CardImpl(p: Props) {
  const hot = useHot(p.id)
  const isMarked = useMarked(p.id)
  const clockOn = useClockOn(p.id)
  const chip = p.due ? dueChip(p.due, p.today) : null
  const loose = p.from != null
  const cls = ['bk-card', p.slim ? 'bk-slim live' : 'bk-full', loose && 'bk-loose', p.claude && 'bk-claude', p.cursor && 'bk-dark', hot && 'bk-hot', p.dim && 'bk-dim']
  const right = chip ? <span className={chip.late ? 'bk-chip bk-late' : 'bk-chip'}>{chip.text}</span> : null
  const prog = progressOf(p.progress)
  return (
    <button
      type="button"
      className={cls.filter(Boolean).join(' ')}
      data-testid={`${p.slim ? 'slim' : 'card'}-${p.id}`}
      data-card={p.id}
      data-project={p.project}
      data-hot={hot ? '1' : undefined}
      data-cursor={p.cursor ? '1' : undefined}
      data-marked={isMarked ? '' : undefined}
      data-dim={p.dim ? '1' : undefined}
      data-by={p.claude ? 'claude' : undefined}
      title={p.title}
      draggable
      // A Shift+click selects no text.
      onMouseDown={(e: MouseEvent) => e.shiftKey && e.preventDefault()}
      // A plain click opens the task card; Ctrl/Cmd+click and Shift+click mark, and open nothing.
      onClick={(e: MouseEvent) => (e.ctrlKey || e.metaKey ? p.acts.mark(p.id, false) : e.shiftKey ? p.acts.mark(p.id, true) : p.acts.open(p.id))}
      onContextMenu={(e: MouseEvent) => {
        e.preventDefault()
        p.acts.menu(p.id, e.clientX, e.clientY)
      }}
      onMouseEnter={() => setHover(p.id)}
      onMouseLeave={() => setHover(null)}
      onMouseMove={p.slim ? undefined : glint}
      onDragStart={(e: DragEvent<HTMLButtonElement>) => {
        startDrag(e, p.id)
        e.currentTarget.classList.add('bk-lifted')
      }}
      onDragEnd={(e: DragEvent<HTMLButtonElement>) => {
        e.currentTarget.classList.remove('bk-lifted')
        endDrag()
      }}
    >
      <i className="bk-pane" aria-hidden="true" />
      {p.slim ? (
        <>
          <span className="bk-name">{boardTitle(p.title)}</span>
          {clockOn && <ClockMark />}
          {chip?.late ? right : <span className="bk-prog">{p.progress}</span>}
        </>
      ) : (
        <>
          <i className="bk-frost" aria-hidden="true" />
          <span className="bk-top">
            {p.from != null && <span className="bk-from">{p.from}/</span>}
            <span className="bk-name">{boardTitle(p.title)}</span>
            <span className="bk-sub">
              {/* VOICE `loose-foot`, `card-progress` */}
              <b className="bk-prog">{loose ? 'pulled out of its task' : prog.words}</b>
              {p.next && <span className="bk-next">{p.next}</span>}
            </span>
          </span>
          {prog.total > 0 && (
            <span className="bk-seam" aria-hidden="true">
              {prog.total <= SEGMENTS ? (
                Array.from({ length: prog.total }, (_, i) => <i key={i} data-on={i < prog.done ? '' : undefined} />)
              ) : (
                <>
                  {prog.done > 0 && <i data-on="" style={{ flexGrow: prog.done }} />}
                  {prog.done < prog.total && <i style={{ flexGrow: prog.total - prog.done }} />}
                </>
              )}
            </span>
          )}
          <span className="bk-foot">
            <span className="bk-who">
              <span className="bk-proj">{p.folder.trim() || '_'}</span>
              {/* VOICE `card-by` */}
              {p.claude && <ByClaude className="bk-by" />}
            </span>
            <span className="bk-marks">
              {clockOn && <ClockMark />}
              {p.urgent && <span className="bk-urgent">^</span>}
              {right}
            </span>
          </span>
        </>
      )}
    </button>
  )
}

export const Card = memo(CardImpl)
