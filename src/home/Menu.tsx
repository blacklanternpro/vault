import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode, type RefObject } from 'react'
import { ACTIONS, menuFor } from './actions'
import type { Ui } from './state'
import { useVault } from './useVault'

/*
 * The right-click menu: every action that applies to a row, with its key on
 * the right, so the mouse teaches the keyboard. With `all` it is the keys
 * sheet (`?`): every action in table order. Esc is the home's (it sends
 * `escape`); a click anywhere else closes it.
 */

const GAP = 8

/**
 * Where a floating list sits: at the pointer, or (x = y = -1) under the
 * cursor row on the open side; always inside the window. Invisible (but focusable) until placed.
 */
function usePlace(ref: RefObject<HTMLElement | null>, at: { x: number; y: number }, face: Ui['face']): CSSProperties {
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)
  const { x, y } = at
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    let left = x
    let top = y
    let above = y
    if (x < 0 || y < 0) {
      const side = face === 'tree' ? '.dir' : '.brd'
      const row = document.querySelector(`${side} [data-cursor]`) ?? document.querySelector('[data-cursor]')
      const r = row?.getBoundingClientRect()
      left = r ? r.left : (innerWidth - el.offsetWidth) / 2
      top = r ? r.bottom + 4 : (innerHeight - el.offsetHeight) / 3
      above = r ? r.top - 4 : top
    }
    // Never over the prompt line: the floor is the top of the bar.
    const floor = document.querySelector('.prompt')?.getBoundingClientRect().top ?? innerHeight
    // No room below: open upward from the same point; failing that, as low as fits.
    if (top + el.offsetHeight > floor - GAP) top = Math.max(GAP, Math.min(above, floor - GAP) - el.offsetHeight)
    left = Math.max(GAP, Math.min(left, innerWidth - el.offsetWidth - GAP))
    setPos({ left, top })
  }, [ref, x, y, face])
  return pos ? { left: pos.left, top: pos.top } : { left: 0, top: 0, opacity: 0 }
}

/** Closes on a press anywhere outside the element. */
function useOutside(ref: RefObject<HTMLElement | null>, close: () => void) {
  useEffect(() => {
    const down = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) close()
    }
    document.addEventListener('pointerdown', down, true)
    return () => document.removeEventListener('pointerdown', down, true)
  }, [ref, close])
}

/**
 * Focus goes back where it was when a floating list closes, unless something
 * else took it meanwhile (a rename field the menu opened, say).
 */
function useReturnFocus() {
  // Read while rendering, before the list's own focus (an autoFocus, a layout effect) moves it.
  const [opener] = useState(() => (document.activeElement instanceof HTMLElement ? document.activeElement : null))
  useEffect(() => {
    return () => {
      const now = document.activeElement
      if (now && now !== document.body) return
      if (opener?.isConnected) opener.focus()
    }
  }, [opener])
}

/** A floating box placed like the menu (at the cursor row on the open side) that closes on a press outside it: the picker's frame. */
export function Float(p: { className: string; testId: string; label: string; onClose: () => void; children: ReactNode }) {
  const { ui } = useVault()
  const box = useRef<HTMLDivElement>(null)
  const style = usePlace(box, { x: -1, y: -1 }, ui.face)
  useOutside(box, p.onClose)
  useReturnFocus()
  return (
    <div ref={box} className={p.className} data-testid={p.testId} role="dialog" aria-label={p.label} style={style}>
      {p.children}
    </div>
  )
}

export function Menu() {
  const { ui } = useVault()
  if (!ui.menu) return null
  // A new key per opening, so placement and focus start fresh.
  const key = `${ui.menu.id}:${ui.menu.x}:${ui.menu.y}`
  return ui.menu.all ? <Sheet key={key} /> : <RowMenu key={key} menu={ui.menu} />
}

function RowMenu({ menu }: { menu: NonNullable<Ui['menu']> }) {
  const { ui, run, send, ctx } = useVault()
  const box = useRef<HTMLDivElement>(null)
  // The rows as they were when it opened.
  const defs = useMemo(() => menuFor(ctx(), menu.id), [ctx, menu.id])
  const style = usePlace(box, menu, ui.face)
  const close = useMemo(() => () => send({ type: 'menu', menu: null }), [send])
  useOutside(box, close)
  useReturnFocus()

  useLayoutEffect(() => {
    if (style.opacity !== 0) box.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus()
  }, [style.opacity])

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const items = [...(box.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])]
    if (!items.length) return
    const at = items.indexOf(document.activeElement as HTMLElement)
    const to =
      e.key === 'ArrowDown' || e.key === 'j'
        ? (at + 1) % items.length
        : e.key === 'ArrowUp' || e.key === 'k'
          ? (at - 1 + items.length) % items.length
          : e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? items.length - 1
              : -1
    if (to < 0) return
    e.preventDefault()
    items[to].focus()
  }

  return (
    <div ref={box} className="mn" data-testid="menu" role="menu" aria-label="Actions" style={style} onKeyDown={onKey}>
      {defs.map((def) => (
        <button
          key={def.id}
          type="button"
          role="menuitem"
          className="mn-row"
          data-action={def.id}
          tabIndex={-1}
          onClick={() => {
            close()
            run(def.id, { id: menu.id })
          }}
        >
          <span>{def.label}</span>
          <kbd>{def.keys[0]}</kbd>
        </button>
      ))}
    </div>
  )
}

/** `?`: every action and every key, in table order. It scrolls, so it is in the Tab order (axe: scrollable-region-focusable). */
function Sheet() {
  const { send } = useVault()
  const box = useRef<HTMLDivElement>(null)
  const close = useMemo(() => () => send({ type: 'menu', menu: null }), [send])
  useOutside(box, close)
  useReturnFocus()
  useEffect(() => box.current?.focus(), [])
  return (
    <div ref={box} className="mn mn-sheet" data-testid="menu" role="dialog" aria-label="Keys and man pages" tabIndex={0}>
      <div className="mn-title" aria-hidden="true">
        man vault
      </div>
      <dl className="mn-list">
        {ACTIONS.map((def) => (
          <div key={def.id} className="mn-row" data-action={def.id}>
            <dt>{def.label}</dt>
            <dd>
              {def.keys.map((k) => (
                <kbd key={k}>{k}</kbd>
              ))}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  )
}
