import type { DragEvent } from 'react'
import { setHover } from './hover'

/*
 * One drag payload for rows and cards, whichever side they come from, and one
 * for a line in inbox/: a draft's head row (it files onto a folder or `+ new
 * folder`) or a note (onto a folder or a task).
 * While a drag is on, the root carries data-drag="1": the tucked side's ground
 * steps aside so the drop targets under it can be reached.
 */

export const NODE_MIME = 'application/x-vault-node'
export const DRAFT_MIME = 'application/x-vault-draft'
export const NOTE_MIME = 'application/x-vault-note'

/** What is being dragged: dragover cannot read the payload, so it reads this. */
let dragging: number | null = null
let draggingLine: string | null = null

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

/** A line in inbox/ (its note id) picked up. */
export function startLineDrag(e: DragEvent, id: string, mime: typeof DRAFT_MIME | typeof NOTE_MIME): void {
  e.dataTransfer.setData(mime, id)
  e.dataTransfer.effectAllowed = 'move'
  draggingLine = id
  setHover(null)
  root()?.setAttribute('data-drag', '1')
}

const lineOf = (e: DragEvent, mime: string): string | null => (Array.from(e.dataTransfer.types).includes(mime) ? e.dataTransfer.getData(mime) || draggingLine : null)
/** The draft a drag carries, or null when it carries something else (a row, a note, a file, text). */
export const draggedDraft = (e: DragEvent): string | null => lineOf(e, DRAFT_MIME)
/** The note a drag carries, or null. */
export const draggedNote = (e: DragEvent): string | null => lineOf(e, NOTE_MIME)

export function endDrag(): void {
  dragging = null
  draggingLine = null
  root()?.setAttribute('data-drag', '0')
}
