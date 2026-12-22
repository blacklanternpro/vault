import { memo, startTransition, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, type MouseEvent } from 'react'
import { ACTIVE_CAP, BOARD_LANES, allLaneGroups, doneThisWeek, pulledFrom, type DoneDay } from '../model/board'
import { UNSORTED, folderNamed } from '../model/capture'
import { byId, cardHits, progressOf, projectOf } from '../model/doc'
import type { Doc, Lane, Node } from '../model/types'
import { dateOf } from '../session/time'
import { Card, type CardActs, type CardView } from './Card'
import { endDrag, startDrag } from './drag'
import { setHover, useHover } from './hover'
import { LensDefs } from './lens'
import { boardTitle } from './title'
import { DropZone, Tucked, type Pile } from './Tucked'
import { useVault } from './useVault'
import { Wires } from './Wires'
import './board.css'

/*
 * The board: a picture, with the work resting on it in glass. Pending, r&d and
 * active, each grouped by folder in directory order (the folder's name is on
 * each card's foot), and the done stack: this week's finished cards as small
 * tiles, a group a day, each tucked a little under the one above. Beside the
 * open directory it folds into its tucked form (Tucked).
 */

type BoardLane = (typeof BOARD_LANES)[number]
type ViewGroup = { project: number; name: string; cards: CardView[] }

const HEAD: Record<BoardLane, string> = { pending: 'Pending', rnd: 'R&D', active: 'Active' }
const INDEX: Record<BoardLane, string> = { pending: '01', rnd: '02', active: '03' }

/** Past this many cards in the lanes the glass goes plain (no live blur, no bent edge): the speed budget on a big board. */
const GLASS_BUDGET = 90

/**
 * Where a loose card came from, lower-case as the mock draws it: `harbour/network map`;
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
    folder: projectOf(doc, n.id)?.title ?? '',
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
  /** No folder in scope for the field: it says how to name one. */
  loose: boolean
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
        {/* The small figure is the lane's place in the run, and its key: 1 2 3 send a card there. */}
        <span className="bk-ix" aria-hidden="true">
          {INDEX[p.lane]}
        </span>
        <span className={`bk-lname bk-c-${p.lane}`}>{HEAD[p.lane]}</span>
        <span className="bk-count" data-testid={`count-${p.lane}`} data-over={capped && count > ACTIVE_CAP ? '1' : undefined}>
          {capped ? `${count}/${ACTIVE_CAP}` : count}
        </span>
        <button type="button" className="bk-add" data-testid={`ghost-${p.lane}`} aria-label={`New task in ${HEAD[p.lane]}`} onClick={() => p.acts.ghost(p.lane)}>
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
            <path d="M8 2v12M2 8h12" />
          </svg>
        </button>
      </div>
      <DropZone className="bk-tray" testId={`tray-${p.lane}`} take={(id, e) => p.acts.drop(p.lane, id, beforeAt(e.currentTarget, e.clientY, id, p.projectOfId(id)))}>
        {p.editing && (
          <input
            className="bk-field"
            data-testid="lane-field"
            aria-label={`New task in ${HEAD[p.lane]}`}
            placeholder={p.loose ? 'name it, or folder/ name it' : 'new task'}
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
        )}
        {p.named
          ? p.groups.map((g) => (
              <div className="bk-group" key={g.project} data-testid={`group-${p.lane}-${g.project}`}>
                {g.cards.map(card)}
              </div>
            ))
          : p.groups.flatMap((g) => g.cards).map(card)}
        {/* VOICE `slots-free` */}
        {capped && count < ACTIVE_CAP && <div className="bk-free">{ACTIVE_CAP - count === 1 ? 'one slot free' : `${ACTIVE_CAP - count} slots free`}</div>}
      </DropZone>
    </div>
  )
})

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const clockOf = (at: number) => {
  const d = new Date(at)
  return `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`
}

type TileProps = { id: number; title: string; folder: string; at: number; day: string; z: number; open: boolean; dim: boolean; acts: BoardActs }

/** One finished card in the done stack: its folder's name on a small glass tile; a click opens its task card. */
const DoneTile = memo(function DoneTile(p: TileProps) {
  const name = boardTitle(p.title)
  return (
    <div className="bk-tw" style={{ zIndex: p.z }}>
      <button
        type="button"
        className={p.dim ? 'bk-tile bk-dim' : 'bk-tile'}
        data-testid={`tile-${p.id}`}
        data-tile={p.id}
        data-on={p.open ? '' : undefined}
        data-dim={p.dim ? '1' : undefined}
        aria-label={`${name}, ${p.folder}, done ${p.day} ${clockOf(p.at)}`}
        draggable
        onClick={() => p.acts.open(p.id)}
        onContextMenu={(e: MouseEvent) => {
          e.preventDefault()
          p.acts.menu(p.id, e.clientX, e.clientY)
        }}
        onMouseEnter={() => setHover(p.id)}
        onMouseLeave={() => setHover(null)}
        onDragStart={(e) => startDrag(e, p.id)}
        onDragEnd={endDrag}
      >
        {p.folder.trim() || '_'}
      </button>
      <span className="bk-tip" aria-hidden="true">
        {name}
        <b>{clockOf(p.at)}</b>
      </span>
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
 * A press on a card closes the task card before the click that opens the next,
 * so the lanes do not start back while a card is pressed, and a pressed card
 * keeps the pointer: with the lanes moved in between, the button came up on
 * something else and nothing opened.
 * True while the room is kept.
 */
function useRoomForSheet(scroller: React.RefObject<HTMLDivElement | null>, open: number | null, sheet: boolean, face: 'board' | 'tree'): boolean {
  const over = (open != null || sheet) && face === 'board'
  const [room, setRoom] = useState(over)
  const [held, setHeld] = useState(false)
  const was = useRef<{ left: number; top: number } | null>(null)
  if (over && !room) setRoom(true)

  // Pressed: the lanes do not start back yet. On the window, so it is known before Home's own press closes the task card.
  const kept = useRef(room)
  useLayoutEffect(() => void (kept.current = room), [room])
  useEffect(() => {
    let late = 0
    const down = (e: PointerEvent) => {
      const box = scroller.current
      const at = e.target instanceof Element ? e.target.closest('[data-card], [data-tile]') : null
      if (!box || !at || !box.contains(at)) return
      window.clearTimeout(late)
      // Lanes already on their way cannot be stopped for sure: the pressed card keeps the pointer, so the click is its own wherever it has gone.
      at.setPointerCapture(e.pointerId)
      if (kept.current) setHeld(true)
    }
    // The click comes just after the button is up (a touch's a moment later): it opens its card first.
    const up = () => {
      late = window.setTimeout(() => setHeld(false), 50)
    }
    window.addEventListener('pointerdown', down, true)
    window.addEventListener('pointerup', up, true)
    window.addEventListener('pointercancel', up, true)
    return () => {
      window.clearTimeout(late)
      window.removeEventListener('pointerdown', down, true)
      window.removeEventListener('pointerup', up, true)
      window.removeEventListener('pointercancel', up, true)
    }
  }, [scroller])

  // Opened: remember where the lanes were, then bring the card (when one was opened) out from under the sheet.
  useLayoutEffect(() => {
    const box = scroller.current
    if (!over || !box) return
    if (was.current == null) was.current = { left: box.scrollLeft, top: box.scrollTop }
    const el = open == null ? null : box.querySelector<HTMLElement>(`[data-card="${open}"], [data-tile="${open}"]`)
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
    if (over || !room || held) return
    const { left, top } = was.current ?? { left: 0, top: box?.scrollTop ?? 0 }
    // Kept until the lanes are there: a card opened (or pressed) on the way still goes back to the same place.
    const done = () => {
      was.current = null
      setRoom(false)
    }
    if (!box || (Math.abs(box.scrollLeft - left) < 1 && Math.abs(box.scrollTop - top) < 1)) return done()
    box.addEventListener('scrollend', done, { once: true })
    const late = window.setTimeout(done, 700)
    box.scrollTo({ left, top, behavior: behavior() })
    return () => {
      box.removeEventListener('scrollend', done)
      window.clearTimeout(late)
    }
  }, [over, room, held, scroller])
  return room
}

/** How long the board has to be quiet before the lanes behind the open directory catch up. */
const CATCH_UP_MS = 1000

/**
 * `live`, or while nobody can see what it draws (`hidden`), what it last was:
 * brought up to date once the changes stop, so no key pays for cards behind
 * the open directory. Shown again, it is `live` in that same render.
 */
function useHeld<T>(live: T, hidden: boolean): T {
  const held = useRef(live)
  const [, catchUp] = useReducer((n: number) => n + 1, 0)
  if (!hidden) held.current = live
  useEffect(() => {
    if (held.current === live) return
    const t = window.setTimeout(() => {
      held.current = live
      startTransition(catchUp)
    }, CATCH_UP_MS)
    return () => window.clearTimeout(t)
  }, [live, hidden])
  return held.current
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
  // This week's finished cards, a group a day (model/board.ts doneThisWeek); today's count is its first group.
  const week = useMemo<DoneDay[]>(() => doneThisWeek(doc, dateOf(today).getTime(), cwd), [doc, today, cwd])
  const done = week[0]?.ago === 0 ? week[0].cards.length : 0
  const weekCount = week.reduce((sum, g) => sum + g.cards.length, 0)
  const folderOf = useMemo(() => (id: number) => projectOf(doc, id)?.title ?? '', [doc])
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
  const dim = useMemo(() => (c: Pick<CardView, 'id' | 'project'>) => (hits != null && !hits.has(c.id)) || (lit != null && c.project !== lit), [hits, lit])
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
  // `unsorted/` is where a task goes for want of a folder, so being in it is still having none in scope.
  const into = ui.edit?.kind === 'new' ? ui.edit.parent : null
  const loose = editing != null && (into == null || into === folderNamed(doc, UNSORTED)?.id)
  const tree = ui.face === 'tree'
  const where = cwd == null ? '' : (byId(doc, cwd)?.title.trim() ?? '')
  /** All that the lanes and the done stack draw, held while the directory is over them. */
  const live = useMemo(
    () => ({ doc, lanes, week, weekCount, done, dim, cursor, pulled, projectOfId, folderOf, named: cwd == null, open: ui.open }),
    [doc, lanes, week, weekCount, done, dim, cursor, pulled, projectOfId, folderOf, cwd, ui.open],
  )
  const at = useHeld(live, tree)
  const cards = BOARD_LANES.reduce((sum, lane) => sum + lanes[lane].reduce((n, g) => n + g.cards.length, 0), 0)
  return (
    <section className="brd" data-testid="board" aria-label="Board" data-glass={cards > GLASS_BUDGET ? 'lite' : 'full'}>
      <div className="bk-wall" aria-hidden="true" />
      <LensDefs />
      <div className="bk-sh">
        {/* Which project the board is showing, when it is showing one: top left, as `directory` heads the directory. Drawn in caps by the style. */}
        {where && (
          <span className="bk-where" data-testid="board-project">
            {where}
          </span>
        )}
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
              groups={at.lanes[lane]}
              named={at.named}
              cursor={at.cursor}
              dim={at.dim}
              today={today}
              editing={editing === lane && !tree}
              loose={loose && editing === lane}
              projectOfId={at.projectOfId}
              acts={acts}
            />
          ))}
          <div className="bk-lane bk-done">
            <div className="bk-lh">
              <span className="bk-ix" aria-hidden="true">
                04
              </span>
              <span className="bk-lname">Done</span>
              <span className="bk-count" data-testid="count-done">
                {at.weekCount}
              </span>
            </div>
            <DropZone className="bk-chute" testId="chute" take={(id) => acts.drop('done', id)}>
              {/* VOICE `done-today`: said for a screen reader; the stack shows it as the Today group. */}
              <span className="bk-sr">done today {at.done}</span>
              {at.week.map((g) => {
                const day = g.ago === 0 ? 'Today' : DAYS[g.day]
                return (
                  <div className="bk-day" key={g.ago} data-testid={`done-day-${g.ago}`}>
                    <div className="bk-dh">
                      <span>{day}</span>
                      <span>{g.cards.length}</span>
                    </div>
                    {g.cards.map((c, i) => (
                      <DoneTile key={c.node.id} id={c.node.id} title={c.node.title} folder={at.folderOf(c.node.id)} at={c.at} day={day.toLowerCase()} z={g.cards.length - i} open={at.open === c.node.id} dim={at.dim({ id: c.node.id, project: at.projectOfId(c.node.id) ?? -1 })} acts={acts} />
                    ))}
                  </div>
                )
              })}
              {/* VOICE `done-none` */}
              {at.week.length === 0 && <p className="bk-none">nothing yet this week</p>}
            </DropZone>
          </div>
          <Wires host={lanesRef} from={at.cursor} to={at.pulled} doc={at.doc} />
        </div>
      </div>
      <Tucked active={active} piles={piles} cursor={cursor} dim={dim} done={done} today={today} shown={tree} acts={acts} />
      <button type="button" className="ground" aria-label="Open the board" onClick={() => send({ type: 'face', face: 'board' })} />
    </section>
  )
}
