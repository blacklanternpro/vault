import { memo, type DragEvent, type MouseEvent } from 'react'
import { daysUntil } from '../model/doc'
import { dateOf, dayMonth, dueTone } from '../shell/time'
import { endDrag, startDrag } from './drag'
import { setHover, useHot } from './hover'

/*
 * One task on the board, in two sizes: the open board's 88px card and the
 * tucked board's 40px slim card. Every prop is a plain value, so a change to
 * one row repaints only its own card.
 */

/** What a card shows, read once per doc change (Board). */
export type CardView = {
  id: number
  project: number
  title: string
  next?: string
  /** A loose card: the task it was pulled out of. */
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
}

type Props = CardView & { slim?: boolean; cursor: boolean; dim: boolean; today: string; acts: CardActs }

const WEEK = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const

/** The due chip's word (VOICE `overdue`, `late-today`): `2d late`, `today`, `tmrw`, `fri`, `21 Nov`. */
function dueChip(due: string, today: string): { text: string; late: boolean } {
  const now = dateOf(today)
  const days = daysUntil(due, now)
  if (dueTone(days) === 'overdue') return { text: `${-days}d late`, late: true }
  if (days === 0) return { text: 'today', late: false }
  if (days === 1) return { text: 'tmrw', late: false }
  if (days < 7) return { text: WEEK[dateOf(due).getDay()], late: false }
  return { text: dayMonth(dateOf(due), now), late: false }
}

function CardImpl(p: Props) {
  const hot = useHot(p.id)
  const chip = p.due ? dueChip(p.due, p.today) : null
  const cls = ['bk-card', p.slim ? 'bk-slim live' : 'bk-full', p.claude && 'bk-claude', p.cursor && 'bk-dark', hot && 'bk-hot', p.dim && 'bk-dim']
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
      data-dim={p.dim ? '1' : undefined}
      data-by={p.claude ? 'claude' : undefined}
      title={p.title}
      draggable
      onClick={() => p.acts.open(p.id)}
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
            <span className="bk-prog">{p.progress}</span>
            <span className="bk-marks">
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
