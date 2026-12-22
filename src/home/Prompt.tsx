import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import type { Reading } from '../model/prompt'
import { completePath, pathOf } from '../model/shell'
import { matches } from './keys'
import { useVault, type Vault } from './useVault'
import type { Say } from './state'
import './prompt.css'

/*
 * The one prompt line: find, palette and prompt in a single input. Typing
 * filters both sides (the directory and the board read `ui.line` themselves);
 * a command runs on Enter. The right end says what Enter will do before you
 * press it, and once the line is empty again, what happened, with its undo.
 * Left of that, marks no message replaces: a held save, the bridge's offer
 * (`restore mine`, `redo`), which stays until answered or the board changes,
 * and how many rows are marked, while any are.
 *
 * Trouble online that waits for Jake stands where the last message does. A
 * receipt shows over it for its moment, then it is back, with its button. One
 * thing stands at a time, the worst: a held save, then this, then the offer.
 */

/** The lines run this session, oldest first (never saved). */
const recall: string[] = []
const RECALL = 50

/** How long a receipt covers what stands (VOICE §1). */
const MOMENT_MS = 8000

type Tone = 'quiet' | 'go' | 'wr'

/**
 * Whether a bare `undo` or `redo` will do anything: the history knows, the
 * dry run doesn't. It never names the change, which the stack may no longer
 * hold (a Ctrl+Z, another tab): a hint that says less is always true.
 */
function historyHint(line: string, can: { undo: boolean; redo: boolean }): { text: string; tone: Tone } | null {
  const word = line.trim().replace(/^[>:]\s*/, '').toLowerCase()
  if (word === 'undo') return can.undo ? { text: '⏎ undo', tone: 'go' } : { text: 'nothing to undo.', tone: 'wr' }
  if (word === 'redo') return can.redo ? { text: '⏎ redo', tone: 'go' } : { text: 'nothing to redo.', tone: 'wr' }
  return null
}

function hintOf(r: Reading): { text: string; tone: Tone } | null {
  if (r.kind === 'empty') return null
  if (r.kind === 'command') return { text: r.hint, tone: r.ok ? 'go' : 'wr' }
  if (r.kind === 'create') return { text: r.hint, tone: 'go' }
  return { text: r.hint, tone: 'quiet' }
}

export function Prompt() {
  const { doc, ui, exec, send, run, ctx, canUndo, canRedo, reading, read, held, stands: trouble } = useVault()
  const field = useRef<HTMLInputElement>(null)
  const back = useRef<number | null>(null)
  const [choices, setChoices] = useState<string[] | null>(null)

  /** The message whose moment is over: what stands shows in its place. */
  const [past, setPast] = useState<Say | null>(null)
  // Not beside the sheet that says it, with more to press.
  const stands = ui.sheet?.kind === 'online' ? null : trouble
  const news = stands?.text
  // News goes first, over whatever was said before it.
  useLayoutEffect(() => {
    if (news) setPast(ctx().ui.say)
  }, [news, ctx])
  const { say } = ui
  useEffect(() => {
    if (!news || !say || say.keep) return
    const over = () => {
      // Not from under the pointer or the keys on their way to its button.
      if (document.querySelector('.pr [data-testid="undo"]:is(:hover, :focus)')) t = window.setTimeout(over, 1000)
      else setPast(say)
    }
    let t = window.setTimeout(over, MOMENT_MS)
    return () => window.clearTimeout(t)
  }, [say, news])
  const covered = say !== null && (say.keep === true || say !== past)

  const told =
    reading.kind === 'command' && reading.ok ? historyHint(ui.line, { undo: canUndo, redo: canRedo }) : null
  const hint = ui.confirm ? null : choices ? { text: choices.join('  '), tone: 'quiet' as Tone } : (told ?? hintOf(reading))

  useEffect(() => {
    const el = field.current
    if (el && ui.zone === 'prompt' && document.activeElement !== el) el.focus()
  }, [ui.zone])

  const setLine = (text: string) => {
    setChoices(null)
    send({ type: 'line', text })
  }

  const remember = (line: string) => {
    if (recall[recall.length - 1] !== line) recall.push(line)
    if (recall.length > RECALL) recall.shift()
    back.current = null
  }

  // Enter does only what the reading says: a filter (or nothing) keeps filtering, never writes.
  const enter = () => {
    const line = ctx().ui.line
    const r = read()
    if (r.kind !== 'command' && r.kind !== 'create') return
    remember(line)
    if (r.kind === 'create') {
      setLine('')
      // The directory's new-row path: the name as typed, never re-tokenized.
      run('new-task', { parent: r.parent, text: r.text })
    } else if (!r.ok || historyHint(line, { undo: canUndo, redo: canRedo })?.tone === 'wr') {
      // Refused: it runs (the status line gets its code) and stays, so one word can be fixed.
      exec(line)
    } else {
      // Cleared first: a `grep` puts its own words back on the line.
      setLine('')
      exec(line)
    }
  }

  const complete = () => {
    const line = ctx().ui.line
    const cut = line.lastIndexOf(' ')
    const partial = line.slice(cut + 1)
    const c = completePath(ctx().doc, ctx().ui.cwd, partial)
    if (c.text !== partial) setLine(line.slice(0, cut + 1) + c.text)
    else setChoices(c.candidates.length > 1 ? c.candidates : null)
  }

  const walk = (step: -1 | 1) => {
    if (!recall.length) return
    const at = back.current
    if (step === -1) back.current = at == null ? recall.length - 1 : Math.max(0, at - 1)
    else if (at == null) return
    else back.current = at + 1 < recall.length ? at + 1 : null
    const i = back.current
    setChoices(null)
    send({ type: 'line', text: i == null ? '' : recall[i] })
  }

  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return
    const { confirm } = ctx().ui
    if (confirm) {
      // The one question takes a bare y or n (Ctrl+Y is redo, never yes); Enter and Esc keep. Nothing is typed.
      if (e.key === 'Tab') return
      e.preventDefault()
      const answer = matches('y', e) ? 'y' : matches('n', e) || e.key === 'Escape' || e.key === 'Enter' ? 'n' : null
      if (answer) run('rm-r-folder', { id: confirm.id, text: answer })
      return
    }
    if (e.key === 'Enter') {
      e.preventDefault()
      enter()
    } else if (e.key === 'Escape') {
      e.preventDefault()
      if (ctx().ui.line) setLine('')
      else e.currentTarget.blur()
    } else if (e.key === 'Tab' && !e.shiftKey && ctx().ui.line.trim()) {
      e.preventDefault()
      complete()
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault()
      walk(e.key === 'ArrowUp' ? -1 : 1)
    }
  }

  return (
    <footer className="prompt pr">
      <span className="pr-who" aria-hidden="true">
        jake@vault
      </span>
      <span className="pr-path" data-testid="prompt-path">
        {ui.cwd == null ? '~/' : pathOf(doc, ui.cwd)} $
      </span>
      <input
        ref={field}
        data-testid="prompt-input"
        aria-label="Command"
        placeholder="find, or : a command"
        spellCheck={false}
        autoComplete="off"
        value={ui.confirm ? '' : ui.line}
        onFocus={() => send({ type: 'zone', zone: 'prompt' })}
        onBlur={() => {
          const now = ctx().ui
          if (now.zone === 'prompt') send({ type: 'zone', zone: now.open != null ? 'drawer' : now.face })
        }}
        onChange={(e) => {
          // The question is up: nothing typed or pasted lands on the line.
          if (ctx().ui.confirm) return
          back.current = null
          setLine(e.currentTarget.value)
        }}
        onKeyDown={onKey}
      />
      {held && (
        <span className="pr-held" data-testid="held" data-tone="wr" role="status" title={held.text}>
          <span className="pr-held-text">{held.text}</span>
          <button type="button" className="pr-act" onClick={held.act.run}>
            {held.act.label}
          </button>
        </span>
      )}
      {ui.offer && !held && !trouble && (
        <span className="pr-held pr-offer" data-testid="offer" role="status" title={ui.offer.text}>
          <span className="pr-held-text">{ui.offer.text}</span>
          {ui.offer.act && (
            <button type="button" className="pr-act" onClick={ui.offer.act.run}>
              {ui.offer.act.label}
            </button>
          )}
        </span>
      )}
      {ui.marks.length > 0 && (
        // VOICE `marked`.
        <span className="pr-held pr-marks" data-testid="marks" role="status">
          {ui.marks.length} marked · esc clears
        </span>
      )}
      {hint ? (
        <span className="pr-hint" data-testid="prompt-hint" data-tone={hint.tone} aria-live="polite">
          {hint.text}
        </span>
      ) : ui.confirm ? (
        <Confirm count={ui.confirm.count} rows={ui.confirm.rows} answer={(text) => run('rm-r-folder', { id: ui.confirm!.id, text })} />
      ) : (
        <Said say={stands && !covered ? null : say} stands={covered ? null : stands} />
      )}
      {/* Read out once, when it comes: what is drawn comes and goes with the receipts. */}
      <span className="bk-sr" role="status" data-testid="stands-said">
        {trouble?.text}
      </span>
    </footer>
  )
}

/** The delete confirm, with its two bare answers. */
function Confirm({ count, rows, answer }: { count: number; rows?: boolean; answer: (text: 'y' | 'n') => void }) {
  return (
    <>
      <span className="pr-say" data-testid="say" data-tone="wr" aria-live="assertive">
        {rows ? `this deletes ${count} rows. sure?` : `this takes ${count} things with it. sure?`}
      </span>
      <button type="button" className="pr-act" aria-label="Yes, delete it" onClick={() => answer('y')}>
        y
      </button>
      <button type="button" className="pr-act" aria-label="No, keep it" onClick={() => answer('n')}>
        n
      </button>
    </>
  )
}

/** The last thing said. When the text already ends in its action word (`gone. undo`), that word is the button. */
function Said({ say, stands }: { say: Say | null; stands: Vault['stands'] }) {
  const text = say?.text ?? ''
  const act = say?.act
  const tone = say && say.code !== 0 ? 'wr' : 'quiet'
  const button = act && (
    <button type="button" className="pr-act" data-testid="undo" onClick={act.run}>
      {act.label}
    </button>
  )
  const inline = act && text.endsWith(` ${act.label}`)
  return (
    <>
      <span className="pr-say" data-testid="say" data-tone={tone} aria-live="polite" title={text || undefined}>
        {inline ? text.slice(0, -act.label.length) : text}
        {inline && button}
      </span>
      {!inline && button}
      {stands && (
        <span className="pr-held pr-stands" data-testid="stands" data-tone="wr" title={stands.text}>
          <span className="pr-held-text" aria-hidden="true">
            {stands.text}
          </span>
          <button type="button" className="pr-act" onClick={stands.act.run}>
            {stands.act.label}
          </button>
        </span>
      )}
    </>
  )
}
