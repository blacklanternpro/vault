import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ACTIVE_CAP, BOARD_LANES, allLaneGroups, doneToday, pulledFrom } from '../model/board'
import { byId, cardHits, progressOf, projectOf } from '../model/doc'
import type { Doc, Lane, Node } from '../model/types'
import { dateOf } from '../shell/time'
import { Card, type CardActs, type CardView } from './Card'
import { useHover } from './hover'
import { DropZone, Tucked, type Pile } from './Tucked'
import { useVault } from './useVault'
import { Wires } from './Wires'
import './board.css'

/*
 * The board: pending, r&d and active, each grouped by folder in directory
 * order (no names while the board is focused on one folder), and the done
 * chute. Beside the open directory it folds into its tucked form (Tucked).
 */

type BoardLane = (typeof BOARD_LANES)[number]
type ViewGroup = { project: number; name: string; cards: CardView[] }

const HEAD: Record<BoardLane, string> = { pending: 'pending', rnd: 'r&d', active: 'active' }

/**
 * Where a loose card came from, lower-case as the mock draws it: `r1i/network map`;
 * focused on its folder (no folder names on the board), just `network map`.
 */
function looseFrom(doc: Doc, n: Node, cwd: number | null): string {
  const word = (t: string | undefined) => (t?.trim() || '_').toLowerCase()
  const parent = word(byId(doc, n.parent)?.title)
  return cwd == null ? `${word(projectOf(doc, n.id)?.title)}/${parent}` : parent
}

function viewOf(doc: Doc, n: Node, cwd: number | null): CardView {
  const p = progressOf(doc, n.id)
  return {
    id: n.id,
    project: projectOf(doc, n.id)?.id ?? -1,
    title: n.title,
    next: n.next,
    from: n.loose ? looseFrom(doc, n, cwd) : undefined,
    progress: p.total ? `${p.done}/${p.total}` : '',
    due: n.due,
    urgent: n.urgent,
    claude: n.by === 'claude',
  }
}

type BoardActs = CardActs & {
  drop: (lane: Lane, id: number, before?: number) => void
  ghost: (lane: Lane) => void
  name: (lane: Lane, text: string) => void
  cancel: () => void
}

/** The card a drop lands above: the first card of the dragged one's own folder whose middle is below the pointer. */
function beforeAt(tray: HTMLElement, y: number, id: number, project: number | undefined): number | undefined {
  for (const el of tray.querySelectorAll<HTMLElement>('[data-card]')) {
    const at = Number(el.dataset.card)
    if (at === id || (project !== undefined && el.dataset.project !== String(project))) continue
    const r = el.getBoundingClientRect()
    if (y < r.top + r.height / 2) return at
  }
  return undefined
}

type LaneProps = {
  lane: BoardLane
  groups: ViewGroup[]
  named: boolean
  cursor: number | null
  dim: (c: CardView) => boolean
  today: string
  editing: boolean
  projectOfId: (id: number) => number | undefined
  acts: BoardActs
}

const BoardLaneView = memo(function BoardLaneView(p: LaneProps) {
  const count = p.groups.reduce((s, g) => s + g.cards.length, 0)
  const capped = p.lane === 'active'
  const card = (c: CardView) => <Card key={c.id} {...c} cursor={c.id === p.cursor} dim={p.dim(c)} today={p.today} acts={p.acts} />
  return (
    <div className="bk-lane" data-testid={`lane-${p.lane}`}>
      <div className="bk-lh">
        <span className={`bk-lname bk-c-${p.lane}`}>{HEAD[p.lane]}</span>
        <span className="bk-count" data-testid={`count-${p.lane}`} data-over={capped && count > ACTIVE_CAP ? '1' : undefined}>
          {capped ? `${count} of ${ACTIVE_CAP}` : count}
        </span>
      </div>
      <DropZone className="bk-tray" testId={`tray-${p.lane}`} take={(id, e) => p.acts.drop(p.lane, id, beforeAt(e.currentTarget, e.clientY, id, p.projectOfId(id)))}>
        {p.named
          ? p.groups.map((g) => (
              <div className="bk-group" key={g.project} data-testid={`group-${p.lane}-${g.project}`}>
                <div className="bk-folder">{g.name}/</div>
                {g.cards.map(card)}
              </div>
            ))
          : p.groups.flatMap((g) => g.cards).map(card)}
        {capped && Array.from({ length: Math.max(0, ACTIVE_CAP - count) }, (_, i) => <div className="bk-free" key={i}>free</div>)}
        {p.editing ? (
          <input
            className="bk-field"
            data-testid="lane-field"
            aria-label={`New task in ${HEAD[p.lane]}`}
            autoFocus
            onKeyDown={(e) => {
              if (e.key === 'Enter') p.acts.name(p.lane, e.currentTarget.value)
              if (e.key === 'Escape') p.acts.cancel()
            }}
            onBlur={(e) => {
              // Clicked away: what was typed is kept (as Enter); an empty field just closes.
              const text = e.currentTarget.value
              if (text.trim()) p.acts.name(p.lane, text)
              else p.acts.cancel()
            }}
          />
        ) : (
          <button type="button" className="bk-ghost" data-testid={`ghost-${p.lane}`} aria-label={`New task in ${HEAD[p.lane]}`} onClick={() => p.acts.ghost(p.lane)}>
            _
          </button>
        )}
      </DropZone>
    </div>
  )
})

/** The task card's width (drawer.css) and the room kept between it and the card it opened. */
const SHEET = 420
const CLEAR = 24

const behavior = (): ScrollBehavior => (matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth')

/**
 * While the task card or the sheet is open over the open board, the lanes
 * make room for it (a sheet's width of padding on the right) and an opened
 * card is scrolled clear of it; when it closes, the lanes scroll back to where
 * they were and the room goes. One swapped for the other keeps the same room.
 * True while the room is kept.
 */
function useRoomForSheet(scroller: React.RefObject<HTMLDivElement | null>, open: number | null, sheet: boolean, face: 'board' | 'tree'): boolean {
  const over = (open != null || sheet) && face === 'board'
  const [room, setRoom] = useState(over)
  const was = useRef<{ left: number; top: number } | null>(null)
  if (over && !room) setRoom(true)

  // Opened: remember where the lanes were, then bring the card (when one was opened) out from under the sheet.
  useLayoutEffect(() => {
    const box = scroller.current
    if (!over || !box) return
    if (was.current == null) was.current = { left: box.scrollLeft, top: box.scrollTop }
    const el = open == null ? null : box.querySelector<HTMLElement>(`[data-card="${open}"]`)
    if (!el) return
    const r = el.getBoundingClientRect()
    const view = box.getBoundingClientRect()
    const edge = Math.min(view.right, innerWidth - SHEET) - CLEAR
    const dx = r.right > edge ? r.right - edge : r.left < view.left ? r.left - view.left - CLEAR : 0
    const dy = r.bottom > view.bottom ? r.bottom - view.bottom + CLEAR : r.top < view.top ? r.top - view.top - CLEAR : 0
    if (dx || dy) box.scrollBy({ left: dx, top: dy, behavior: behavior() })
  }, [over, open, room, scroller])

  // Closed: scroll back, and give the room up once the lanes are there.
  useEffect(() => {
    const box = scroller.current
    if (over || !room) return
    const { left, top } = was.current ?? { left: 0, top: box?.scrollTop ?? 0 }
    was.current = null
    if (!box || (Math.abs(box.scrollLeft - left) < 1 && Math.abs(box.scrollTop - top) < 1)) return void setRoom(false)
    const done = () => setRoom(false)
    box.addEventListener('scrollend', done, { once: true })
    const late = window.setTimeout(done, 700)
    box.scrollTo({ left, top, behavior: behavior() })
    return () => {
      box.removeEventListener('scrollend', done)
      window.clearTimeout(late)
    }
  }, [over, room, scroller])
  return room
}

export function Board() {
  const { doc, ui, today, run, send, ctx, reading } = useVault()
  const hov = useHover()
  const lanesRef = useRef<HTMLDivElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const { cwd, cursor } = ui
  const room = useRoomForSheet(scrollRef, ui.open, ui.sheet != null, ui.face)

  // Every lane in one pass over the board (model/board.ts allLaneGroups), once per change.
  const lanes = useMemo(() => {
    const all = allLaneGroups(doc, cwd, today)
    const out = {} as Record<BoardLane, ViewGroup[]>
    for (const lane of BOARD_LANES) out[lane] = all[lane].map((g) => ({ project: g.project.id, name: g.project.title.trim() || '_', cards: g.cards.map((n) => viewOf(doc, n, cwd)) }))
    return out
  }, [doc, cwd, today])
  const { projectIndex, laneIndex } = useMemo(() => {
    const projectIndex = new Map<number, number>()
    const laneIndex = new Map<number, BoardLane>()
    for (const lane of BOARD_LANES)
      for (const g of lanes[lane])
        for (const c of g.cards) {
          projectIndex.set(c.id, g.project)
          laneIndex.set(c.id, lane)
        }
    return { projectIndex, laneIndex }
  }, [lanes])
  const projectOfId = useMemo(() => (id: number) => projectIndex.get(id) ?? projectOf(doc, id)?.id, [projectIndex, doc])
  const done = useMemo(() => doneToday(doc, dateOf(today).getTime()), [doc, today])
  const lastHits = useRef<Set<number> | null>(null)
  const hits = useMemo(() => {
    const line = ui.line.trim()
    const kind = line ? reading.kind : null
    // The create line matched nothing: every card dims, as the directory empties.
    const next = kind === 'create' ? new Set<number>() : kind === 'filter' ? cardHits(doc, line) : null
    // The same cards as the last letter: the same set, so no card is drawn again.
    const was = lastHits.current
    if (next && was && next.size === was.size && [...next].every((id) => was.has(id))) return was
    return (lastHits.current = next)
  }, [doc, ui.line, reading])
  // A folder hovered in the directory keeps its own cards lit.
  const lit = hov != null && byId(doc, hov)?.parent === null ? hov : null
  const dim = useMemo(() => (c: CardView) => (hits != null && !hits.has(c.id)) || (lit != null && c.project !== lit), [hits, lit])
  const pulled = useMemo(() => (cursor == null ? [] : pulledFrom(doc, cursor).map((n) => n.id)), [doc, cursor])

  // The pile's top: the hovered card when it is in the pile, else the cursor's.
  const liftOf = (lane: BoardLane) => (hov != null && laneIndex.get(hov) === lane ? hov : cursor)
  const liftRnd = liftOf('rnd')
  const liftPending = liftOf('pending')
  // The pile is the lane's cards, read from the lanes already worked out (model/board.ts `pile` takes the same top: the lifted card, else the first).
  const piles = useMemo(() => {
    const one = (lane: 'rnd' | 'pending', lift: number | null): Pile => {
      const cards = lanes[lane].flatMap((g) => g.cards)
      const top = (lift != null && cards.find((c) => c.id === lift)) || cards[0] || null
      return { top, under: top ? cards.length - 1 : 0, count: cards.length }
    }
    return { rnd: one('rnd', liftRnd), pending: one('pending', liftPending) }
  }, [lanes, liftRnd, liftPending])
  const active = useMemo(() => lanes.active.flatMap((g) => g.cards), [lanes])

  const acts = useMemo<BoardActs>(
    () => ({
      open: (id) => send({ type: 'open', id }),
      menu: (id, x, y) => send({ type: 'menu', menu: { id, x, y } }),
      mark: (id, range) => run('mark', range ? { id, text: 'range' } : { id }),
      drop: (lane, id, before) => run(`set-${lane}`, before === undefined ? { id } : { id, before }),
      ghost: (lane) => run('new-task', { lane }),
      name: (lane, text) => {
        const edit = ctx().ui.edit
        if (edit?.kind === 'new') run('new-task', { parent: edit.parent, before: edit.before, lane, text })
      },
      cancel: () => {
        if (ctx().ui.edit?.kind === 'new') send({ type: 'edit', edit: null })
      },
    }),
    [run, send, ctx],
  )

  const editing = ui.edit?.kind === 'new' && ui.edit.lane ? ui.edit.lane : null
  const tree = ui.face === 'tree'
  return (
    <section className="brd" data-testid="board" aria-label="Board">
      <div className="bk-sh">
        <span>board</span>
        <svg className="bk-ex" aria-hidden="true" width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <path d="M8 4H4v4M12 16h4v-4M4 4l5 5M16 16l-5-5" />
        </svg>
      </div>
      <div className="bk-scroll" ref={scrollRef} inert={tree} data-room={room ? '1' : undefined}>
        <div className="bk-lanes" ref={lanesRef}>
          {BOARD_LANES.map((lane) => (
            <BoardLaneView
              key={lane}
              lane={lane}
              groups={lanes[lane]}
              named={cwd == null}
              cursor={cursor}
              dim={dim}
              today={today}
              editing={editing === lane && !tree}
              projectOfId={projectOfId}
              acts={acts}
            />
          ))}
          <div className="bk-lane bk-done">
            <div className="bk-lh">
              <span className="bk-lname">done</span>
            </div>
            <DropZone className="bk-chute" testId="chute" take={(id) => acts.drop('done', id)}>
              <svg aria-hidden="true" width="22" height="28" viewBox="0 0 22 28">
                <path d="M11 2v22M3 16l8 8 8-8" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <span>done today {done}</span>
            </DropZone>
          </div>
          <Wires host={lanesRef} from={cursor} to={pulled} doc={doc} />
        </div>
      </div>
      <Tucked active={active} piles={piles} cursor={cursor} dim={dim} done={done} today={today} shown={tree} acts={acts} />
      <button type="button" className="ground" aria-label="Open the board" onClick={() => send({ type: 'face', face: 'board' })} />
    </section>
  )
}
