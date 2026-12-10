import { useLayoutEffect, useState, type RefObject } from 'react'
import type { Doc } from '../model/types'

/*
 * The connector: for the cursor's card only, a solid line to each subtask
 * pulled out of it onto the board. An SVG laid over the open lanes; it is
 * measured again whenever the lanes change size or the doc changes.
 */

type Wire = { d: string; a: [number, number]; b: [number, number] }

type Props = { host: RefObject<HTMLElement | null>; from: number | null; to: readonly number[]; doc: Doc }

/** A curve leaving and arriving level, between the facing edges of two cards (or round their right edges when stacked). */
function wire(host: DOMRect, a: DOMRect, b: DOMRect): Wire {
  const ay = a.top + a.height / 2 - host.top
  const by = b.top + b.height / 2 - host.top
  let ax: number, bx: number, k: number
  if (b.right <= a.left) [ax, bx, k] = [a.left - host.left, b.right - host.left, -1]
  else if (b.left >= a.right) [ax, bx, k] = [a.right - host.left, b.left - host.left, 1]
  else return stacked(a.right - host.left, ay, b.right - host.left, by)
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
      const box = el.getBoundingClientRect()
      const card = (id: number | string) => el.querySelector<HTMLElement>(`[data-testid="card-${id}"]`)?.getBoundingClientRect()
      const a = card(from)
      const next: Wire[] = []
      if (a) for (const id of key.split(',')) {
        const b = card(id)
        if (b) next.push(wire(box, a, b))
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
