import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { endOnlineSignIn, OnlineError, onlineCopies, onlineSession, onlineSignIns, unlockOnline, type OnlineCopy, type OnlineSignIn } from '../model/online'
import { snapStamp } from '../model/store'
import { ago, CLAUDE_LINES, connectorAddress, FIRST_LINE, lockedWord, NOT_SET_UP, ONLINE_HELP, onlineValue, rows, TEST_LINE, when } from './onlineWords'
import { SHEET_NAME, SheetEmpty, SheetFrame, SheetRow } from './Sheet'
import { useVault } from './useVault'

/*
 * Two kinds of the one sheet: `online` (sign in, which board to keep, who is
 * signed in, the copies kept) and `claude` (how to connect Claude, and whether
 * it worked, as the server tells it). Both say one line and no more where the
 * site has no online board.
 */

type Session = 'asking' | 'none' | 'out' | 'in' | 'offline'

/** Whether there is an online board here at all, and whether this browser is signed in. Asked when a sheet opens, never before. */
function useSession(): Session {
  const { online } = useVault()
  const [session, setSession] = useState<Session>('asking')
  useEffect(() => {
    let gone = false
    onlineSession().then(
      (s) => gone || setSession(!s.setUp ? 'none' : s.signedIn ? 'in' : 'out'),
      () => gone || setSession('offline'),
    )
    return () => {
      gone = true
    }
    // Asked again when a sign-in comes or goes.
  }, [online.on, online.status])
  return session
}

type Account = Awaited<ReturnType<typeof onlineSignIns>>

/** Who is signed in, read when the sheet opens and every few seconds while it is in view, so a step done elsewhere shows by itself. */
function useAccount(on: boolean) {
  const [account, setAccount] = useState<Account | null>(null)
  // What cannot be read stays as it was: the state line says what is wrong.
  const read = useCallback(() => onlineSignIns().then(setAccount, () => {}), [])
  useEffect(() => {
    if (!on) return setAccount(null)
    void read()
    const t = window.setInterval(() => document.visibilityState !== 'hidden' && void read(), 5000)
    return () => window.clearInterval(t)
  }, [on, read])
  return { account, read }
}

/** The copies kept online, read when the sheet opens and after each save: only a save can change them, and the store has to walk a list. */
function useCopies(on: boolean, savedAt: number | null): readonly OnlineCopy[] {
  const [copies, setCopies] = useState<readonly OnlineCopy[]>([])
  useEffect(() => {
    if (on) onlineCopies().then(setCopies, () => {})
  }, [on, savedAt])
  return copies
}

const Line = ({ children, quiet, id }: { children: ReactNode; quiet?: boolean; id?: string }) => (
  <p className={quiet ? 'sh-line sh-quiet' : 'sh-line'} data-testid={id}>
    {children}
  </p>
)
const Button = (p: { id: string; onClick: () => void; children: ReactNode; label?: string }) => (
  <button type="button" className="sh-apply" data-row="1" data-testid={`sheet-${p.id}`} aria-label={p.label} onClick={p.onClick}>
    {p.children}
  </button>
)

/**
 * The passphrase, in a real form with a real password field, so a password
 * manager can fill and save it. It is read once, on sending, and the field is
 * emptied: it is never state, never in the board, never in a message.
 */
function SignIn() {
  const { online } = useVault()
  const [word, setWord] = useState('')
  const [busy, setBusy] = useState(false)
  const field = useRef<HTMLInputElement>(null)
  const send = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const input = field.current
    if (!input?.value || busy) return
    setBusy(true)
    setWord('')
    try {
      const locked = await online.signIn(input.value)
      if (locked !== null) setWord(locked ? lockedWord(locked) : 'wrong passphrase.')
    } catch (err) {
      setWord(err instanceof OnlineError && err.kind === 'offline' ? 'offline. signing in needs a connection.' : 'the online board gives no answer. try again in a minute.')
    } finally {
      input.value = ''
      setBusy(false)
      // Gone when it worked.
      if (input.isConnected) input.focus()
    }
  }
  return (
    <form className="sh-form" method="post" action="/api/session" data-testid="signin" onSubmit={(e) => void send(e)}>
      {/* For password managers: they file a password under a name. */}
      <input type="text" name="username" autoComplete="username" defaultValue="vault" hidden readOnly />
      <label className="sh-line" htmlFor="sh-pass">
        passphrase
      </label>
      <input ref={field} id="sh-pass" className="sh-field" type="password" name="passphrase" autoComplete="current-password" autoFocus required maxLength={1000} />
      <button type="submit" className="sh-apply" data-row="1" disabled={busy}>
        sign in
      </button>
      <p className="sh-line sh-late" role="status" data-testid="signin-word">
        {word}
      </p>
    </form>
  )
}

/** The first connection of a browser: which board stays. The other goes to snapshots. VOICE `online-choice`. */
function Choose() {
  const { doc, online } = useVault()
  const { choice } = online
  if (!choice) return null
  const now = Date.now()
  const { mine, theirs, moved } = choice
  return (
    <section className="sh-section" aria-label="Which board stays" data-testid="choice">
      {moved && <Line>the online board changed while you were reading. look again.</Line>}
      <Line>{mine.sample ? 'this browser: only the sample board' : `this browser: ${rows(doc.nodes.length)} · saved ${when(mine.at, now)}`}</Line>
      <Line>{theirs.rows ? `online: ${rows(theirs.rows)} · saved ${when(theirs.at, now)}` : 'online: nothing yet'}</Line>
      {!mine.sample && (
        <Button id="put" onClick={() => void online.put()}>
          put this board online
        </Button>
      )}
      {mine.sample && !theirs.rows && (
        <Button id="empty" onClick={() => void online.put()}>
          start with an empty board
        </Button>
      )}
      {theirs.rows > 0 && (
        <Button id="take" onClick={() => void online.take()}>
          take the online board
        </Button>
      )}
      {!mine.sample && theirs.rows > 0 && <Line quiet>the one you do not take goes to snapshots.</Line>}
    </section>
  )
}

export function OnlineView() {
  const { online } = useVault()
  const session = useSession()
  const { status } = online
  const inside = online.on && (status === 'on' || status === 'lost' || status === 'damaged' || status === 'big' || status === 'old-page' || status === 'new-page')
  const { account, read } = useAccount(inside)
  const copies = useCopies(inside, online.savedAt)
  const now = Date.now()
  const help = ONLINE_HELP[status]
  const frame = (body: ReactNode) => (
    <SheetFrame kind="online" name={SHEET_NAME.online} title="online">
      {body}
    </SheetFrame>
  )
  if (session === 'none' || status === 'not-set-up') return frame(<Line id="online-none">{NOT_SET_UP}</Line>)
  if (!online.on) {
    if (session === 'asking') return frame(<Line quiet>looking</Line>)
    if (session === 'offline') return frame(<Line>offline. signing in needs a connection.</Line>)
    return frame(
      <>
        <Line quiet>one board on every device, and Claude can add to it. this browser keeps its own copy and works offline.</Line>
        {session === 'in' ? <Button id="connect" onClick={online.connect}>connect this browser</Button> : <SignIn />}
      </>,
    )
  }
  const end = async (s: OnlineSignIn) => {
    if (s.here) return online.signOut()
    await endOnlineSignIn(s.id).catch(() => {})
    await read()
  }
  return frame(
    <>
      <Line id="online-state">{onlineValue(online, now)}</Line>
      {help && <Line quiet>{help}</Line>}
      {status === 'auth' && <SignIn />}
      {status === 'choose' && <Choose />}
      {(status === 'lost' || (status === 'damaged' && online.newest)) && online.known() && (
        <Button id="repair" onClick={() => void online.repair()}>
          put this board back online
        </Button>
      )}
      {account && (
        <>
          {account.lockedUntil > now && (
            <div className="sh-pair">
              <Line>new sign-ins are locked until {when(account.lockedUntil, now)}</Line>
              <button type="button" className="sh-dust" data-row="1" onClick={() => void unlockOnline().then(read, () => {})}>
                unlock
              </button>
            </div>
          )}
          <section className="sh-section" aria-label="signed in" data-testid="signins">
            <h3 className="sh-sub">
              signed in <span className="sh-count">{account.signIns.length}</span>
            </h3>
            {account.signIns.map((s) => (
              <div className="sh-pair" key={s.id}>
                <span className="sh-row sh-still">
                  <span className="sh-label">{s.label}</span>
                  <span className="sh-value">{s.here ? 'this browser' : `since ${snapStamp(s.createdAt)}`}</span>
                </span>
                <button type="button" className="sh-dust" data-row="1" aria-label={s.here ? 'Sign out this browser' : `End the sign-in of ${s.label}`} onClick={() => void end(s)}>
                  {s.here ? 'sign out' : 'end'}
                </button>
              </div>
            ))}
          </section>
          <section className="sh-section" aria-label="earlier copies" data-testid="copies">
            <h3 className="sh-sub">
              earlier copies <span className="sh-count">{copies.length}</span>
            </h3>
            {copies.length ? copies.map((c) => <SheetRow key={c.id} id={`copy-${c.rev}`} label={snapStamp(c.savedAt)} value="restore" onPick={() => void online.restore(c.id)} />) : <SheetEmpty />}
            {copies.length > 0 && <Line quiet>a copy goes back for every device. yours goes to snapshots first.</Line>}
          </section>
        </>
      )}
    </>,
  )
}

/** Copies a line for Claude, and says on the button itself that it did. */
function Copy({ text, children, name }: { text: string; children: string; name?: string }) {
  const [said, setSaid] = useState<'copied' | 'not copied' | null>(null)
  useEffect(() => {
    if (!said) return
    const t = window.setTimeout(() => setSaid(null), 2000)
    return () => window.clearTimeout(t)
  }, [said])
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      setSaid('copied')
    } catch {
      setSaid('not copied')
    }
  }
  return (
    <button type="button" className="sh-copy" data-row="1" aria-label={name} onClick={() => void copy()}>
      <span aria-live="polite">{said ?? children}</span>
    </button>
  )
}

/** One numbered step: what to do, its copy button, and `done` once the server says so. */
function Step(p: { n: number; title: string; done: boolean; children: ReactNode; copy: ReactNode }) {
  return (
    <li className="sh-step" data-testid={`step-${p.n}`}>
      <span className="sh-n" aria-hidden="true">
        {p.n}
      </span>
      <div>
        <h3 className="sh-what">{p.title}</h3>
        <p className="sh-how">{p.children}</p>
        {p.copy}
      </div>
      {p.done && <span className="sh-done">done</span>}
    </li>
  )
}

export function ClaudeView() {
  const { online, run } = useVault()
  const session = useSession()
  const inside = session === 'in'
  const { account, read } = useAccount(inside)
  const claude = account?.signIns.filter((s) => s.claude) ?? []
  const connected = claude.length > 0
  /** The last it changed the board, or signed in or renewed that sign-in (within the hour of any call it makes). */
  const heard = Math.max(account?.claudeAt ?? 0, ...claude.map((s) => s.lastUsed))
  const disconnect = async () => {
    await Promise.allSettled(claude.map((s) => endOnlineSignIn(s.id)))
    await read()
  }
  const address = connectorAddress(window.location.origin)
  const frame = (body: ReactNode) => (
    <SheetFrame kind="claude" name={SHEET_NAME.claude} title={SHEET_NAME.claude}>
      {body}
    </SheetFrame>
  )
  if (session === 'none') return frame(<Line id="online-none">{NOT_SET_UP}</Line>)
  if (session === 'asking') return frame(<Line quiet>looking</Line>)
  return frame(
    <>
      <p className="sh-how sh-lead">Once, then say “vault it” in any chat, phone or computer.</p>
      <ol className="sh-steps">
        <Step n={1} title="Add the connector" done={connected} copy={<Copy text={address}>copy the address</Copy>}>
          Paste this address into Claude, under Connectors.
          <code className="sh-code">{address}</code>
        </Step>
        <Step n={2} title="Sign in once" done={connected} copy={<Copy text={FIRST_LINE}>{`copy “${FIRST_LINE}”`}</Copy>}>
          With your VAULT passphrase, on VAULT’s own page. If Claude does not ask, say “{FIRST_LINE}” to it.
        </Step>
        <Step n={3} title="Try it" done={account?.claudeAt != null} copy={<Copy text={TEST_LINE}>copy a test line</Copy>}>
          Say “vault it” in a chat. The receipt comes back in one line.
        </Step>
      </ol>
      {!inside ? (
        <div className="sh-pair">
          <Line>{session === 'offline' ? 'offline, so what is done cannot be told.' : 'sign in here too, to see what is done.'}</Line>
          {session === 'out' && (
            <button type="button" className="sh-dust" data-row="1" onClick={() => run('online')}>
              sign in
            </button>
          )}
        </div>
      ) : (
        <div className="sh-pair">
          <Line id="heard">{heard ? `Last heard from Claude ${ago(heard, Date.now())}` : 'Not heard from Claude yet'}</Line>
          {connected && (
            <button type="button" className="sh-dust" data-row="1" onClick={() => void disconnect()}>
              Disconnect
            </button>
          )}
        </div>
      )}
      {inside && !online.on && <Line quiet>this browser is not on the online board yet. see online, in settings.</Line>}
      <section className="sh-section" aria-label="more lines for Claude">
        <h3 className="sh-sub">more lines for Claude</h3>
        {CLAUDE_LINES.map((l) => (
          <div className="sh-pair" key={l.id}>
            <span className="sh-row sh-still" title={l.text}>
              <span className="sh-label">{l.label}</span>
            </span>
            <Copy text={l.text} name={`Copy the ${l.label}`}>
              copy
            </Copy>
          </div>
        ))}
      </section>
    </>,
  )
}
