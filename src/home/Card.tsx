import { memo, type DragEvent, type MouseEvent } from 'react'
import { daysUntil } from '../model/doc'
import { dueWord } from '../model/dates'
import { dateOf } from '../shell/time'
import { ClockMark, useClockOn } from './Clock'
import { endDrag, startDrag } from './drag'
import { setHover, useHot } from './hover'
import { useMarked } from './marks'

/*
 * One task on the board, in two sizes: the open board's 88px card and the
 * tucked board's 40px slim card. Every prop is a plain value, so a change to
 * one row repaints only its own card. The running clock's dot and time sit in
 * the foot (slim: before the count), ticking on their own (Clock.tsx).
 */

/** What a card shows, read once per doc change (Board). */
export type CardView = {
  id: number
  project: number
  title: string
  next?: string
  /** A loose card (a subtask pulled onto the board): the path of the task it came out of, `r1i/network map`. */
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

function CardImpl(p: Props) {
  const hot = useHot(p.id)
  const isMarked = useMarked(p.id)
  const clockOn = useClockOn(p.id)
  const chip = p.due ? dueChip(p.due, p.today) : null
  const loose = p.from != null
  const cls = ['bk-card', p.slim ? 'bk-slim live' : 'bk-full', loose && 'bk-loose', p.claude && 'bk-claude', p.cursor && 'bk-dark', hot && 'bk-hot', p.dim && 'bk-dim']
  const right = chip ? <span className={chip.late ? 'bk-chip bk-late' : 'bk-chip'}>{chip.text}</span> : null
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
      onDragStart={(e: DragEvent<HTMLButtonElement>) => {
        startDrag(e, p.id)
        e.currentTarget.classList.add('bk-lifted')
      }}
      onDragEnd={(e: DragEvent<HTMLButtonElement>) => {
        e.currentTarget.classList.remove('bk-lifted')
        endDrag()
      }}
    >
      {p.slim ? (
        <>
          <span className="bk-name">
            {p.title.trim() || '_'}
            {p.cursor && <span className="bk-caret" aria-hidden="true">_</span>}
          </span>
          {clockOn && <ClockMark />}
          {chip?.late ? right : <span className="bk-prog">{p.progress}</span>}
        </>
      ) : (
        <>
          <span className="bk-top">
            {p.from != null && <span className="bk-from">{p.from}/</span>}
            <span className="bk-name">
              {p.title.trim() || '_'}
              {p.cursor && <span className="bk-caret" aria-hidden="true">_</span>}
            </span>
            {p.next && <span className="bk-next">{p.next}</span>}
          </span>
          <span className="bk-foot">
            {/* VOICE `loose-foot` */}
            <span className="bk-prog">{loose ? 'pulled out of its task' : p.progress}</span>
            <span className="bk-marks">
              {clockOn && <ClockMark />}
              {p.urgent && <span className="bk-urgent">^</span>}
              {p.claude && !chip?.late ? <span>← claude</span> : right}
            </span>
          </span>
        </>
      )}
    </button>
  )
}

export const Card = memo(CardImpl)
