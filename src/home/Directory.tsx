import { memo, useEffect, useMemo, useRef, type CSSProperties, type ReactNode } from 'react'
import { byId, childrenOf, isCard, kindOf, projectOf, searchPaths, tonightOf } from '../model/doc'
import { draftStats, draftsOf, type Draft } from '../model/draft'
import { pathTo } from '../model/nest'
import type { Doc, Lane, Node } from '../model/types'
import { dateOf } from '../shell/time'
import { AskItem } from './Asks'
import { waitingOf } from './waiting'
import { useClock } from './Clock'
import { columnsOf, wordsOf } from './columns'
import { draggedDraft, draggedId, endDrag, startDraftDrag } from './drag'
import { Field, Row, type Acts, type RowKind } from './Row'
import type { Ui } from './state'
import { useVault } from './useVault'
import './directory.css'

/*
 * The directory: a printed unix `tree` drawn sideways, one column per level
 * (~/, folders, tasks, subtasks), thin stems, the path to the cursor drawn
 * heavier. It is also the editor: every line takes the keys, the mouse and
 * drops, and new or renamed lines are typed in place. Tucked beside the board
 * it keeps folders and task names; the subtasks fold away.
 */

/** Everything one line needs, as primitives. */
type Shape = { t: Tree; node: Node; kind: RowKind }

type Tree = {
  acts: Acts
  doc: Doc
  ui: Ui
  now: Date
  today: string
  q: string
  /** While filtering: the hits and their ancestors. */
  keep: Set<number> | null
  /** The cursor's path, from its folder down to the cursor. */
  path: Set<number>
  folded: Set<number>
  /** Per row, a number that moves when anything its line or branch draws changes (`useRevs`). */
  revs: ReadonlyMap<number, number>
  /** The row a field is open on (or under, for a new line), and the rows above it: the only lines an edit draws on. */
  editPath: Set<number>
}

/**
 * What a row's line and branch draw from the row itself: its fields, and which
 * children it has, in order. A line that comes to draw another field must add
 * it here, or the line keeps its old look until something else moves it.
 */
const rowKey = (doc: Doc, n: Node): string =>
  [n.title, n.status, n.parent, n.by ?? '', n.due ?? '', n.start ?? '', n.urgent ? 1 : 0, n.loose ? 1 : 0, childrenOf(doc, n.id).map((k) => k.id).join(',')].join('\u0001')

/**
 * A number per row that moves whenever anything its line or its branch draws
 * changes: its own fields, its children, or anything below them. Every row is
 * a new object after any change (doc.ts copies the board), so an item cannot
 * tell by identity; with this one only the lines that changed, and the
 * folders and tasks above them, are drawn again.
 */
function useRevs(doc: Doc): ReadonlyMap<number, number> {
  const last = useRef<{ keys: Map<number, string>; revs: Map<number, number>; tick: number } | null>(null)
  return useMemo(() => {
    const was = last.current
    const tick = (was?.tick ?? 0) + 1
    const keys = new Map<number, string>()
    const dirty = new Set<number>()
    for (const n of doc.nodes) {
      const key = rowKey(doc, n)
      keys.set(n.id, key)
      if (was?.keys.get(n.id) !== key) dirty.add(n.id)
    }
    // Above a changed row, its task and folder draw it (counts, branches): they move too.
    for (const id of [...dirty]) {
      for (let up = byId(doc, id)?.parent ?? null; up != null && !dirty.has(up); up = byId(doc, up)?.parent ?? null) dirty.add(up)
    }
    const revs = new Map<number, number>()
    for (const id of keys.keys()) revs.set(id, dirty.has(id) ? tick : (was?.revs.get(id) ?? tick))
    last.current = { keys, revs, tick }
    return revs
  }, [doc])
}

function shownKids(t: Tree, parent: number | null): Node[] {
  return childrenOf(t.doc, parent).filter((n) => (t.ui.dusted || n.status !== 'dusted') && (!t.keep || t.keep.has(n.id)))
}

function rowOf({ t, node, kind }: Shape) {
  const { doc, ui, now, today } = t
  const card = kind !== 'folder' && isCard(doc, node)
  const done = node.status === 'done'
  const words = wordsOf(doc, node, now, today)
  const edit = ui.edit
  const editing =
    edit?.kind === 'rename' && edit.id === node.id
      ? 'rename'
      : edit?.kind === 'field' && edit.id === node.id && ui.open !== node.id && edit.field !== 'body' && edit.field !== 'prompt'
        ? edit.field
        : ''
  return (
    <Row
      acts={t.acts}
      id={node.id}
      kind={kind}
      title={node.title}
      q={t.q && node.title.toLowerCase().includes(t.q.toLowerCase()) ? t.q : ''}
      cursor={ui.cursor === node.id}
      box={kind === 'sub' && !card ? (done ? '[x]' : '[ ]') : ''}
      status={words.status?.[0] ?? ''}
      tone={words.status?.[1] ?? 'quiet'}
      meta={words.meta}
      urgent={words.urgent}
      wait={words.wait}
      late={words.late}
      claude={node.by === 'claude'}
      done={done}
      edit={editing}
    />
  )
}

/** A new line being typed: a folder, a task in a folder, or a subtask in a task. */
function NewLine({ acts, parent, before, lane, doc }: { acts: Acts; parent: number | null; before: number | null; lane?: Lane; doc: Doc }) {
  const where = parent == null ? 'new-folder' : kindOf(doc, parent) === 'project' ? 'new-task' : 'new-subtask'
  return (
    <Field
      acts={acts}
      label={parent == null ? 'New folder name' : 'New row'}
      onEnter={(text) => acts.run(where, parent == null ? { text, before } : { parent, before, text, ...(lane && { lane }) })}
    />
  )
}

/** The `.c` item classes: first, last, before the cursor's branch, on it. */
const itemCls = (i: number, n: number, on: number, extra = '') =>
  'dr-c' + (i === 0 ? ' f' : '') + (i === n - 1 ? ' l' : '') + (on >= 0 && i < on ? ' pv' : '') + (i === on ? ' on' : '') + extra

/**
 * The new line being typed under `parent`, when the directory draws it. A lane
 * add on the open board is the board's to draw; a new subtask while tucked
 * waits for the directory to open (Directory flips the face).
 */
function editUnder(t: Tree, parent: number, level: number) {
  const edit = t.ui.edit
  if (edit?.kind !== 'new' || edit.parent !== parent) return null
  if (t.ui.face === 'board' && (edit.lane || level >= 3)) return null
  return edit
}

/** The `_` ghost: at the end of every folder's branch; under a task only while the cursor is on it or inside it. */
const ghostUnder = (t: Tree, parent: number, level: number) => !t.keep && (level === 2 || (level === 3 && t.path.has(parent)))

/** Children of `parent`, with the new line being typed and the `_` ghost at the end. */
function Branch({ t, run, parent, level }: { t: Tree; run: Acts['run']; parent: number; level: number }) {
  const kids = shownKids(t, parent)
  const edit = editUnder(t, parent, level)
  const items: Array<{ key: string; on: boolean; body: ReactNode }> = kids.map((n) => ({
    key: String(n.id),
    on: t.path.has(n.id),
    body: <Item t={t} run={run} node={n} level={level} />,
  }))
  const typing = edit && { key: 'new', on: false, body: <NewLine acts={t.acts} parent={parent} before={edit.before} lane={edit.lane} doc={t.doc} /> }
  const at = edit?.before != null ? items.findIndex((x) => x.key === String(edit.before)) : -1
  if (typing && at >= 0) items.splice(at, 0, typing)
  else if (typing) items.push(typing)
  else if (ghostUnder(t, parent, level))
    items.push({
      key: 'ghost',
      on: false,
      body: (
        <button type="button" className="dr-ghost live" data-testid={`ghost-${parent}`} aria-label="New row" onClick={() => run(level === 2 ? 'new-task' : 'new-subtask', { parent })}>
          _
        </button>
      ),
    })
  const on = items.findIndex((x) => x.on)
  return (
    <>
      {items.map((x, i) => (
        <div key={x.key} className={itemCls(i, items.length, on)}>
          {x.body}
        </div>
      ))}
    </>
  )
}

type ItemProps = { t: Tree; run: Acts['run']; node: Node; level: number }

/**
 * Does a line (and everything under it) draw the same from `a` as from `b`?
 * Only what the line reads: a change elsewhere on the board repaints nothing
 * here (its rev has not moved), a cursor move repaints the old and new paths,
 * a swap repaints nothing (unless a line is being typed), so none walks 1,000
 * rows.
 */
function sameItem(a: ItemProps, b: ItemProps): boolean {
  const [x, y] = [a.t, b.t]
  if (a.node.id !== b.node.id || a.level !== b.level || a.run !== b.run) return false
  if (x.revs.get(a.node.id) !== y.revs.get(b.node.id)) return false
  if (x.today !== y.today || x.q !== y.q || x.keep !== y.keep || x.folded !== y.folded || x.acts !== y.acts) return false
  const [u, v] = [x.ui, y.ui]
  if (u.dusted !== v.dusted) return false
  // A field opening or closing (and the open card, which decides where a field is typed) draws only on its own row and those above it.
  const editing = x.editPath.has(a.node.id) || y.editPath.has(b.node.id)
  if (editing && (u.edit !== v.edit || u.open !== v.open || (u.edit != null && u.face !== v.face))) return false
  const id = a.node.id
  return x.path === y.path || (!x.path.has(id) && !y.path.has(id))
}

/** One folder, task or subtask: its line, and its branch when it has one. */
const Item = memo(function Item({ t, run, node, level }: ItemProps) {
  const kind: RowKind = level === 1 ? 'folder' : level === 2 ? 'task' : 'sub'
  const line = rowOf({ t, node, kind })
  const open = !t.folded.has(node.id)
  // A line with nothing under it (no children, no ghost, nothing being typed) draws no stem.
  const branchy =
    open &&
    (level === 1 ? !t.keep || shownKids(t, node.id).length > 0 : shownKids(t, node.id).length > 0 || ghostUnder(t, node.id, level + 1) || editUnder(t, node.id, level + 1) !== null)
  if (!branchy) {
    return (
      <div className="dr-nd" data-node={node.id}>
        <span className={`dr-hd dr-w${Math.min(level, 3)} ns`}>{line}</span>
      </div>
    )
  }
  const branch = <Branch t={t} run={run} parent={node.id} level={level + 1} />
  return (
    <div className="dr-nd" data-node={node.id}>
      <span className={`dr-hd dr-w${Math.min(level, 3)}` + (t.path.has(node.id) && t.ui.cursor !== node.id ? ' on' : '')}>
        {line}
        <i />
      </span>
      <div className="dr-kids">
        {level >= 2 ? (
          <div className="dr-fold">
            <div>{branch}</div>
          </div>
        ) : (
          branch
        )}
      </div>
    </div>
  )
}, sameItem)

/** Drops on `tonight/` put the row's card on the shelf. */
const tonightDrop = (run: Acts['run'], ctx: Acts['ctx']) => ({
  onDragOver: (e: React.DragEvent<HTMLElement>) => {
    if (draggedId(e) == null) return
    e.preventDefault()
    e.currentTarget.setAttribute('data-over', 'in')
  },
  onDragLeave: (e: React.DragEvent<HTMLElement>) => e.currentTarget.removeAttribute('data-over'),
  onDrop: (e: React.DragEvent<HTMLElement>) => {
    e.currentTarget.removeAttribute('data-over')
    const id = draggedId(e)
    endDrag()
    if (id == null) return
    e.preventDefault()
    const card = byId(ctx().doc, id)
    if (card && !card.tonight) run('tonight', { id })
  },
})

/** A draft dropped here is filed: into the folder `parent`, or (null) a new folder of its own. */
const draftDrop = (run: Acts['run'], parent: number | null) => ({
  onDragOver: (e: React.DragEvent<HTMLElement>) => {
    if (draggedDraft(e) == null) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
    e.currentTarget.setAttribute('data-over', 'in')
  },
  onDragLeave: (e: React.DragEvent<HTMLElement>) => e.currentTarget.removeAttribute('data-over'),
  onDrop: (e: React.DragEvent<HTMLElement>) => {
    e.currentTarget.removeAttribute('data-over')
    const id = draggedDraft(e)
    if (id == null) return
    endDrag()
    e.preventDefault()
    run('file-draft', { text: id, parent })
  },
})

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

/**
 * A draft waiting in inbox/: its head (the name, what it holds, a hover `x`;
 * dragged onto a folder or `+ new folder` it files there; reverse video while
 * the keys are on it), then its first lines, quiet, with their ticks, on
 * dashed stems until it is filed. Drawn by the Directory itself on every
 * pass, so it follows the draft and `ui.draft`.
 */
function DraftItem({ id, draft, on, acts }: { id: string; draft: Draft; on: boolean; acts: Acts }) {
  const { run, send } = acts
  const stats = draftStats(draft)
  const more = draft.lines.length - PREVIEW
  return (
    <div className="dr-dh">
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

export function Directory() {
  const { doc, ui, today, run, send, ctx, reading } = useVault()
  const acts = useMemo<Acts>(() => ({ run, send, ctx }), [run, send, ctx])

  // Subtasks live in the folded column: a new one started while tucked opens the directory first.
  const edit = ui.edit
  const subtaskWhileTucked = ui.face === 'board' && edit?.kind === 'new' && edit.parent != null && !edit.lane && kindOf(doc, edit.parent) !== 'project'
  useEffect(() => {
    if (subtaskWhileTucked) send({ type: 'face', face: 'tree' })
  }, [subtaskWhileTucked, send])

  // The prompt line filters the tree unless what is typed is a command.
  const q = useMemo(() => {
    const line = ui.line.trim()
    if (!line) return ''
    return reading.kind === 'filter' || reading.kind === 'create' ? line : ''
  }, [reading, ui.line])
  const keep = useMemo(() => (q ? searchPaths(doc, q) : null), [doc, q])
  const path = useMemo(() => new Set(ui.cursor != null ? pathTo(doc, ui.cursor) : []), [doc, ui.cursor])
  const folded = useMemo(() => new Set(ui.folded), [ui.folded])
  const revs = useRevs(doc)
  const drafts = useMemo(() => draftsOf(doc), [doc])
  const waits = useMemo(() => waitingOf(doc), [doc])
  // Counted from the names, once per change of the board (columns.ts): no line is measured on the page.
  const clocked = useClock()?.id ?? null
  const columns = useMemo(() => columnsOf(doc, { folded, dusted: ui.dusted, clocked, now: dateOf(today), today }), [doc, folded, ui.dusted, clocked, today])
  const widths = useMemo(() => ({ '--c1': columns.folder, '--c2': columns.task }) as CSSProperties, [columns])
  const editAt = edit == null ? null : edit.kind === 'new' ? edit.parent : edit.id
  const editPath = useMemo(() => new Set(editAt != null && byId(doc, editAt) ? pathTo(doc, editAt) : []), [doc, editAt])

  const t: Tree = { acts, doc, ui, now: dateOf(today), today, q, keep, path, folded, revs, editPath }
  const folders = shownKids(t, null)
  const picks = q ? [] : tonightOf(doc)
  const special = !q
  const roots = (special ? 2 : 0) + folders.length
  const onFolder = folders.findIndex((f) => path.has(f.id))
  const on = onFolder >= 0 ? onFolder + (special ? 2 : 0) : -1
  const newFolder = ui.edit?.kind === 'new' && ui.edit.parent === null

  return (
    <section
      className="dir"
      data-testid="dir"
      aria-label="Directory"
      onContextMenu={(e) => {
        // A row draws its own menu; empty ground gets the ground's (new folder, the keys).
        if (e.defaultPrevented || (e.target instanceof Element && e.target.closest('[data-testid^="row-"]'))) return
        e.preventDefault()
        send({ type: 'menu', menu: { id: null, x: e.clientX, y: e.clientY } })
      }}
    >
        <div className="dr-sh">directory</div>
        <div className="dr-tree" style={widths}>
          <div className="dr-nd">
            <span className={'dr-hd dr-w0' + (path.size ? ' on' : '')}>
              <button type="button" className="dr-name dr-fb dr-top live" onClick={() => run('focus-project', { id: null })}>
                ~/
              </button>
              <i />
            </span>
            <div className="dr-kids">
              {special && (
                <div className={itemCls(0, roots, on, ' g')}>
                  <div className="dr-nd">
                    <span className="dr-hd dr-w1" {...tonightDrop(run, ctx)}>
                      <button type="button" className="dr-name dr-fb dr-place" data-place="tonight">
                        tonight/
                      </button>
                      <i />
                    </span>
                    <div className="dr-kids">
                      {picks.length ? (
                        picks.map((n, i) => (
                          <div key={n.id} className={itemCls(i, picks.length, -1, n.status === 'done' ? ' dn' : '')}>
                            <button type="button" className="dr-name live" data-tonight={n.id} title={n.title} onClick={() => run('cursor-move', { id: n.id })}>
                              {n.title} <em className="dr-meta">→ {projectOf(doc, n.id)?.title}/</em>
                            </button>
                          </div>
                        ))
                      ) : (
                        <div className="dr-c f l dr-quiet">nothing<span className="dr-tail"> on tonight</span></div>
                      )}
                    </div>
                  </div>
                </div>
              )}
              {special && (
                <div className={itemCls(1, roots, on, ' g')}>
                  <div className="dr-nd">
                    <span className="dr-hd dr-w1">
                      <button type="button" className="dr-name dr-fb dr-place" data-place="inbox" onClick={() => run('jump-inbox')}>
                        inbox/
                      </button>
                      <i />
                    </span>
                    <div className="dr-kids">
                      {waits.map((w, i) => (
                        <div key={w.id} className={itemCls(i, waits.length + drafts.length, -1)}>
                          <AskItem item={w} on={ui.draft === w.id} now={t.now.getTime()} acts={acts} />
                        </div>
                      ))}
                      {drafts.length || waits.length ? (
                        drafts.map((d, i) => (
                          <div key={d.id} className={itemCls(waits.length + i, waits.length + drafts.length, -1)}>
                            <DraftItem id={d.id} draft={d.draft} on={ui.draft === d.id} acts={acts} />
                          </div>
                        ))
                      ) : (
                        <div className="dr-c f l dr-quiet">nothing<span className="dr-tail"> waiting</span></div>
                      )}
                    </div>
                  </div>
                </div>
              )}
              {folders.map((f, i) => (
                <div key={f.id} className={itemCls(i + (special ? 2 : 0), roots, on, ' g')}>
                  <Item t={t} run={run} node={f} level={1} />
                </div>
              ))}
            </div>
          </div>
          <div className="dr-foot">
            {newFolder ? (
              <NewLine acts={acts} parent={null} before={ui.edit?.kind === 'new' ? ui.edit.before : null} doc={doc} />
            ) : (
              <button type="button" className="dr-ghost live" data-testid="new-folder" onClick={() => run('new-folder')} {...draftDrop(run, null)}>
                + new folder
              </button>
            )}
          </div>
        </div>
      <button type="button" className="ground" aria-label="Open the directory" onClick={() => send({ type: 'face', face: 'tree' })} />
    </section>
  )
}
