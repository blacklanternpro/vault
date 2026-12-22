import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { doneReceipt } from '../model/board'
import { formatDuration, stampOf } from '../model/brief'
import { thinBrief } from '../model/cowork'
import { dueWord } from '../model/dates'
import { byId, cardOf, linesOf, progressOf, projectOf, trailOf } from '../model/doc'
import { MAX_PROMPT, type Node } from '../model/types'
import { ByClaude } from './ByClaude'
import { useClockOn } from './Clock'
import type { Edit } from './state'
import { typed } from './keys'
import { boardTitle } from './title'
import { useVault } from './useVault'
import './drawer.css'

/*
 * The task card: a 420px sheet that slides over the board from the right.
 * Every part is a plain labelled field that saves through the action
 * registry: one-line fields on Enter or blur, long fields (description,
 * prompt) once, when focus leaves them, so a visit is one undo step.
 * VAULT never sends anything: the Cowork button only hands over a copy and a
 * prefilled link (the registry's `cowork`), and Jake presses send.
 */

type FieldName = Extract<Edit, { kind: 'field' }>['field']

const STATUS: Record<string, string> = { pending: 'pending', rnd: 'r&d', active: 'active', done: 'done', dusted: 'dusted' }
/** The status word under the name: the board's own spelling of the lane. */
const SAID: Record<string, string> = { pending: 'Pending', rnd: 'R&D', active: 'Active', done: 'Done', dusted: 'Dusted' }
const TRAIL = 8
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']

/** `12 dec, 2d early` · `9 dec, 1d late` · `12 dec, on time` (VOICE `done-due`). */
function dueSaid(due: { iso: string; early: number }): string {
  const [, m, d] = due.iso.split('-').map(Number)
  const how = due.early === 0 ? 'on time' : due.early > 0 ? `${due.early}d early` : `${-due.early}d late`
  return `${d} ${MONTHS[m - 1]}, ${how}`
}

/** VOICE late-today / overdue, as the directory prints them (`dueWord`): `today` `tmrw` `fri` `12 dec` `2d late`. */
function dayWord(iso: string, today: string): { text: string; late: boolean } {
  const text = dueWord(iso, new Date(`${today}T00:00:00`))
  return { text, late: text.endsWith(' late') }
}

/** The task card while one is open; it gives focus back to the row or card it came from when it closes. */
export function Drawer() {
  const { ui } = useVault()
  const was = useRef<number | null>(null)
  const opener = useRef<HTMLElement | null>(null)

  // A layout effect, so it runs before the sheet's own (passive) effect moves focus in.
  useLayoutEffect(() => {
    const before = was.current
    was.current = ui.open
    if (before == null && ui.open != null) {
      opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    } else if (before != null && ui.open == null) {
      const back =
        (opener.current?.isConnected ? opener.current : null) ??
        document.querySelector<HTMLElement>(`[data-testid="card-${before}"], [data-testid="row-${before}"] [data-part="name"]`)
      opener.current = null
      // The row and card are gone (another tab deleted the task): keep focus in the home, not on <body>.
      // Nothing scrolls to it: a press on another row or card closed this one, and that one must stay under the pointer.
      ;(back ?? document.querySelector<HTMLElement>('[data-testid="home"]'))?.focus({ preventScroll: true })
    }
  }, [ui.open])

  if (ui.open == null) return null
  return <Sheet key={ui.card} id={ui.open} />
}

function Sheet({ id }: { id: number }) {
  const { doc, ui, today, run, send, ctx } = useVault()
  const node = byId(doc, id)
  const sheet = useRef<HTMLElement>(null)
  const fields = useRef<Partial<Record<FieldName, HTMLElement | null>>>({})
  const [linking, setLinking] = useState(false)
  const clocked = useClockOn(id)
  const want = ui.edit?.kind === 'field' && ui.edit.id === id ? ui.edit.field : null

  // Focus moves in on open; a field edit for this card (`;` `'` `>` `!` on its row) focuses that field.
  useEffect(() => {
    if (want === 'link') setLinking(true)
    const el = want ? fields.current[want] : null
    if (el) el.focus()
    else if (!sheet.current?.contains(document.activeElement)) sheet.current?.focus()
  }, [want])

  /** After a line goes: focus the next line of its list, else the one before, else the list's add control. */
  const refocus = useRef<{ list: string; at: number; add: string } | null>(null)
  useEffect(() => {
    const r = refocus.current
    if (!r || !sheet.current) return
    refocus.current = null
    const lines = sheet.current.querySelectorAll<HTMLElement>(r.list)
    ;(lines[r.at] ?? lines[r.at - 1] ?? sheet.current.querySelector<HTMLElement>(r.add))?.focus()
  })

  if (!node) return null

  /** Run a text action; the refusal it said (`not a date…`), or null when it took. */
  const attempt = (action: string, text: string): string | null => {
    const before = ctx().ui.say
    run(action, { id, text })
    const said = ctx().ui.say
    return said && said !== before && said.code === 1 ? said.text : null
  }
  /** Esc in a field: drop what was typed and go back to the sheet. */
  const back = () => {
    if (ctx().ui.edit) send({ type: 'edit', edit: null })
    sheet.current?.focus()
  }
  /** Focus left a field with nothing to save: the edit that opened it is over. */
  const release = () => {
    const edit = ctx().ui.edit
    if (edit?.kind === 'field' && edit.id === id) send({ type: 'edit', edit: null })
  }
  const unlink = (url: string, at: number) => {
    refocus.current = { list: '.dw-link a', at, add: '[data-add="link"]' }
    run('link-remove', { id, text: url })
  }
  const dropLine = (line: number, at: number) => {
    refocus.current = { list: '.dw-line .dw-tick', at, add: '[data-testid="drawer-add-sub"]' }
    run('delete', { id: line })
  }
  const keep = (field: FieldName) => (el: HTMLElement | null) => {
    fields.current[field] = el
  }

  /** A one-line field for `field`, saved by the registry's `action`. */
  const line = (field: FieldName, action: string, value: string, more: Partial<LineProps> = {}) => (
    <Line
      id={`dw-${field.toLowerCase()}`}
      testId={`drawer-${field.toLowerCase()}`}
      value={value}
      inRef={keep(field)}
      back={back}
      release={release}
      save={(text) => attempt(action, text)}
      {...more}
    />
  )

  const project = projectOf(doc, id)
  const lane = STATUS[node.status] ?? ''
  const due = node.due ? dayWord(node.due, today) : null
  const start = node.start ? dayWord(node.start, today) : null
  const lines = linesOf(doc, id)
  const ticks = progressOf(doc, id)
  const trail = trailOf(doc, id).slice(0, TRAIL)
  const now = Date.now()
  // A finished card opens on what was done (VOICE `done-receipt`).
  const receipt = node.status === 'done' ? doneReceipt(doc, id) : null

  return (
    <aside ref={sheet} className="drawer dw" data-testid="drawer" role="dialog" aria-labelledby="dw-name" tabIndex={-1}>
      <header className="dw-head">
        <div className="dw-top">
          <span className="dw-crumb">{[project && project.id !== id ? project.title.toLowerCase() : '', lane].filter(Boolean).join(' / ')}</span>
          <button type="button" className="dw-close" data-testid="drawer-close" aria-label="Close the task card" onClick={() => send({ type: 'open', id: null })}>
            <svg aria-hidden="true" width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
              <path d="M2.5 2.5l9 9M11.5 2.5l-9 9" />
            </svg>
          </button>
        </div>
        <div className="dw-title">
          <Name node={node} back={back} onSave={(text) => run('rename', { id, text })} />
          {node.by === 'claude' && <ByClaude className="dw-claude" />}
        </div>
        {/* Plain words, underlined when they hold, coloured where the colour means something. No chips (Jake, 12 Dec). */}
        <div className="dw-flags">
          {lane && <span className={`dw-lane dw-${node.status}`}>{SAID[node.status]}</span>}
          <button type="button" className="dw-flag" aria-pressed={!!node.tonight} aria-label="On tonight" onClick={() => run('tonight', { id })}>
            tonight
          </button>
          <button type="button" className="dw-flag dw-urgent" aria-pressed={!!node.urgent} aria-label="Urgent" onClick={() => run('set-urgent', { id })}>
            urgent
          </button>
          {project && project.id !== id && <span className="dw-proj">{boardTitle(project.title)}</span>}
        </div>
      </header>

      <div className="dw-scroll">
        {receipt && (
          <section className="dw-part dw-receipt" data-testid="drawer-done" aria-label="What was done">
            <h3 className="dw-label">done</h3>
            <dl className="dw-rc">
              <div>
                <dt>finished</dt>
                <dd>{stampOf(receipt.at, now)}</dd>
              </div>
              <div>
                <dt>due</dt>
                <dd data-late={receipt.due && receipt.due.early < 0 ? '' : undefined}>{receipt.due ? dueSaid(receipt.due) : 'no date'}</dd>
              </div>
              <div>
                <dt>clocked</dt>
                <dd>{receipt.spent ? formatDuration(receipt.spent) : 'nothing'}</dd>
              </div>
              <div>
                <dt>subtasks</dt>
                <dd>{receipt.lines.total ? `${receipt.lines.done} of ${receipt.lines.total} ticked` : 'none'}</dd>
              </div>
            </dl>
            <div className="dw-acts">
              <button type="button" className="dw-btn" data-testid="drawer-undone" onClick={() => run('set-pending', { id })}>
                send back to pending
              </button>
            </div>
          </section>
        )}
        <Part label="description" htmlFor="dw-body">
          <Long
            id="dw-body"
            testId="drawer-body"
            cls="dw-text"
            value={node.body ?? ''}
            placeholder="_"
            inRef={keep('body')}
            back={back}
            release={release}
            save={(text) => run('set-body', { id, text })}
          />
        </Part>
        <section className="dw-part">
          <h3 className="dw-label">metadata</h3>
          <div className="dw-meta">
            <div className="dw-cell">
              <label htmlFor="dw-due">due</label>
              {line('due', 'set-due', due?.text ?? '', { mono: true, late: due?.late, title: node.due })}
            </div>
            <div className="dw-cell">
              <label htmlFor="dw-start">starts</label>
              {line('start', 'set-start', start?.text ?? '', { mono: true, title: node.start })}
            </div>
            <div className="dw-cell dw-wide">
              <label htmlFor="dw-next">next</label>
              {line('next', 'set-next', node.next ?? '')}
            </div>
            <div className="dw-cell dw-wide">
              <label htmlFor="dw-leftoff">left off</label>
              {line('leftOff', 'left-off', node.leftOff ?? '')}
            </div>
          </div>
        </section>

        <section className="dw-part">
          <div className="dw-subhead">
            <h3 className="dw-label">subtasks</h3>
            {ticks.total > 0 && (
              <>
                {/* VOICE `card-count` */}
                <span className="dw-count" data-testid="drawer-count">
                  {ticks.done} / {ticks.total} · {Math.round((ticks.done / ticks.total) * 100)}%
                </span>
                <span className="dw-bar" aria-hidden="true">
                  <i style={{ width: `${(ticks.done / ticks.total) * 100}%` }} />
                </span>
              </>
            )}
          </div>
          <ul className="dw-lines">
            {lines.map(({ node: line, depth }, at) => (
              <SubLine key={line.id} line={line} depth={depth} cursor={ui.cursor === line.id && line.id !== id} run={run} drop={() => dropLine(line.id, at)} />
            ))}
          </ul>
          <NewLine back={back} onAdd={(text) => run('new-subtask', { parent: id, text })} />
        </section>

        <Part label="links">
          <ul className="dw-links">
            {(node.links ?? []).map((l, i) => (
              <li
                key={`${i}-${l.url}`}
                className="dw-link"
                onKeyDown={(e) => {
                  // `x` on a focused link line removes it; the row keys never see it.
                  if (!destroys(e)) return
                  e.preventDefault()
                  e.stopPropagation()
                  unlink(l.url, i)
                }}
              >
                <a href={l.url} target="_blank" rel="noopener noreferrer">
                  {l.label}
                </a>
                <button type="button" className="dw-x" aria-label={`Remove the link ${l.label}`} data-testid={`drawer-unlink-${i}`} onClick={() => unlink(l.url, i)}>
                  x
                </button>
              </li>
            ))}
          </ul>
          {linking ? (
            line('link', 'link', '', { mono: true, label: 'New link', autoFocus: true, after: () => setLinking(false), back: () => (setLinking(false), back()) })
          ) : (
            <button type="button" className="dw-ghost" data-add="link" onClick={() => setLinking(true)}>
              add a link
            </button>
          )}
        </Part>

        <Part label="handoff">
          <pre className="dw-brief" data-testid="drawer-brief">
            {thinBrief(doc, cardOf(doc, id)?.id ?? id)}
          </pre>
          <div className="dw-acts">
            <button type="button" className="dw-btn dw-cowork" onClick={() => run('cowork', { id })}>
              open in cowork
            </button>
            <button type="button" className="dw-btn" onClick={() => run('brief', { id })}>
              copy as brief
            </button>
            <button type="button" className="dw-btn" onClick={() => run('clock', { id })}>
              {clocked ? 'stop clock' : 'start clock'}
            </button>
            <button type="button" className="dw-btn" onClick={() => run('report', { id })}>
              paste report
            </button>
          </div>
        </Part>

        <Part label="prompt" htmlFor="dw-prompt">
          <Long
            id="dw-prompt"
            testId="drawer-prompt"
            cls="dw-prompt"
            value={node.prompt ?? ''}
            placeholder="no prompt yet."
            max={MAX_PROMPT}
            inRef={keep('prompt')}
            back={back}
            release={release}
            save={(text) => run('set-prompt', { id, text })}
          />
          {node.prompt && (
            <div className="dw-acts">
              <button type="button" className="dw-btn" onClick={() => run('copy-prompt', { id })}>
                copy
              </button>
            </div>
          )}
        </Part>

        <Part label="trail">
          {trail.length ? (
            <ol className="dw-trail">
              {trail.map((e, i) => (
                <li key={`${e.at}-${i}`}>
                  <span className="dw-stamp">{stampOf(e.at, now)}</span>
                  {e.text}
                </li>
              ))}
            </ol>
          ) : (
            <p className="dw-trail dw-empty">_</p>
          )}
        </Part>
      </div>
      <NoteLine inRef={keep('note')} back={back} release={release} onAdd={(text) => run('note', { id, text })} />
    </aside>
  )
}

function Part({ label, htmlFor, children }: { label: string; htmlFor?: string; children: ReactNode }) {
  return (
    <section className="dw-part">
      {htmlFor ? (
        <label className="dw-label" htmlFor={htmlFor}>
          {label}
        </label>
      ) : (
        <h3 className="dw-label">{label}</h3>
      )}
      {children}
    </section>
  )
}

/** The task name; a click makes it a field (Enter or blur keeps it, Esc backs out). */
function Name({ node, back, onSave }: { node: Node; back: () => void; onSave: (text: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null)
  const over = useRef(false)
  const done = (keep: boolean) => {
    if (over.current) return
    over.current = true
    if (keep && draft != null && draft.trim() && draft !== node.title) onSave(draft)
    setDraft(null)
  }
  if (draft == null)
    return (
      <h2 id="dw-name" className="dw-name">
        <button
          type="button"
          className="dw-namebtn"
          title={node.title}
          onClick={() => {
            over.current = false
            setDraft(node.title)
          }}
        >
          {boardTitle(node.title)}
        </button>
      </h2>
    )
  return (
    <h2 id="dw-name" className="dw-name">
      <input
        className="dw-namein"
        aria-label="Rename"
        autoFocus
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => done(true)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') done(true)
          if (e.key === 'Escape') {
            done(false)
            back()
          }
        }}
      />
    </h2>
  )
}

/** Calls `flush` as the page goes. A reload or a tab close fires no blur: what was typed is saved then, before the session's last-seen stamp (capture runs first). Returns the way to stop. */
function leaving(flush: () => void): () => void {
  const onHide = () => {
    if (document.visibilityState === 'hidden') flush()
  }
  window.addEventListener('pagehide', flush, true)
  document.addEventListener('visibilitychange', onHide, true)
  return () => {
    window.removeEventListener('pagehide', flush, true)
    document.removeEventListener('visibilitychange', onHide, true)
  }
}

type LineProps = {
  id: string
  testId: string
  value: string
  /** The refusal to show under the field, or null when it took. */
  save: (text: string) => string | null
  back: () => void
  release: () => void
  inRef: (el: HTMLElement | null) => void
  mono?: boolean
  late?: boolean
  title?: string
  label?: string
  after?: () => void
  autoFocus?: boolean
}

/** A one-line field: saves on Enter or blur; a refusal stays under it with what was typed. */
function Line(p: LineProps) {
  const [draft, setDraft] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  /** Set by Enter (saved) and Esc (dropped), so the blur that follows saves nothing. */
  const skip = useRef(false)
  /** What the page saved as it went out of sight, so the blur that may follow does not save it again. */
  const flushed = useRef<string | null>(null)
  const pending = useRef({ draft, value: p.value, save: p.save })
  pending.current = { draft, value: p.value, save: p.save }
  useEffect(() => leaving(() => {
    const { draft, value, save } = pending.current
    if (draft != null && draft !== value && draft !== flushed.current && save(draft) == null) flushed.current = draft
  }), [])
  const commit = (): boolean => {
    if (draft == null) return true
    if (draft === flushed.current) {
      setDraft(null)
      p.after?.()
      return true
    }
    const refused = p.save(draft)
    setErr(refused)
    if (refused) return false
    setDraft(null)
    p.after?.()
    return true
  }
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && commit()) {
      skip.current = true
      e.currentTarget.blur()
    }
    if (e.key === 'Escape') {
      skip.current = true
      setDraft(null)
      setErr(null)
      p.back()
    }
  }
  return (
    <>
      <input
        id={p.id}
        ref={p.inRef}
        data-testid={p.testId}
        className={p.mono ? 'dw-field dw-mono' : 'dw-field'}
        data-late={p.late && draft == null ? '1' : undefined}
        aria-label={p.label}
        aria-invalid={err ? true : undefined}
        aria-describedby={err ? `${p.id}-err` : undefined}
        title={p.title}
        autoFocus={p.autoFocus}
        autoComplete="off"
        spellCheck={!p.mono}
        placeholder="_"
        value={draft ?? p.value}
        onChange={(e) => {
          flushed.current = null
          setDraft(e.target.value)
        }}
        onBlur={() => {
          const skipped = skip.current
          skip.current = false
          if (draft == null || skipped) {
            p.release()
            p.after?.()
          } else if (!commit()) p.release() // refused: the error and the draft stay, but the keys are free again
        }}
        onKeyDown={onKey}
      />
      {err && (
        <p id={`${p.id}-err`} className="dw-err" data-testid={`${p.testId}-error`} role="alert">
          {err}
        </p>
      )}
    </>
  )
}

type LongProps = {
  id: string
  testId: string
  cls: string
  value: string
  save: (text: string) => void
  back: () => void
  release: () => void
  inRef: (el: HTMLElement | null) => void
  placeholder?: string
  max?: number
}

/** A long field that grows with its text and saves once, when focus leaves it. */
function Long(p: LongProps) {
  const [draft, setDraft] = useState<string | null>(null)
  const el = useRef<HTMLTextAreaElement | null>(null)
  /** What is typed and not saved yet, and the save to use: read when the card goes away with focus still inside. */
  const pending = useRef<{ text: string | null; save: (text: string) => void; was: string }>({ text: null, save: p.save, was: p.value })
  pending.current.save = p.save
  pending.current.was = p.value
  useEffect(() => {
    const flush = () => {
      const { text, save, was } = pending.current
      pending.current.text = null
      if (text != null && text !== was) save(text)
    }
    const stop = leaving(flush)
    return () => {
      stop()
      flush()
    }
  }, [])
  const value = draft ?? p.value
  useLayoutEffect(() => {
    const t = el.current
    if (!t) return
    t.style.height = 'auto'
    t.style.height = `${t.scrollHeight}px`
  }, [value])
  return (
    <textarea
      id={p.id}
      ref={(t) => {
        el.current = t
        p.inRef(t)
      }}
      data-testid={p.testId}
      className={`dw-field ${p.cls}`}
      rows={1}
      placeholder={p.placeholder}
      maxLength={p.max}
      value={value}
      onChange={(e) => {
        setDraft(e.target.value)
        pending.current.text = e.target.value
      }}
      onBlur={() => {
        pending.current.text = null
        if (draft != null && draft !== p.value) p.save(draft)
        else p.release()
        setDraft(null)
      }}
      onKeyDown={(e) => {
        // Esc keeps what was typed: focus goes back to the sheet, and the blur saves it as one undo step.
        if (e.key === 'Escape') p.back()
      }}
    />
  )
}

/** The keys that delete, unmodified: in the card they act only on the focused line. */
const destroys = (e: KeyboardEvent) => (typed(e) === 'x' || e.key === 'Delete' || e.key === 'Backspace') && !e.ctrlKey && !e.metaKey && !e.altKey

/** One subtask line: the same row as in the directory, ticked, deleted and added through the registry. */
function SubLine({ line, depth, cursor, run, drop }: { line: Node; depth: number; cursor: boolean; run: (id: string, t?: { id: number }) => void; drop: () => void }) {
  const done = line.status === 'done'
  return (
    <li
      className="dw-line"
      onKeyDown={(e) => {
        // `d` on a focused line ticks that line, as `x` deletes it: keys in the card act on the focused line.
        if (typed(e) === 'd' && !e.ctrlKey && !e.metaKey && !e.altKey) {
          e.preventDefault()
          e.stopPropagation()
          run('tick', { id: line.id })
          return
        }
        // `x` `Delete` `Backspace` on a focused line delete that line, never the open task.
        if (!destroys(e)) return
        e.preventDefault()
        e.stopPropagation()
        drop()
      }}
      data-cursor={cursor ? '1' : undefined}
      data-done={done ? '1' : undefined}
      style={{ paddingLeft: `${(depth - 1) * 18}px` }}
    >
      <button
        type="button"
        className="dw-tick"
        role="checkbox"
        aria-checked={done}
        aria-label={line.title.trim() || '_'}
        data-testid={`drawer-tick-${line.id}`}
        onClick={() => run('tick', { id: line.id })}
      >
        <i className="dw-box" />
      </button>
      <span className="dw-ltext" title={line.title}>
        {line.title.trim() || '_'}
        {line.body && <span className="dw-lbody">{line.body}</span>}
      </span>
      {line.by === 'claude' && <ByClaude className="dw-claude" />}
      <button type="button" className="dw-x" aria-label={`Delete ${line.title.trim() || 'this line'}`} onClick={drop}>
        x
      </button>
    </li>
  )
}

/**
 * The foot of the card: a note, added to the task's trail as typed (Enter or
 * the button). It stays in the board; nothing is sent anywhere (VOICE `note`).
 */
function NoteLine({ inRef, back, release, onAdd }: { inRef: (el: HTMLElement | null) => void; back: () => void; release: () => void; onAdd: (text: string) => void }) {
  const [text, setText] = useState('')
  const field = useRef<HTMLInputElement | null>(null)
  const add = () => {
    if (!text.trim()) return
    onAdd(text)
    setText('')
    field.current?.focus() // the button goes quiet once the line is empty: the keys stay on the line, ready for the next note
  }
  return (
    <footer className="dw-say">
      <input
        ref={(el) => {
          field.current = el
          inRef(el)
        }}
        id="dw-note"
        className="dw-sayin"
        data-testid="drawer-note"
        aria-label="Add a note to the trail"
        placeholder="add a note…"
        autoComplete="off"
        maxLength={500}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={release}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            add()
          } else if (e.key === 'Escape') {
            e.preventDefault()
            e.stopPropagation()
            setText('')
            back()
          }
        }}
      />
      <button type="button" className="dw-btn" data-testid="drawer-note-add" disabled={!text.trim()} onClick={add}>
        add
      </button>
    </footer>
  )
}

/** The add line under the subtasks: a field that adds a line on each Enter, until Esc or blur. */
function NewLine({ back, onAdd }: { back: () => void; onAdd: (text: string) => void }) {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const dropped = useRef(false)
  if (!open)
    return (
      <button type="button" className="dw-ghost" data-testid="drawer-add-sub" onClick={() => setOpen(true)}>
        add subtask
      </button>
    )
  const close = () => {
    setText('')
    setOpen(false)
  }
  return (
    <input
      className="dw-field dw-mono dw-newline"
      data-testid="drawer-sub-field"
      aria-label="New subtask"
      autoFocus
      autoComplete="off"
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => {
        if (text.trim() && !dropped.current) onAdd(text)
        dropped.current = false
        close()
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && text.trim()) {
          onAdd(text)
          setText('')
        }
        if (e.key === 'Escape') {
          dropped.current = true
          close()
          back()
        }
      }}
    />
  )
}
