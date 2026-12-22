import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { formatDuration } from '../model/brief'
import { dueWord } from '../model/dates'
import { byId, projectOf } from '../model/doc'
import { matchReport, parseReport, type PlanRow } from '../model/report'
import { reviewOf, rotLine } from '../model/review'
import { exportText, exportedWord, lastExport, sizeLabel, snapStamp } from '../model/store'
import { hoursOf, monthOf, timesheetRows } from '../model/timesheet'
import type { Doc, Node } from '../model/types'
import { ACTIONS, fileBytes, tokenLine, wireLine } from './actions'
import { typed } from './keys'
import { ClaudeView, OnlineView } from './OnlineSheet'
import { onlineValue } from './onlineWords'
import { SinceView } from './SinceSheet'
import type { SheetView } from './state'
import { useVault, type Vault } from './useVault'
import './sheet.css'

/*
 * The one slide-in sheet: settings, snapshots, the wire, time, the weekly
 * review, a report. It slides in where the task card does, on the task card's
 * own frame (`.drawer`: place and 420px; `dw-in`: the slide), so the two
 * cannot drift apart; the state never has both open. In it ↑↓ or `j`/`k`
 * move among the rows, Enter is the row's own, `x` and Esc close it (ACTIONS
 * focus rule 6). No modal: the board stays live beside it.
 *
 * A kind's view is `VIEWS[kind]`: it draws its own `SheetFrame` (a title can
 * carry data, `time · dec 2026`) holding `SheetRow`s. A kind with no view
 * yet draws the frame and `_`. The settings list draws a row for each id in
 * `SETTINGS` once that action is in the registry, with what
 * `SETTING_VALUE[id]` says on its right.
 */

type Kind = SheetView['kind']

/** The sheet's accessible name, per kind (VOICE §4.1). */
// oxlint-disable-next-line react/only-export-components -- the names sit beside the frame that carries them
export const SHEET_NAME: Record<Kind, string> = {
  settings: 'Settings',
  snapshots: 'Snapshots',
  wire: 'Sync',
  time: 'Time by folder',
  review: 'Weekly review',
  report: 'Report',
  note: 'Note',
  online: 'Online board',
  claude: 'Set up Claude',
  since: 'While you were out',
}

/** The settings list, in this order. */
// oxlint-disable-next-line react/only-export-components -- the plan's interface: the list sits beside the sheet that draws it
export const SETTINGS: readonly string[] = ['export-file', 'import-file', 'snapshots', 'online', 'claude', 'wire', 'timesheet', 'review']

/** The size of the file `export` would write for this board, worked out once per board. */
const sizes = new WeakMap<Doc, string>()
function exportSize(doc: Doc): string {
  let size = sizes.get(doc)
  if (size === undefined) {
    size = sizeLabel(fileBytes(exportText(doc)))
    sizes.set(doc, size)
  }
  return size
}

/** The export row: the file's size and when one was last written. VOICE `size`, `last-export`; never is in the late colour, the file being the only real backup. */
function exportValue(v: Vault): ReactNode {
  const at = lastExport()
  return (
    <>
      {exportSize(v.doc)} · <span className={at === null ? 'sh-late' : undefined}>{exportedWord(at, Date.now())}</span>
    </>
  )
}

/** What a settings row says on its right (`184 KB · exported today`, `on`), by action id. */
const SETTING_VALUE: Partial<Record<string, (v: Vault) => ReactNode>> = {
  'export-file': exportValue,
  snapshots: (v) => String(v.snaps().length),
  online: (v) => onlineValue(v.online, Date.now()),
  wire: (v) => (v.wire.on ? 'on' : 'off'),
}

const typing = (el: EventTarget | null) =>
  el instanceof HTMLElement && (el.isContentEditable || (el.tagName === 'INPUT' && (el as HTMLInputElement).type !== 'checkbox') || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT')

/** What the keys walk: a disabled button (nothing left to apply) cannot take focus, so it is no stop. */
const ROWS = '[data-row]:not(:disabled)'

/**
 * The sheet's list keys (ACTIONS focus rule 6): ↑↓ or `j`/`k` move among its
 * rows (from outside them, to the first or the last), `x` closes it. True when
 * the key was one of them. The frame's own keys come here, and so do the
 * home's while a sheet is open and focus has left it for the page.
 */
// oxlint-disable-next-line react/only-export-components -- one walk for the frame's keys and the home's: it sits beside the frame
export function sheetKey(box: HTMLElement, key: string, close: () => void): boolean {
  const dir = key === 'j' || key === 'ArrowDown' ? 1 : key === 'k' || key === 'ArrowUp' ? -1 : 0
  if (key !== 'x' && !dir) return false
  if (key === 'x') {
    close()
    return true
  }
  const rows = [...box.querySelectorAll<HTMLElement>(ROWS)]
  const at = rows.indexOf(document.activeElement as HTMLElement)
  ;(rows[at < 0 ? (dir > 0 ? 0 : rows.length - 1) : Math.min(Math.max(at + dir, 0), rows.length - 1)] ?? box).focus()
  return true
}

/** The sheet's frame: the head (its title, drawn, and `x`) and the keys among its rows. */
export function SheetFrame(p: { kind: Kind; name: string; title: string; children: ReactNode }) {
  const { send } = useVault()
  const box = useRef<HTMLElement>(null)
  const close = () => send({ type: 'sheet', sheet: null })

  // Focus moves in on open: to the first row, else the frame. A field that took it first (autoFocus) keeps it.
  useEffect(() => {
    const el = box.current
    if (!el || el.contains(document.activeElement)) return
    ;(el.querySelector<HTMLElement>(ROWS) ?? el).focus()
  }, [])

  const onKey = (e: KeyboardEvent<HTMLElement>) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return
    if (typing(e.target)) {
      // A text field keeps its keys; Esc in it goes back to the sheet, one level, as in the task card.
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      box.current?.focus()
      return
    }
    if (!box.current || !sheetKey(box.current, typed(e), close)) return
    e.preventDefault()
    e.stopPropagation()
  }

  return (
    <aside ref={box} className="drawer sh" role="dialog" aria-label={p.name} data-testid="sheet" data-sheet={p.kind} tabIndex={-1} onKeyDown={onKey}>
      <header className="sh-head">
        <h2 className="sh-title">{p.title}</h2>
        <button type="button" className="sh-close" data-testid="sheet-close" aria-label="Close the sheet" onClick={close}>
          x
        </button>
      </header>
      <div className="sh-body">{p.children}</div>
    </aside>
  )
}

/** One row of a sheet's list: a button the list keys move among. */
export function SheetRow(p: { id: string; label: string; value?: ReactNode; onPick: () => void }) {
  return (
    <button type="button" className="sh-row" data-row="1" data-testid={`sheet-${p.id}`} onClick={p.onPick}>
      <span className="sh-label">{p.label}</span>
      {p.value && <span className="sh-value">{p.value}</span>}
    </button>
  )
}

/** An empty list. */
export function SheetEmpty() {
  return <p className="sh-empty">_</p>
}

/** The short list: export, import, snapshots, online, set up claude, wire, time, review (the cog is their mouse path). A list, never a settings app. */
function Settings() {
  const vault = useVault()
  const defs = SETTINGS.flatMap((id) => ACTIONS.filter((a) => a.id === id))
  return (
    <SheetFrame kind="settings" name={SHEET_NAME.settings} title="settings">
      {defs.length ? defs.map((def) => <SheetRow key={def.id} id={def.id} label={def.label} value={SETTING_VALUE[def.id]?.(vault)} onPick={() => vault.run(def.id)} />) : <SheetEmpty />}
    </SheetFrame>
  )
}

/** The saved boards, newest first; Enter on a row puts it back (the board it replaces is snapshotted first). */
function Snapshots() {
  const { snaps, run } = useVault()
  const list = snaps()
  return (
    <SheetFrame kind="snapshots" name={SHEET_NAME.snapshots} title="snapshots · last 10 · daily · weekly">
      {list.length ? list.map((b, i) => <SheetRow key={b.at} id={`snap-${i + 1}`} label={`${i + 1}\u00a0\u00a0${snapStamp(b.at)}`} value={`${b.doc.nodes.length} rows`} onPick={() => run('snapshots', { at: b.at })} />) : <SheetEmpty />}
    </SheetFrame>
  )
}

/**
 * The PC helper's bridge: how it answers, whether a token is saved (never the
 * token), and the one switch, which runs `wire on` or `wire off`.
 */
function Wire() {
  const { wire, run } = useVault()
  return (
    <SheetFrame kind="wire" name={SHEET_NAME.wire} title="wire">
      <p className="sh-line">{wireLine(wire)}</p>
      <p className="sh-line sh-quiet">{tokenLine(wire)}</p>
      <button type="button" role="switch" aria-checked={wire.on} aria-label="Sync with the PC helper" className="sh-row" data-row="1" data-testid="sheet-switch" onClick={() => run('wire', { text: wire.on ? 'off' : 'on' })}>
        <span className="sh-label">{wire.on ? 'on' : 'off'}</span>
      </button>
    </SheetFrame>
  )
}

/** The month's hours by folder beside all time: a table, never a list the keys walk. */
function Time({ view }: { view: SheetView }) {
  const { doc } = useVault()
  const month = monthOf(view.kind === 'time' ? view.month : undefined, Date.now()) ?? monthOf(undefined, Date.now())!
  const { rows, month: spent, all } = timesheetRows(doc, month)
  const time = (s: number) => (s ? formatDuration(s) : '\u2014')
  return (
    <SheetFrame kind="time" name={SHEET_NAME.time} title={`time \u00b7 ${month.label}`}>
      {rows.length ? (
        <table className="sh-table">
          <thead>
            <tr>
              <th scope="col">folder</th>
              <th scope="col">this month</th>
              <th scope="col">hours</th>
              <th scope="col">all time</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.project.id}>
                <th scope="row">{r.project.title.trim() || '_'}</th>
                <td>{time(r.month)}</td>
                <td>{hoursOf(r.month)}</td>
                <td>{time(r.all)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row">total</th>
              <td>{time(spent)}</td>
              <td>{hoursOf(spent)}</td>
              <td>{time(all)}</td>
            </tr>
          </tfoot>
        </table>
      ) : (
        <SheetEmpty />
      )}
    </SheetFrame>
  )
}

/** The task card's opener, handed over before the sheet goes: a pick in the sheet leaves focus on <body>, so closing the card would have nowhere to return to. */
function focusTaskOf(id: number) {
  // The side that is open first: its row or card is where the eye is.
  const card = `[data-testid="card-${id}"]`
  const row = `[data-testid="row-${id}"] [data-part="name"]`
  const tree = document.querySelector('[data-testid="home"]')?.getAttribute('data-face') === 'tree'
  for (const sel of tree ? [row, card] : [card, row]) {
    const at = document.querySelector<HTMLElement>(sel)
    at?.focus()
    if (at && document.activeElement === at) return
  }
  document.querySelector<HTMLElement>('[data-testid="home"]')?.focus()
}

/** The week: what got done, what stopped moving, what is due, what was left to rot. A line opens its task card; stuck and rotting lines carry `dust`. */
function Review() {
  const { doc, send, run } = useVault()
  const r = reviewOf(doc, Date.now())
  const open = (id: number) => {
    focusTaskOf(id)
    send({ type: 'open', id })
  }
  /** The line goes with its task: focus stays in the list, on the row that takes its place. */
  const dustIt = (from: HTMLElement, id: number) => {
    const frame = from.closest('aside')
    const at = [...(frame?.querySelectorAll('[data-row]') ?? [])].indexOf(from.previousElementSibling as Element)
    run('set-dusted', { id })
    setTimeout(() => {
      const rows = frame?.querySelectorAll<HTMLElement>('[data-row]')
      if (rows?.length) rows[Math.min(Math.max(at, 0), rows.length - 1)].focus()
      else frame?.focus()
    })
  }
  const folder = (n: Node) => {
    const p = projectOf(doc, n.id)
    return p && p.id !== n.id ? p.title.trim() || '_' : ''
  }
  const meta = (n: Node, tail?: string) => [folder(n), tail].filter(Boolean).join(' \u00b7 ')
  const now = Date.now()
  const line = (n: Node, tail: string | undefined, dust: boolean, id = `review-${n.id}`) => {
    const name = n.title.trim() || '_'
    return (
      <div className="sh-pair" key={id}>
        <SheetRow id={id} label={name} value={meta(n, tail)} onPick={() => open(n.id)} />
        {dust && (
          <button type="button" className="sh-dust" aria-label={`Dust ${name}`} onClick={(e) => dustIt(e.currentTarget, n.id)}>
            dust
          </button>
        )}
      </div>
    )
  }
  const idle = (n: Node) => `untouched ${Math.floor((now - (n.touched ?? now)) / 86_400_000)}d`
  const section = (head: string, count: number, lines: ReactNode[]) => (
    <section className="sh-section" aria-label={head}>
      <h3 className="sh-sub">
        {head} <span className="sh-count">{count}</span>
      </h3>
      {lines.length ? lines : <SheetEmpty />}
    </section>
  )
  return (
    <SheetFrame kind="review" name={SHEET_NAME.review} title="what actually happened">
      {section('DONE THIS WEEK', r.done.length, r.done.map(({ node }) => line(node, undefined, false)))}
      {section('STUCK', r.stuck.length, r.stuck.map((n) => line(n, idle(n), true)))}
      {section('DUE NEXT 7 DAYS', r.due.length, r.due.map((n) => line(n, dueWord(n.due!, new Date(now)), false, `review-due-${n.id}`)))}
      {section('ROTTING', r.rotting.length, r.rotting.map((n) => line(n, rotLine(n), true)))}
    </SheetFrame>
  )
}

/** A plan row's key, so retyping the report keeps the ticks the person set. */
const planKey = (r: PlanRow) => (r.kind === 'leftOff' ? 'leftOff' : `${r.kind}:${r.title}`)

/** A plan row in words (VOICE `report-rows`): what applying it does. */
function planLine(r: PlanRow): string {
  if (r.kind === 'tick') return `tick ${r.matched}`
  if (r.kind === 'add') return `add ${r.title}`
  if (r.kind === 'addDone') return `add ${r.title}, done`
  return `left off: ${r.text}`
}

/**
 * The agent's reply (pasted in, or already there from a report waiting in
 * inbox/), the plan it amounts to as a checklist (every row ticked to start),
 * and one button that applies what is ticked as one undo step. The text is
 * only ever read as ticks, new lines and a left-off note: a command in it is
 * shown as a line that was not applied. A waiting report can be dismissed
 * here too; with no task to apply it to, it is its words and that button.
 */
function ReportView({ view }: { view: SheetView }) {
  const { doc, run, inbox } = useVault()
  const id = (view.kind === 'report' ? view.id : null) ?? -1
  const key = view.kind === 'report' ? view.report : undefined
  const task = byId(doc, id)
  const [left] = useState(() => inbox.find((l) => l.kind === 'report' && l.id === key))
  const [text, setText] = useState(left?.kind === 'report' ? left.report.text : '')
  const [off, setOff] = useState<ReadonlySet<string>>(() => new Set())
  const parsed = useMemo(() => parseReport(text), [text])
  const plan = useMemo(() => (task ? matchReport(doc, id, parsed) : { rows: [], already: [] }), [doc, id, task, parsed])
  const chosen = plan.rows.filter((r) => !off.has(planKey(r)))
  const toggle = (key: string, on: boolean) =>
    setOff((set) => {
      const next = new Set(set)
      if (on) next.delete(key)
      else next.add(key)
      return next
    })
  const dismiss = key !== undefined && (
    <button type="button" className="sh-apply" data-row="1" onClick={() => run('dismiss-report', { text: key })}>
      dismiss
    </button>
  )
  if (!task) {
    return (
      <SheetFrame kind="report" name={SHEET_NAME.report} title={'report \u00b7 no task'}>
        <pre className="sh-words" data-testid="report-words">
          {text}
        </pre>
        {dismiss}
      </SheetFrame>
    )
  }
  return (
    <SheetFrame kind="report" name={SHEET_NAME.report} title={`report \u00b7 ${task.title.trim() || '_'}`}>
      <textarea
        className="sh-report"
        data-testid="report-input"
        aria-label="Report"
        rows={7}
        autoFocus={key === undefined}
        value={text}
        placeholder={'## Report\n- [x] subtask you finished\n- [ ] something new\nLeft off: where you got to'}
        onChange={(e) => setText(e.target.value)}
      />
      {plan.rows.length ? (
        <ul className="sh-plan" data-testid="report-plan" aria-label="Plan">
          {plan.rows.map((r) => {
            const key = planKey(r)
            return (
              <li key={key}>
                <label className="sh-plan-row">
                  <input type="checkbox" data-row="1" checked={!off.has(key)} onChange={(e) => toggle(key, e.target.checked)} />
                  <span className="sh-label">{planLine(r)}</span>
                </label>
              </li>
            )
          })}
        </ul>
      ) : (
        <SheetEmpty />
      )}
      {plan.already.length > 0 && <p className="sh-line sh-quiet">already there: {plan.already.join(' \u00b7 ')}</p>}
      {parsed.notes.length > 0 && <p className="sh-line sh-quiet">not applied: {parsed.notes.join(' \u00b7 ')}</p>}
      <button
        type="button"
        className="sh-apply"
        data-row="1"
        disabled={!chosen.length}
        onClick={() => {
          // The task card comes back after the apply: hand it the focus first, so closing it has somewhere to return to; a refusal keeps the sheet, and the focus in it.
          const from = document.activeElement
          focusTaskOf(id)
          run('report', { id, rows: chosen, ...(key !== undefined && { report: key }) })
          if (from instanceof HTMLElement) setTimeout(() => from.isConnected && from.focus())
        }}
      >
        {chosen.length ? `apply ${chosen.length}` : 'apply'}
      </button>
      {dismiss}
    </SheetFrame>
  )
}

/** A note in full, to read or copy, with what can be done with it. */
function NoteView({ view }: { view: SheetView }) {
  const { doc, run } = useVault()
  const note = view.kind === 'note' ? doc.notes.find((n) => n.id === view.note) : undefined
  if (!note) return null
  return (
    <SheetFrame kind="note" name={SHEET_NAME.note} title={note.date ? `note \u00b7 ${note.date}` : 'note'}>
      <pre className="sh-words" data-testid="note-words">
        {note.text}
      </pre>
      <button type="button" className="sh-apply" data-row="1" onClick={() => run('file-line', { text: note.id })}>
        file
      </button>
      <button type="button" className="sh-apply" data-row="1" onClick={() => run('remove-note', { text: note.id })}>
        remove
      </button>
    </SheetFrame>
  )
}

/** One view per kind; each later task adds its own. */
// oxlint-disable-next-line react/only-export-components -- the plan's interface: the views sit beside the sheet that draws them
export const VIEWS: Partial<Record<Kind, (p: { view: SheetView }) => ReactNode>> = {
  settings: Settings,
  snapshots: Snapshots,
  wire: Wire,
  time: Time,
  review: Review,
  report: ReportView,
  note: NoteView,
  online: OnlineView,
  claude: ClaudeView,
  since: SinceView,
}

/** The sheet while one is open; it gives focus back to whatever had it when it closes. */
export function SideSheet() {
  const { ui } = useVault()
  const view = ui.sheet
  const shown = view != null
  const was = useRef(false)
  const opener = useRef<HTMLElement | null>(null)

  // A layout effect, so it reads focus before the frame's own (passive) effect moves it in.
  useLayoutEffect(() => {
    const before = was.current
    was.current = shown
    if (!before && shown) {
      const had = document.activeElement
      opener.current = had instanceof HTMLElement && had !== document.body ? had : null
    } else if (before && !shown) {
      const back = opener.current?.isConnected ? opener.current : null
      opener.current = null
      // Only the focus the sheet took away with it: a press on a row or card that closed it keeps its own.
      const now = document.activeElement
      if (now && now !== document.body) return
      // Nothing scrolls to it: the card or row being pressed must stay under the pointer (as the task card's).
      ;(back ?? document.querySelector<HTMLElement>('[data-testid="home"]'))?.focus({ preventScroll: true })
    }
  }, [shown])

  if (!view) return null
  const View = VIEWS[view.kind]
  if (View) return <View key={view.kind === 'report' ? `report-${view.report ?? view.id}` : view.kind} view={view} />
  return (
    <SheetFrame key={view.kind} kind={view.kind} name={SHEET_NAME[view.kind]} title={view.kind}>
      <SheetEmpty />
    </SheetFrame>
  )
}
