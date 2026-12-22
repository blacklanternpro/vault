import { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react'
import { isClipText } from '../model/clip'
import { actionForKey, fits, perform } from './actions'
import { matches, typed } from './keys'
import { Board } from './Board'
import { Directory } from './Directory'
import { Drawer } from './Drawer'
import { setHover } from './hover'
import { Menu } from './Menu'
import { Picker } from './Picker'
import { Prompt } from './Prompt'
import { SideSheet, sheetKey } from './Sheet'
import { Spine } from './Spine'
import { useVault, useVaultSession, VaultContext } from './useVault'

/*
 * The frame: spine | directory | board, the prompt line across the foot, the
 * drawer (or the sheet, never both) over the right edge. Which side is open
 * is `ui.face`; the swap is CSS (home.css) on data-face. Below 900px there is
 * one pane, the directory: a stopgap until the phone has its own build.
 */

/** Actions whose direction comes from the key that was pressed (`put`: `p` after the row, `P` inside it). */
const BY_KEY = new Set(['cursor-move', 'cursor-lane', 'reorder', 'shove', 'mark', 'put'])

declare global {
  interface Window {
    /** e2e only (localStorage vault:test = 1): drive a piece a spec does not own. */
    __vault?: Pick<ReturnType<typeof useVault>, 'exec' | 'send' | 'run'> & { setHover: typeof setHover }
  }
}

const typing = (el: EventTarget | null) =>
  el instanceof HTMLElement && (el.isContentEditable || el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT')

/**
 * A focused link or button that is not a directory row's name or a board card:
 * Enter and Space are its own (follow the link, press the button), never the
 * cursor's. A line's name in inbox/ is no row: Enter and Space press it, as a
 * click does, never the cursor row.
 */
const ownControl = (el: EventTarget | null) => {
  if (!(el instanceof Element)) return false
  const control = el.closest('a[href], button, [role="button"], [role="checkbox"], [role="menuitem"]')
  return control !== null && (!control.matches('[data-part="name"], [data-card]') || control.closest('[data-inbox]') !== null)
}

/** Text selected on the page (a description, the trail): Ctrl+C copies it, as the browser does, and never yanks over it. */
const selecting = () => (window.getSelection()?.toString() ?? '') !== ''

/** Focus is on the page itself (<body>, or the frame after a click on its ground), in no control. */
const onPage = (el: EventTarget | null) => el === document.body || (el instanceof Element && el.matches('[data-testid="home"]'))

/** Focus is inside the directory: only there does Tab indent (and Shift+Tab outdent); elsewhere it moves focus. */
const inDirectory = (el: EventTarget | null) => el instanceof Element && el.closest('[data-testid="dir"]') !== null

/** Below 900px there is one pane, the directory (home.css, directory.css and drawer.css hold the same width). */
const NARROW = '(max-width: 899.98px)'
const isNarrow = () => matchMedia(NARROW).matches
function onNarrow(f: () => void) {
  const query = matchMedia(NARROW)
  query.addEventListener('change', f)
  return () => query.removeEventListener('change', f)
}

export function Home() {
  const vault = useVaultSession()
  return (
    <VaultContext.Provider value={vault}>
      <Frame />
    </VaultContext.Provider>
  )
}

function Frame() {
  const vault = useVault()
  const { ui, run, exec, send, ctx: latest } = vault

  // One pane: the directory is open whatever asks for the board, before anything is painted. Widened again, the side that was open comes back.
  const narrow = useSyncExternalStore(onNarrow, isNarrow)
  const { face } = ui
  const wide = useRef(face)
  const wasNarrow = useRef(false)
  useLayoutEffect(() => {
    if (narrow && face !== 'tree') send({ type: 'face', face: 'tree' })
    else if (!narrow && wasNarrow.current && face !== wide.current) send({ type: 'face', face: wide.current })
    else if (!narrow) wide.current = face
    wasNarrow.current = narrow
  }, [narrow, face, send])

  // One key listener for the whole home. It reads the session as it is now, not as the last frame drew it.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing) return
      const ctx = latest()
      const def = actionForKey(e, ctx)
      // A text field keeps its keys, all but the ones that work everywhere (focus `all`: Ctrl+K, Ctrl+S, Ctrl+O).
      // A tick box (the report plan's) is no text field: Esc on it backs out like anywhere else; its other keys stay its own.
      const tick = e.key === 'Escape' && e.target instanceof HTMLInputElement && e.target.type === 'checkbox'
      if (typing(e.target) && def?.focus !== 'all' && !tick) return
      if (ctx.ui.confirm) {
        // The one confirm: a bare y deletes, a bare n or Esc keeps; nothing else answers it (Ctrl+Y is redo, never yes).
        const answer = matches('y', e) ? 'y' : matches('n', e) || e.key === 'Escape' ? 'n' : null
        if (answer) {
          e.preventDefault()
          run('rm-r-folder', { id: ctx.ui.confirm.id, text: answer })
        } else if (def?.focus === 'all') e.preventDefault() // it waits, and the browser's own (save, open) does not stand in for it
        return
      }
      if (e.key === 'Escape') {
        e.preventDefault()
        send({ type: 'escape' })
        return
      }
      // A sheet open and focus gone from it to the page: its list keys still walk it (and `x` closes it), never the board under it.
      const box = ctx.ui.sheet && onPage(e.target) && !e.ctrlKey && !e.metaKey && !e.altKey ? document.querySelector<HTMLElement>('[data-testid="sheet"]') : null
      if (box && sheetKey(box, typed(e), () => send({ type: 'sheet', sheet: null }))) {
        e.preventDefault()
        return
      }
      // `inbox/` itself has focus after a click on it or on the spine's icon: Enter opens the report or note the keys went to, not `inbox/` again.
      const onInbox = (def?.id === 'open-report' || def?.id === 'open-note') && e.target instanceof Element && e.target.closest('[data-place="inbox"]') !== null
      if ((e.key === 'Enter' || e.key === ' ') && !onInbox && ownControl(e.target)) return
      if (e.key === 'Tab' && !inDirectory(e.target)) return
      if (!def) return
      // One pane: there is no other side to swap to.
      if (def.id === 'pivot' && isNarrow()) return
      // Ctrl+V is the browser's to do: the paste event it sends carries the text (below).
      if (def.id === 'paste-tree') return
      if (def.id === 'yank' && (e.ctrlKey || e.metaKey) && selecting()) return
      // A Tab that cannot indent (or outdent) here moves focus as usual, so the keys never trap it.
      if (e.key === 'Tab' && !perform(def.id, ctx).doc) return
      e.preventDefault()
      // mark reads its key as ACTIONS.md writes it: `Shift+↓` and `Ctrl+A` are not their letter or arrow alone.
      if (def.id === 'mark') run(def.id, { text: def.keys.find((k) => matches(k, e)) })
      else if (BY_KEY.has(def.id)) run(def.id, { text: typed(e) })
      else run(def.id)
      // A row that moved in the directory takes focus with it; the browser drops focus from a moved element.
      if (inDirectory(e.target)) {
        requestAnimationFrame(() => {
          const at = document.activeElement
          // Focus left on a line in inbox/ after the keys went to a row goes with them, or Enter would press that line again.
          const behind = at?.closest('[data-inbox]') != null && latest().ui.cursor != null
          if (at && at !== document.body && !behind) return
          document.querySelector<HTMLElement>('[data-testid="dir"] [data-cursor] [data-part="name"]')?.focus()
        })
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [latest, run, send])

  /*
   * Ctrl+V, wherever Ctrl+V's key works (never in a text field): your own yank
   * back from the clipboard (as Windows gives it, `\r\n` and all) is a put
   * after the cursor row, as `p`; any other
   * text is read as a tree into inbox/. The text is only ever read into names.
   */
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if (typing(e.target) || typing(document.activeElement)) return
      const ctx = latest()
      if (!fits('any', ctx.ui)) return
      const text = e.clipboardData?.getData('text/plain') ?? ''
      e.preventDefault()
      if (isClipText(ctx.ui.clip, text)) run('put', { text: 'p' })
      else run('paste-tree', { text })
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  }, [latest, run])

  // With the task card or the sheet open, a press on a row or card outside it closes it first, then does what it does: the keys follow the click.
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      const at = e.target instanceof Element ? e.target : null
      const { open, sheet } = latest().ui
      if ((open == null && sheet == null) || !at || at.closest('[data-testid="drawer"], [data-testid="sheet"]')) return
      if (!at.closest('[data-testid^="row-"], [data-card]')) return
      // Blur first, so a field in the card saves what was typed as it would on any other click (a refused one writes nothing and frees the keys).
      const field = document.activeElement
      if (field instanceof HTMLElement && field.closest('[data-testid="drawer"], [data-testid="sheet"]')) field.blur()
      send(open != null ? { type: 'open', id: null } : { type: 'sheet', sheet: null })
    }
    document.addEventListener('pointerdown', onDown, true)
    return () => document.removeEventListener('pointerdown', onDown, true)
  }, [latest, send])

  /** The file `import` asked for: read as text and run through the registry; cleared, so the same file can be picked again. */
  const onFile = async (input: HTMLInputElement) => {
    const file = input.files?.[0]
    if (!file) return
    // A file the browser cannot read is refused like any other that is not a board.
    const text = await file.text().catch(() => '')
    input.value = ''
    run('import-file', { text, name: file.name })
  }

  useEffect(() => {
    try {
      if (localStorage.getItem('vault:test') !== '1') return
    } catch {
      return
    }
    window.__vault = { exec, send, run, setHover }
    return () => {
      delete window.__vault
    }
  }, [exec, send, run])

  return (
    <div className="home" data-testid="home" tabIndex={-1} data-face={ui.face} data-drag="0">
      <Spine />
      <div className="home-main">
        <div className="home-panes">
          <Directory />
          {!narrow && <Board />}
        </div>
        <Prompt />
      </div>
      <Drawer />
      <SideSheet />
      <Menu />
      <Picker />
      <input type="file" hidden data-testid="import-file" accept=".json,application/json,text/plain" onChange={(e) => void onFile(e.currentTarget)} />
    </div>
  )
}
