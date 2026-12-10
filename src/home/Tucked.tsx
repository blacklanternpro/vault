import { useState, type DragEvent, type ReactNode } from 'react'
import { ACTIVE_CAP } from '../model/board'
import { Card, type CardActs, type CardView } from './Card'
import { draggedId, endDrag } from './drag'

/*
 * The board tucked beside the open directory (292px): active in full as slim
 * cards with its free slots, r&d and pending as piles (the hovered or cursor
 * card on top, an edge for each card under it, at most four), and the done
 * slot. Every one is a drop zone for rows dragged out of the directory.
 */

export type Pile = { top: CardView | null; under: number; count: number }

/** A drop target for rows and cards from either side; data-over while something it would take is over it. */
export function DropZone(p: { className: string; testId: string; take: (id: number, e: DragEvent<HTMLDivElement>) => void; children: ReactNode }) {
  const [over, setOver] = useState(false)
  return (
    <div
      className={`${p.className} bk-zone`}
      data-testid={p.testId}
      data-over={over ? '1' : undefined}
      onDragOver={(e) => {
        if (draggedId(e) == null) return
        e.preventDefault()
        e.dataTransfer.dropEffect = 'move'
        if (!over) setOver(true)
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false)
      }}
      onDrop={(e) => {
        setOver(false)
        const id = draggedId(e)
        if (id == null) return
        e.preventDefault()
        endDrag()
        p.take(id, e)
      }}
    >
      {p.children}
    </div>
  )
}

type Props = {
  active: CardView[]
  piles: { rnd: Pile; pending: Pile }
  cursor: number | null
  dim: (c: CardView) => boolean
  done: number
  today: string
  shown: boolean
  acts: CardActs & { drop: (lane: 'pending' | 'rnd' | 'active' | 'done', id: number) => void }
}

export function Tucked(p: Props) {
  const slim = (c: CardView) => <Card key={c.id} {...c} slim cursor={c.id === p.cursor} dim={p.dim(c)} today={p.today} acts={p.acts} />
  const pile = (lane: 'rnd' | 'pending', label: string) => {
    const { top, under, count } = p.piles[lane]
    return (
      <DropZone className="bk-dz" testId={`pile-${lane}`} take={(id) => p.acts.drop(lane, id)}>
        <div className="bk-th">
          <span className={`bk-lname bk-c-${lane}`}>{label}</span>
          <span className="bk-count">{count}</span>
        </div>
        {top ? slim(top) : <div className="bk-slot">_</div>}
        {Array.from({ length: Math.min(under, 4) }, (_, i) => (
          <div className="bk-edge" key={i} style={{ marginInline: 7 * (i + 1) }} />
        ))}
      </DropZone>
    )
  }
  return (
    <div className={`bk-tuck${p.shown ? ' bk-shown' : ''}`} inert={!p.shown}>
      <DropZone className="bk-dz" testId="pile-active" take={(id) => p.acts.drop('active', id)}>
        <div className="bk-th">
          <span className="bk-lname bk-c-active">active</span>
          <span className="bk-count" data-over={p.active.length > ACTIVE_CAP ? '1' : undefined}>
            {p.active.length} of {ACTIVE_CAP}
          </span>
        </div>
        <div className="bk-slims">
          {p.active.map(slim)}
          {Array.from({ length: Math.max(0, ACTIVE_CAP - p.active.length) }, (_, i) => (
            <div className="bk-slot" key={i}>
              free
            </div>
          ))}
        </div>
      </DropZone>
      {pile('rnd', 'r&d')}
      {pile('pending', 'pending')}
      <DropZone className="bk-dz" testId="done-slot" take={(id) => p.acts.drop('done', id)}>
        <div className="bk-dslot">
          <b>done</b> <span>today {p.done}</span>
        </div>
      </DropZone>
    </div>
  )
}
