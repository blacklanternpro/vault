/*
 * Key matching against keys as docs/ACTIONS.md writes them: `d`, `N`,
 * `Shift+H`, `Alt+↑`, `Ctrl+Z`, `F2`, `Delete`, `Enter`, `Space`, `+`, `!`.
 *
 *   - A printable key is its own character: `N` is Shift+n, `+` and `!` need
 *     no Shift+ written. It never fires with Ctrl, Alt or Cmd held.
 *   - A named key (`Enter`, `Tab`, `F2`, an arrow) fires only with exactly the
 *     modifiers written, so `Tab` is not `Shift+Tab`.
 *   - `Ctrl+` means Ctrl or Cmd.
 */

export type KeyLike = Pick<KeyboardEvent, 'key' | 'shiftKey' | 'ctrlKey' | 'altKey' | 'metaKey'>

/** How ACTIONS.md writes a key that KeyboardEvent.key spells differently. */
const NAMES: Record<string, string> = {
  '↑': 'ArrowUp',
  '↓': 'ArrowDown',
  '←': 'ArrowLeft',
  '→': 'ArrowRight',
  Space: ' ',
  Esc: 'Escape',
}

/** The KeyboardEvent.key for a key as ACTIONS.md writes it (`↑` → `ArrowUp`). */
export function keyName(written: string): string {
  return NAMES[written] ?? written
}

/** Does this key event match a key as ACTIONS.md writes it? */
export function matches(key: string, e: KeyLike): boolean {
  const parts = key.length > 1 && key.includes('+') ? key.split('+') : [key]
  const base = parts[parts.length - 1] || '+'
  const mods = new Set(parts.slice(0, -1))
  const want = keyName(base)
  const ctrl = e.ctrlKey || e.metaKey
  if (mods.has('Ctrl') !== ctrl) return false
  if (mods.has('Alt') !== e.altKey) return false

  const printable = want.length === 1 && want !== ' '
  if (printable && mods.size === 0) return e.key === want
  if (mods.has('Shift') !== e.shiftKey) return false
  return printable ? e.key.toLowerCase() === want.toLowerCase() : e.key === want
}
