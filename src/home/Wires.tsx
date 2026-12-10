import { useLayoutEffect, useState, type RefObject } from 'react'
import type { Doc } from '../model/types'

/*
 * The connector: for the cursor's card only, a solid line to each subtask
 * pulled out of it onto the board. An SVG laid over the open lanes; it is
 * measured again whenever the lanes change size or the doc changes, from
 * layout offsets, so a card mid-lift (hover) does not move the line.
 */

type Wire = { d: string; a: [number, number]; b: [number, number] }

type Props = { host: RefObject<HTMLElement | null>; from: number | null; to: readonly number[]; doc: Doc }

/** A card's box in the host's own coordinates, from offsets: a card lifted by hover (a transform) measures where it rests. */
type Box = { left: number; top: number; right: number; bottom: number; height: number }

function boxIn(host: HTMLElement, el: HTMLElement): Box {
  let left = 0
  let top = 0
  for (let at: HTMLElement | null = el; at && at !== host; at = at.offsetParent as HTMLElement | null) {
    left += at.offsetLeft
    top += at.offsetTop
  }
  return { left, top, right: left + el.offsetWidth, bottom: top + el.offsetHeight, height: el.offsetHeight }
}

/** Two cards whose middles are this close are level: the line leaves high and lands low, an S. */
const LEVEL = 12

/** A curve leaving and arriving level, between the facing edges of two cards (or round their right edges when stacked). */
function wire(a: Box, b: Box): Wire {
  let ay = a.top + a.height / 2
  let by = b.top + b.height / 2
  if (Math.abs(ay - by) < LEVEL) {
    // The mock's .wire: out of one card near its name, into the other near its foot.
    ay = a.top + a.height * 0.32
    by = b.top + b.height * 0.68
  }
  let ax: number, bx: number, k: number
  if (b.right <= a.left) [ax, bx, k] = [a.left, b.right, -1]
  else if (b.left >= a.right) [ax, bx, k] = [a.right, b.left, 1]
  else return stacked(a.right, a.top + a.height / 2, b.right, b.top + b.height / 2)
  const bend = k * Math.max(20, Math.abs(bx - ax) / 2)
  return { d: `M${ax} ${ay} C ${ax + bend} ${ay} ${bx - bend} ${by} ${bx} ${by}`, a: [ax, ay], b: [bx, by] }
}

function stacked(ax: number, ay: number, bx: number, by: number): Wire {
  const out = Math.max(ax, bx) + 24
  return { d: `M${ax} ${ay} C ${out} ${ay} ${out} ${by} ${bx} ${by}`, a: [ax, ay], b: [bx, by] }
}

export function Wires({ host, from, to, doc }: Props) {
  const [wires, setWires] = useState<Wire[]>([])
  const key = to.join(',')

  useLayoutEffect(() => {
    const el = host.current
    if (!el || from == null || !key) {
      setWires((w) => (w.length ? [] : w))
      return
    }
    const draw = () => {
      const card = (id: number | string) => {
        const c = el.querySelector<HTMLElement>(`[data-testid="card-${id}"]`)
        return c ? boxIn(el, c) : undefined
      }
      const a = card(from)
      const next: Wire[] = []
      if (a) for (const id of key.split(',')) {
        const b = card(id)
        if (b) next.push(wire(a, b))
      }
      setWires(next)
    }
    draw()
    const ro = new ResizeObserver(draw)
    ro.observe(el)
    return () => ro.disconnect()
  }, [host, from, key, doc])

  return (
    <svg className="bk-wires" data-testid="wires" aria-hidden="true">
      {wires.map((w) => (
        <g key={w.d}>
          <path d={w.d} />
          <circle className="bk-end" cx={w.a[0]} cy={w.a[1]} r="3.5" />
          <circle className="bk-start" cx={w.b[0]} cy={w.b[1]} r="3.5" />
        </g>
      ))}
    </svg>
  )
}
