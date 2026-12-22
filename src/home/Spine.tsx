import { memo, type ReactNode } from 'react'
import { byId } from '../model/doc'
import { isDraft } from '../model/draft'
import { waitingOf } from './waiting'
import { useClock } from './Clock'
import { useVault, type Vault } from './useVault'

/*
 * The icon spine: 52px, icons only (no numbers, no labels), each with a full
 * accessible name. Top to foot: the top (`cd ~`), find, inbox, tonight,
 * dusted; at the foot, the keys sheet, settings (the cog) and the old board.
 * An icon is white while its place is active: dusted from the state; find,
 * inbox and tonight from where focus sits (home.css, :has()); the cog while
 * the settings sheet is open (sheet.css). The inbox carries a dot while a
 * draft or a change waits there; the `_` mark, the clock's dot while one runs (a click
 * then goes to the running task).
 */

const Icon = ({ children }: { children: ReactNode }) => (
  <svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
    {children}
  </svg>
)

/** The directory's own rows for inbox/ and tonight/ carry data-place; the spine puts focus there. */
function toPlace(place: 'inbox' | 'tonight') {
  requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-testid="dir"] [data-place="${place}"]`)?.focus())
}

/** The spine reads two things (`dusted`, whether something waits in inbox/): it is drawn again only when one changes. */
export function Spine() {
  const { doc, ui, run, exec, send, ctx } = useVault()
  return <Icons dusted={ui.dusted} waiting={doc.notes.some(isDraft) ? 'drafts' : waitingOf(doc).length > 0 ? 'changes' : ''} run={run} exec={exec} send={send} ctx={ctx} />
}

type Verbs = Pick<Vault, 'run' | 'exec' | 'send' | 'ctx'>

/**
 * The `_` mark: the top of the vault (`cd ~`, the line cleared); while a clock
 * runs it carries the clock's dot, and a click goes to the running task: the
 * working folder and the line cleared, its folders unfolded, the cursor on it.
 * It reads the clock itself, so a start or stop repaints only this button.
 */
function Top({ run, exec, send, ctx }: Verbs) {
  const clock = useClock()
  return (
    <button
      type="button"
      className="spine-top"
      aria-label={clock ? 'Go to the running clock' : 'Go to the top of the vault'}
      onClick={() => {
        exec('cd ~')
        send({ type: 'line', text: '' })
        if (!clock) return
        const { doc, ui } = ctx()
        for (let up = byId(doc, clock.id)?.parent; up != null; up = byId(doc, up)?.parent) if (ui.folded.includes(up)) send({ type: 'fold', id: up, folded: false })
        run('cursor-move', { id: clock.id })
        // Its row or card takes focus, so it is scrolled into view on the open side.
        requestAnimationFrame(() => {
          const on = ctx().ui.face === 'board' ? `[data-testid="card-${clock.id}"]` : `[data-testid="row-${clock.id}"] [data-part="name"]`
          document.querySelector<HTMLElement>(on)?.focus()
        })
      }}
    >
      <svg aria-hidden="true" width="14" height="14" viewBox="0 0 14 14">
        <rect x="1" y="10.5" width="12" height="2.5" rx="0.5" fill="currentColor" />
      </svg>
      {clock && <span className="clock-dot spine-clock" aria-hidden="true" />}
    </button>
  )
}

const Icons = memo(function Icons({ dusted, waiting, run, exec, send, ctx }: { dusted: boolean; waiting: '' | 'drafts' | 'changes' } & Verbs) {
  const openTree = () => send({ type: 'face', face: 'tree' })
  return (
    <nav className="spine" data-testid="spine" aria-label="Main">
      <Top run={run} exec={exec} send={send} ctx={ctx} />
      <button type="button" className="spine-btn" data-to="find" aria-label="Find" onClick={() => run('find')}>
        <Icon>
          <circle cx="9" cy="9" r="5.5" />
          <path d="M13.2 13.2 17 17" />
        </Icon>
      </button>
      <button
        type="button"
        className="spine-btn"
        data-to="inbox"
        aria-label={waiting ? `Go to the inbox, ${waiting} waiting` : 'Go to the inbox'}
        onClick={() => {
          run('jump-inbox')
          toPlace('inbox')
        }}
      >
        <Icon>
          <path d="M3 11.5 5 4.5h10l2 7v4H3z" />
          <path d="M3 11.5h4l1 2h4l1-2h4" />
        </Icon>
        {waiting && <span className="spine-dot" aria-hidden="true" />}
      </button>
      <button
        type="button"
        className="spine-btn"
        data-to="tonight"
        aria-label="Go to tonight"
        onClick={() => {
          openTree()
          toPlace('tonight')
        }}
      >
        <Icon>
          <path d="M16 11.5A6.5 6.5 0 1 1 8.5 4a5 5 0 0 0 7.5 7.5z" />
        </Icon>
      </button>
      <button type="button" className="spine-btn" data-on={dusted || undefined} aria-pressed={dusted} aria-label="Show or hide what was dusted" onClick={() => run('ls-a')}>
        <Icon>
          <path d="M3.5 5h13v3h-13zM4.5 8v7.5h11V8M8 11h4" />
        </Icon>
      </button>
      <button type="button" className="spine-btn spine-foot" aria-label="Keys and man pages" onClick={() => run('help')}>
        <Icon>
          <circle cx="10" cy="10" r="6.5" />
          <path d="M8 8a2 2 0 1 1 2.8 1.8c-.5.3-.8.7-.8 1.2v.5" />
          <path d="M10 14h.01" />
        </Icon>
      </button>
      <button type="button" className="spine-btn" data-testid="cog" data-to="settings" aria-label="Settings" onClick={() => run('settings')}>
        <Icon>
          <path d="M8.7 4.8L8.9 2.5L11.1 2.5L11.3 4.8A5.4 5.4 0 0 1 12.8 5.4L14.6 3.9L16.1 5.4L14.6 7.2A5.4 5.4 0 0 1 15.2 8.7L17.5 8.9L17.5 11.1L15.2 11.3A5.4 5.4 0 0 1 14.6 12.8L16.1 14.6L14.6 16.1L12.8 14.6A5.4 5.4 0 0 1 11.3 15.2L11.1 17.5L8.9 17.5L8.7 15.2A5.4 5.4 0 0 1 7.2 14.6L5.4 16.1L3.9 14.6L5.4 12.8A5.4 5.4 0 0 1 4.8 11.3L2.5 11.1L2.5 8.9L4.8 8.7A5.4 5.4 0 0 1 5.4 7.2L3.9 5.4L5.4 3.9L7.2 5.4A5.4 5.4 0 0 1 8.7 4.8z" />
          <circle cx="10" cy="10" r="2.2" />
        </Icon>
      </button>
      <a className="spine-btn" href="/classic/" aria-label="Open the old board">
        <Icon>
          <rect x="3" y="4" width="4" height="12" rx="1" />
          <rect x="8.5" y="4" width="4" height="8" rx="1" />
          <rect x="14" y="4" width="3" height="10" rx="1" />
        </Icon>
      </a>
    </nav>
  )
})
