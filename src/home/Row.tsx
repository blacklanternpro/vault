import { memo, useRef, type DragEvent, type MouseEvent, type ReactNode } from 'react'
import { byId, childrenOf } from '../model/doc'
import { ClockMark, useClockOn } from './Clock'
import type { Tone } from './columns'
import { ByClaude } from './ByClaude'
import { draggedDraft, draggedId, draggedNote, endDrag, startDrag } from './drag'
import { setHover, useHot } from './hover'
import { useMarked } from './marks'
import type { Vault } from './useVault'

/*
 * One line of the directory: the name (a button), its quiet meta, the `+` and
 * `x` handles while hovered, and the text field when the line is being typed
 * in. Props are primitives so a change elsewhere in the tree repaints only the
 * lines it touched; `acts` is the session's stable verbs. The running clock's
 * dot and time sit after the name (Clock.tsx: a tick repaints only the mark).
 */

/** The session's verbs; stable for the session, so they never repaint a line. */
export type Acts = Pick<Vault, 'run' | 'send' | 'ctx'>

/** `text` with every case-blind hit of `q` wrapped in <mark>. */
function marked(text: string, q: string): ReactNode {
  if (!q) return text
  const low = text.toLowerCase()
  const needle = q.toLowerCase()
  const out: ReactNode[] = []
  let at = 0
  for (let i = low.indexOf(needle); i >= 0; i = low.indexOf(needle, at)) {
    if (i > at) out.push(text.slice(at, i))
    out.push(<mark key={i}>{text.slice(i, i + needle.length)}</mark>)
    at = i + needle.length
  }
  if (at < text.length) out.push(text.slice(at))
  return out
}

/**
 * The one text field of the directory: Enter keeps, Esc backs out. Clicking
 * away keeps what was typed exactly as Enter would and closes the field (an
 * empty field just closes; a refused value closes with the refusal on the
 * status line), so a field left behind never holds the keys.
 */
export function Field({ acts, initial = '', label, placeholder, onEnter }: { acts: Acts; initial?: string; label: string; placeholder?: string; onEnter: (text: string) => void }) {
  const { send } = acts
  /** What Enter last sent, so a blur after a refused Enter does not send it twice. */
  const sent = useRef<string | null>(null)
  const gone = useRef(false)
  return (
    <input
      className="dr-field live"
      data-testid="field"
      aria-label={label}
      placeholder={placeholder}
      defaultValue={initial}
      spellCheck={false}
      autoComplete="off"
      autoFocus
      onFocus={(e) => e.currentTarget.select()}
      onBlur={(e) => {
        if (gone.current) return
        // The window lost focus (another app, another tab): the field stays as it was.
        if (!document.hasFocus()) return
        gone.current = true
        const text = e.currentTarget.value
        if (text.trim() && text !== sent.current) onEnter(text)
        send({ type: 'edit', edit: null })
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault()
          sent.current = e.currentTarget.value
          onEnter(e.currentTarget.value)
        } else if (e.key === 'Escape') {
          e.preventDefault()
          gone.current = true
          send({ type: 'edit', edit: null })
        }
      }}
    />
  )
}

export type RowKind = 'folder' | 'task' | 'sub'

type RowProps = {
  acts: Acts
  id: number
  kind: RowKind
  title: string
  /** The prompt line's filter, marked in the name. */
  q: string
  cursor: boolean
  /** `[ ]` / `[x]` on a subtask line, else empty. */
  box: string
  /** Status word on a task (`pending`, `r&d`, `active`, `done`), else empty. */
  status: string
  tone: Tone
  /** `2/5 !fri`. */
  meta: string
  /** `^`, in red. */
  urgent: boolean
  /** `waits till 12 dec`. */
  wait: string
  /** `2d late`, in red. */
  late: string
  claude: boolean
  done: boolean
  /** What is being typed on this line: `rename`, a field name (`due`, `next`…), or nothing. */
  edit: string
}

const FIELD_RUN: Record<string, string> = { due: 'set-due', start: 'set-start', next: 'set-next', leftOff: 'left-off', link: 'link', note: 'note' }
/** An accessible name is a sentence (VOICE 4.1): the drawn word with a capital. */
const sentence = (word: string) => word.charAt(0).toUpperCase() + word.slice(1)
const FIELD_WORD: Record<string, string> = { due: 'due', start: 'start', next: 'next', leftOff: 'left off', link: 'link', note: 'note' }

/** Where a drop on this line lands: inside it, or above or below it among its siblings. */
function dropZone(e: DragEvent<HTMLElement>, kind: RowKind, dragged: number, acts: Acts): 'in' | 'above' | 'below' {
  const box = e.currentTarget.getBoundingClientRect()
  const y = (e.clientY - box.top) / Math.max(box.height, 1)
  if (kind === 'folder') {
    // A task dropped on a folder goes in; only a folder lines up beside folders.
    if (byId(acts.ctx().doc, dragged)?.parent !== null) return 'in'
    return y < 0.5 ? 'above' : 'below'
  }
  if (kind === 'sub') return y < 0.5 ? 'above' : 'below'
  return y < 1 / 3 ? 'above' : y > 2 / 3 ? 'below' : 'in'
}

function dropOn(acts: Acts, target: number, dragged: number, zone: 'in' | 'above' | 'below') {
  if (zone === 'in') return acts.run('move', { id: dragged, parent: target })
  const { doc } = acts.ctx()
  const node = byId(doc, target)
  if (!node) return
  // Among its own siblings a row is reordered; from under another parent it moves there, above the row, in one step.
  const siblings = byId(doc, dragged)?.parent === node.parent
  const place = (before: number | null) => acts.run(siblings ? 'reorder' : 'move', siblings ? { id: dragged, before } : { id: dragged, parent: node.parent, before })
  if (zone === 'above') return place(target)
  const sibs = childrenOf(doc, node.parent)
  const next = sibs[sibs.findIndex((s) => s.id === target) + 1]
  if (next?.id === dragged) return // already just below it
  place(next ? next.id : null)
}

export const Row = memo(function Row(p: RowProps) {
  const { acts } = p
  const { run, send } = acts
  const hot = useHot(p.id)
  const isMarked = useMarked(p.id)
  const clockOn = useClockOn(p.id) && p.kind !== 'folder'
  const field = p.edit && p.edit !== 'rename' ? p.edit : ''
  const shown = p.kind === 'folder' ? `${p.title}/` : p.title || '_'

  // Ctrl/Cmd+click marks the line, Shift+click marks the range from the cursor: neither moves the cursor or focuses a folder.
  const pick = (e: MouseEvent) => {
    if (e.ctrlKey || e.metaKey) return run('mark', { id: p.id })
    if (e.shiftKey) return run('mark', { id: p.id, text: 'range' })
    run('cursor-move', { id: p.id })
    if (p.kind === 'folder') run('focus-project', { id: p.id })
  }

  return (
    <span
      className="dr-row"
      data-testid={`row-${p.id}`}
      data-kind={p.kind}
      data-cursor={p.cursor ? '' : undefined}
      data-marked={isMarked ? '' : undefined}
      data-clock={clockOn ? '' : undefined}
      data-hot={hot ? '' : undefined}
      data-done={p.done ? '' : undefined}
      data-claude={p.claude ? '' : undefined}
      title={p.title}
      draggable={!p.edit}
      onMouseEnter={() => setHover(p.id)}
      onMouseLeave={() => setHover(null)}
      onContextMenu={(e) => {
        e.preventDefault()
        run('cursor-move', { id: p.id })
        send({ type: 'menu', menu: { id: p.id, x: e.clientX, y: e.clientY } })
      }}
      onDragStart={(e) => {
        startDrag(e, p.id)
        e.currentTarget.setAttribute('data-dragging', '')
      }}
      onDragEnd={(e) => {
        e.currentTarget.removeAttribute('data-dragging')
        endDrag()
      }}
      onDragOver={(e) => {
        // From inbox/: a draft files only onto a folder, a note onto a folder or a task.
        const note = draggedNote(e) != null
        if (note || draggedDraft(e) != null) {
          if (p.kind !== 'folder' && !(note && p.kind === 'task')) return
          e.preventDefault()
          e.dataTransfer.dropEffect = 'move'
          e.currentTarget.setAttribute('data-over', 'in')
          return
        }
        const dragged = draggedId(e)
        if (dragged == null || dragged === p.id) return
        // A folder dropped on a task or subtask would nest the whole folder: no drop there.
        if (p.kind !== 'folder' && byId(acts.ctx().doc, dragged)?.parent === null) return
        e.preventDefault()
        e.dataTransfer.dropEffect = 'move'
        e.currentTarget.setAttribute('data-over', dropZone(e, p.kind, dragged, acts))
      }}
      onDragLeave={(e) => e.currentTarget.removeAttribute('data-over')}
      onDrop={(e) => {
        const draft = draggedDraft(e)
        if (draft != null) {
          e.currentTarget.removeAttribute('data-over')
          endDrag()
          if (p.kind !== 'folder') return
          e.preventDefault()
          return run('file-draft', { text: draft, parent: p.id })
        }
        const note = draggedNote(e)
        if (note != null) {
          e.currentTarget.removeAttribute('data-over')
          endDrag()
          if (p.kind !== 'folder' && p.kind !== 'task') return
          e.preventDefault()
          return run('file-line', { text: note, parent: p.id })
        }
        const dragged = draggedId(e)
        const zone = e.currentTarget.getAttribute('data-over') as 'in' | 'above' | 'below' | null
        e.currentTarget.removeAttribute('data-over')
        endDrag()
        if (dragged == null || dragged === p.id || !zone) return
        if (p.kind !== 'folder' && byId(acts.ctx().doc, dragged)?.parent === null) return
        e.preventDefault()
        dropOn(acts, p.id, dragged, zone)
      }}
    >
      {p.box && (
        <button type="button" className="dr-box live" role="checkbox" aria-checked={p.done} aria-label={p.title.trim() || '_'} onClick={() => run('tick', { id: p.id })}>
          {p.box}
        </button>
      )}
      {p.edit === 'rename' ? (
        <Field acts={acts} initial={p.title} label="Rename" onEnter={(text) => run('rename', { id: p.id, text })} />
      ) : (
        <button
          type="button"
          className={p.cursor ? 'dr-name live dr-cur' : 'dr-name live'}
          data-part="name"
          // A Shift+click selects no text.
          onMouseDown={(e) => e.shiftKey && e.preventDefault()}
          onClick={pick}
          onDoubleClick={() => run('rename', { id: p.id })}
        >
          {marked(shown, p.q)}
          {p.cursor && <span className="dr-cc">_</span>}
        </button>
      )}
      {clockOn && <ClockMark />}
      {(p.status || p.meta || p.urgent || p.wait || p.late || p.claude) && (
        <span className="dr-after">
          {p.status && <em className={`dr-meta dr-${p.tone}`}>{p.status}</em>}
          {p.meta && <em className="dr-meta">{p.meta}</em>}
          {p.urgent && <em className="dr-meta dr-late">^</em>}
          {p.wait && <em className="dr-meta">{p.wait}</em>}
          {p.late && <em className="dr-meta dr-late">{p.late}</em>}
          {p.claude && <ByClaude className="dr-meta dr-by" />}
        </span>
      )}
      {field && <Field acts={acts} label={sentence(FIELD_WORD[field] ?? field)} placeholder={FIELD_WORD[field] ?? field} onEnter={(text) => run(FIELD_RUN[field], { id: p.id, text })} />}
      {hot && !p.edit && (
        <span className="dr-handles">
          <button type="button" className="dr-handle live" aria-label="New row" onClick={() => run(p.kind === 'folder' ? 'new-task' : 'new-subtask', { id: p.id })}>
            +
          </button>
          <button type="button" className="dr-handle live" aria-label={`Delete ${p.title.trim() || '_'}`} onClick={() => run('delete', { id: p.id })}>
            x
          </button>
        </span>
      )}
    </span>
  )
})
