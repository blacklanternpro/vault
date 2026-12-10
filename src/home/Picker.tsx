import { useMemo, useState, type KeyboardEvent } from 'react'
import { byId, childrenOf, inSubtree } from '../model/doc'
import type { Doc } from '../model/types'
import { Float } from './Menu'
import { useVault } from './useVault'

/*
 * The move picker (`m`): the folders and tasks a row can go into, in
 * directory order, never the row itself or anything inside it, and nothing
 * for a folder (a folder never goes inside another row). Typing
 * narrows; Enter moves it into the first (or the one picked with ↑↓); Esc
 * cancels.
 */

type Place = { id: number; path: string }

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

export function Picker() {
  const { ui } = useVault()
  if (ui.picker == null) return null
  return <Pick key={ui.picker} id={ui.picker} />
}

function Pick({ id }: { id: number }) {
  const { doc, run, send } = useVault()
  const [q, setQ] = useState('')
  const [at, setAt] = useState(0)
  const close = useMemo(() => () => send({ type: 'picker', id: null }), [send])

  const all = useMemo(() => placesFor(doc, id), [doc, id])
  const shown = useMemo(() => {
    const words = q.split(/\s+/).map(fold).filter(Boolean)
    return words.length ? all.filter((p) => words.every((w) => fold(p.path).includes(w))) : all
  }, [all, q])
  const pick = Math.min(at, Math.max(0, shown.length - 1))
  const title = byId(doc, id)?.title.trim() || '_'
  const go = (to: Place | undefined) => {
    if (to) run('move', { id, parent: to.id })
  }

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
        <span className="pk-echo">mv {title} →</span>
        <input
          autoFocus
          aria-label={`Move ${title} to`}
          aria-controls="pk-list"
          aria-activedescendant={shown[pick] ? `pk-${shown[pick].id}` : undefined}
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
            key={p.id}
            id={`pk-${p.id}`}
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
