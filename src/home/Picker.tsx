import { useMemo, useState, type KeyboardEvent } from 'react'
import { byId, cardOf, childrenOf, inSubtree } from '../model/doc'
import { draftsOf } from '../model/draft'
import { noteRow, plainNotes } from '../model/note'
import type { Doc } from '../model/types'
import { Float } from './Menu'
import { useVault } from './useVault'

/*
 * The move picker (`m`): the folders and tasks a row can go into, in
 * directory order, never the row itself or anything inside it, and nothing
 * for a folder (a folder never goes inside another row). Typing
 * narrows; Enter moves it into the first (or the one picked with ↑↓); Esc
 * cancels. Filing a draft (`m` on it in inbox/) it lists `+ new folder NAME/`,
 * then the folders, and Enter files it there. Filing a note, the folders and
 * tasks, the row it was about first.
 */

/** `id` null: a new folder (filing a draft). */
type Place = { id: number | null; path: string }

const fold = (s: string) => s.toLowerCase().replace(/[^a-z0-9/]+/g, '')

function placesFor(doc: Doc, id: number): Place[] {
  const node = byId(doc, id)
  // A folder stays a folder: it is never offered a folder or a task to go into.
  if (!node || node.parent === null) return []
  const out: Place[] = []
  const ok = (n: { id: number; status: string }) =>
    n.id !== id && n.status !== 'dusted' && !inSubtree(doc, id, n.id) && (n.id !== node.parent || node.loose === true)
  for (const folder of childrenOf(doc, null)) {
    const top = `${folder.title.trim() || '_'}/`
    if (ok(folder)) out.push({ id: folder.id, path: top })
    if (inSubtree(doc, id, folder.id)) continue
    for (const task of childrenOf(doc, folder.id)) if (ok(task)) out.push({ id: task.id, path: `${top}${task.title.trim() || '_'}/` })
  }
  return out
}

/** Where a draft can be filed: a new folder named after it, then every folder. */
function foldersFor(doc: Doc, name: string): Place[] {
  const folders = childrenOf(doc, null).filter((f) => f.status !== 'dusted')
  return [{ id: null, path: `+ new folder ${name}/` }, ...folders.map((f) => ({ id: f.id, path: `${f.title.trim() || '_'}/` }))]
}

/** Where a note can be filed: any folder or task, the one it is about first. */
function placesForNote(doc: Doc, about: number | undefined): Place[] {
  const all = childrenOf(doc, null)
    .filter((f) => f.status !== 'dusted')
    .flatMap((f): Place[] => {
      const top = `${f.title.trim() || '_'}/`
      return [{ id: f.id, path: top }, ...childrenOf(doc, f.id).filter((t) => t.status !== 'dusted').map((t) => ({ id: t.id, path: `${top}${t.title.trim() || '_'}/` }))]
    })
  return [...all.filter((p) => p.id === about), ...all.filter((p) => p.id !== about)]
}

export function Picker() {
  const { ui } = useVault()
  if (ui.filing != null) return <Filing key={ui.filing} id={ui.filing} />
  if (ui.picker == null) return null
  return <Pick key={ui.picker} id={ui.picker} />
}

function Pick({ id }: { id: number }) {
  const { doc, run, send } = useVault()
  const close = useMemo(() => () => send({ type: 'picker', id: null }), [send])
  const all = useMemo(() => placesFor(doc, id), [doc, id])
  const title = byId(doc, id)?.title.trim() || '_'
  return <Places title={title} echo={`mv ${title} →`} all={all} close={close} go={(to) => run('move', { id, parent: to.id })} />
}

/** Filing a line of inbox/: `id` is its note, a draft's or a plain one. */
function Filing({ id }: { id: string }) {
  const { doc, run, send } = useVault()
  const note = useMemo(() => plainNotes(doc).find((n) => n.id === id), [doc, id])
  const close = useMemo(() => () => send({ type: 'filing', id: null }), [send])
  const name = useMemo(() => draftsOf(doc).find((d) => d.id === id)?.draft.name, [doc, id])
  const all = useMemo(() => (note ? placesForNote(doc, cardOf(doc, note.node ?? -1)?.id ?? note.node) : name === undefined ? [] : foldersFor(doc, name)), [doc, name, note])
  if (note) {
    const title = noteRow(note.text).title
    return <Places title={title} echo={`mv inbox/${title} →`} all={all} close={close} go={(to) => run('file-line', { text: id, parent: to.id })} />
  }
  if (name === undefined) return null
  return <Places title={name} echo={`mv inbox/${name}/ →`} all={all} close={close} go={(to) => run('file-draft', { text: id, parent: to.id })} />
}

function Places({ title, echo, all, close, go: to }: { title: string; echo: string; all: Place[]; close: () => void; go: (to: Place) => void }) {
  const [q, setQ] = useState('')
  const [at, setAt] = useState(0)
  const shown = useMemo(() => {
    const words = q.split(/\s+/).map(fold).filter(Boolean)
    return words.length ? all.filter((p) => words.every((w) => fold(p.path).includes(w))) : all
  }, [all, q])
  const pick = Math.min(at, Math.max(0, shown.length - 1))
  const go = (place: Place | undefined) => {
    if (place) to(place)
  }
  const key = (p: Place) => `pk-${p.id ?? 'new'}`

  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return
    if (e.key === 'Enter') {
      e.preventDefault()
      go(shown[pick])
    } else if (e.key === 'Escape') {
      e.preventDefault()
      close()
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (shown.length) setAt((pick + (e.key === 'ArrowDown' ? 1 : shown.length - 1)) % shown.length)
    }
  }

  return (
    <Float className="mn pk" testId="picker" label="Move to" onClose={close}>
      <label className="pk-line">
        <span className="pk-echo">{echo}</span>
        <input
          autoFocus
          aria-label={`Move ${title} to`}
          aria-controls="pk-list"
          aria-activedescendant={shown[pick] ? key(shown[pick]) : undefined}
          spellCheck={false}
          autoComplete="off"
          value={q}
          onChange={(e) => {
            setQ(e.currentTarget.value)
            setAt(0)
          }}
          onKeyDown={onKey}
        />
      </label>
      <ul className="pk-list" id="pk-list" role="listbox" aria-label="Move to">
        {shown.map((p, i) => (
          <li
            key={key(p)}
            id={key(p)}
            role="option"
            aria-selected={i === pick}
            className="mn-row"
            onMouseEnter={() => setAt(i)}
            onClick={() => go(p)}
          >
            {p.path}
          </li>
        ))}
        {!shown.length && <li className="pk-none">_</li>}
      </ul>
    </Float>
  )
}
