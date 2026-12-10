import { memo, type ReactNode } from 'react'
import { useVault, type Vault } from './useVault'

/*
 * The icon spine: 52px, icons only (no numbers, no labels), each with a full
 * accessible name. Top to foot: the top (`cd ~`), find, inbox, tonight,
 * dusted; at the foot, the keys sheet and the old board. An icon is white
 * while its place is active: dusted from the state; find, inbox and tonight
 * from where focus sits (home.css, :has()).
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

/** The spine reads one thing from the state (`dusted`): it is drawn again only when that changes. */
export function Spine() {
  const { ui, run, exec, send } = useVault()
  return <Icons dusted={ui.dusted} run={run} exec={exec} send={send} />
}

const Icons = memo(function Icons({ dusted, run, exec, send }: { dusted: boolean } & Pick<Vault, 'run' | 'exec' | 'send'>) {
  const openTree = () => send({ type: 'face', face: 'tree' })
  return (
    <nav className="spine" data-testid="spine" aria-label="Main">
      <button
        type="button"
        className="spine-top"
        aria-label="Go to the top of the vault"
        onClick={() => {
          exec('cd ~')
          send({ type: 'line', text: '' })
        }}
      >
        <svg aria-hidden="true" width="14" height="14" viewBox="0 0 14 14">
          <rect x="1" y="10.5" width="12" height="2.5" rx="0.5" fill="currentColor" />
        </svg>
      </button>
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
        aria-label="Go to the inbox"
        onClick={() => {
          openTree()
          toPlace('inbox')
        }}
      >
        <Icon>
          <path d="M3 11.5 5 4.5h10l2 7v4H3z" />
          <path d="M3 11.5h4l1 2h4l1-2h4" />
        </Icon>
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
