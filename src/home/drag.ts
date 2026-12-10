import type { DragEvent } from 'react'
import { setHover } from './hover'

/*
 * One drag payload for rows and cards, whichever side they come from. While a
 * drag is on, the root carries data-drag="1": the tucked side's ground steps
 * aside so the drop targets under it can be reached.
 */

export const NODE_MIME = 'application/x-vault-node'

/** What is being dragged: dragover cannot read the payload, so it reads this. */
let dragging: number | null = null

const root = () => document.querySelector<HTMLElement>('[data-testid="home"]')

export function startDrag(e: DragEvent, id: number): void {
  e.dataTransfer.setData(NODE_MIME, String(id))
  e.dataTransfer.effectAllowed = 'move'
  dragging = id
  setHover(null)
  root()?.setAttribute('data-drag', '1')
}

/** The node a drag carries, or null when it carries something else (a file, text). */
export function draggedId(e: DragEvent): number | null {
  if (!Array.from(e.dataTransfer.types).includes(NODE_MIME)) return null
  const raw = e.dataTransfer.getData(NODE_MIME)
  const id = raw ? Number(raw) : dragging
  return id != null && Number.isInteger(id) ? id : null
}

export function endDrag(): void {
  dragging = null
  root()?.setAttribute('data-drag', '0')
}
