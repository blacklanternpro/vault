import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { byId, highId, sanitizeDoc, withSeq } from '../model/doc'
import { sameDoc } from '../model/merge'
import { bookSession, followSession, type Session } from '../model/session'
import { reviewOffer } from '../model/review'
import { runShell, type ShellResult } from '../model/shell'
import { askToPersist, backupsStamp, listBackups, load, noteExport, onDisk, save, snapshot, subscribe, writeSeen, type Backup, type SavedAround } from '../model/store'
import { planTab } from '../model/tabs'
import type { Doc } from '../model/types'
import { downloadText } from '../session/clipboard'
import { createTurns } from '../session/turns'
import { useBridge, type AdoptHow } from '../session/useBridge'
import { useHistory, type Way } from '../session/useHistory'
import { STANDING, useOnline, type Online } from '../session/useOnline'
import { useSession } from '../session/useSession'
import { isoToday } from '../session/time'
import { REPORT_GONE, batches, perform, performBatch, wireLine, type Ctx, type Outcome, type Target, type WireState } from './actions'
import { setClock } from './Clock'
import { performCall, previewCall } from './commands'
import { inboxLines, lineName, type InboxLine, type Report } from './inbox'
import { setMarks } from './marks'
import { readLine, type Reading } from '../model/prompt'
import { INITIAL_UI, reduce, type Say, type Ui, type UiEvent } from './state'
import { useReports } from './useReports'
import { useSince, type Since } from './useSince'

/*
 * The home's session: the doc (with its undo history, its save and the other
 * writers: other tabs and the PC helper's bridge) and the UI state. Every UI
 * component reads it through useVault() and changes things only through
 * run(action, target) or exec(line); nothing else writes the doc.
 */

export type Vault = {
  doc: Doc
  ui: Ui
  /** Today, ISO YYYY-MM-DD in local time; rolls over at midnight. */
  today: string
  /** Performs one action from the registry and applies what it returns. */
  run: (id: string, target?: Target) => void
  /** Runs one prompt line (home mode, in the current folder) and applies what it returns. */
  exec: (line: string) => void
  send: (e: UiEvent) => void
  canUndo: boolean
  canRedo: boolean
  /** The latest doc and ui, ahead of the render: for key and drag handlers that must not act on a stale frame. */
  ctx: () => Ctx
  /** The saved snapshots, newest first, parsed once per `vault:backups:at` value. */
  snaps: () => readonly Backup[]
  /** What the prompt line reads as (filter, create, command), worked out once per line for every side. */
  reading: Reading
  /** The same reading for the latest line, ahead of the render (for Enter). */
  read: () => Reading
  /**
   * Saving is held (the saved board could not be read or set aside) until the
   * owner says save over it: its own mark on the prompt line, which no other
   * message replaces.
   */
  held: { text: string; act: { label: string; run: () => void } } | null
  /** Trouble online that waits for him (useOnline.ts `STANDING`): on the prompt line until it is cured. Never with `held`, which is worse. */
  stands: { text: string; act: { label: string; run: () => void } } | null
  /** The PC helper's bridge as the wire sheet tells it (whether a token is saved, never the token). */
  wire: WireState
  /** The online board, as its sheets tell it. */
  online: Online
  /** What Claude did while Jake was out. */
  since: Since
  /** What waits in inbox/, top down: the reports agents left, then the drafts. */
  inbox: readonly InboxLine[]
}

/** That a wire is up is no reason to take down what Claude did, which came over it. */
const ALL_WELL = /^(bridge on|online again)/

/** What an online board that takes the place of this one is compared with: nothing here is a row of it. */
const NO_BOARD = sanitizeDoc({ nodes: [], notes: [], events: [] })

export const VaultContext = createContext<Vault | null>(null)

export function useVault(): Vault {
  const vault = useContext(VaultContext)
  if (!vault) throw new Error('useVault outside <Home>')
  return vault
}

/**
 * The snapshots, newest first, parsed once per `vault:backups:at` value (the
 * newest one's time, which every write of the list moves), so typing
 * `restore 3` reads them once, not on each key. With no such value the list is
 * read each time and not kept.
 */
let snapsAt: string | null = null
let snapsList: readonly Backup[] = []
function snaps(): readonly Backup[] {
  const at = backupsStamp()
  if (at === null) return listBackups()
  if (at !== snapsAt) {
    snapsList = listBackups()
    snapsAt = at
  }
  return snapsList
}

/** How long a change waits to be saved: past the frames that draw it, short of anything a person would call lost. */
const SAVE_AFTER_MS = 200

/** What the home keeps between visits besides the doc. */
const HOME_KEY = 'vault:home'

function readFolded(): number[] {
  try {
    const raw = JSON.parse(localStorage.getItem(HOME_KEY) ?? 'null') as { folded?: unknown } | null
    const list = raw?.folded
    return Array.isArray(list) ? list.filter((n): n is number => Number.isInteger(n)) : []
  } catch {
    return []
  }
}

function writeFolded(folded: readonly number[]) {
  try {
    localStorage.setItem(HOME_KEY, JSON.stringify({ folded }))
  } catch {
    /* folds are a nicety; a refused write loses nothing else */
  }
}

/** The week the Sunday review was last offered for. */
const REVIEW_OFFERED_KEY = 'vault:review-offered'

/** Today, re-read just after each midnight. */
function useToday(): string {
  const [today, setToday] = useState(() => isoToday())
  useEffect(() => {
    const now = new Date()
    const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)
    const t = window.setTimeout(() => setToday(isoToday()), midnight.getTime() - now.getTime() + 50)
    return () => window.clearTimeout(t)
  }, [today])
  return today
}

/** Only a Cowork link is followed; anything else an outcome names stays where it is. */
function follow(link: string) {
  if (!link.startsWith('claude://')) return
  document.querySelector('[data-testid="home"]')?.setAttribute('data-last-link', link)
  window.location.href = link
}

/** The hidden file picker an action asks for (Home draws it). */
function pickFile(which: 'import') {
  document.querySelector<HTMLInputElement>(`input[type="file"][data-testid="${which}-file"]`)?.click()
}

/** Writes the clipboard; true once the browser took it. */
function copy(text: string): Promise<boolean> {
  const clip = typeof navigator !== 'undefined' ? navigator.clipboard : undefined
  if (!clip) return Promise.resolve(false)
  return clip.writeText(text).then(
    () => true,
    () => false,
  )
}

/** VOICE `not-copied`: the browser refused the clipboard; a Cowork link is still followed. */
const NOT_COPIED: Say = { text: 'not copied: this browser refused the clipboard.', code: 1 }

/** Reads the clipboard's text; rejects when the browser will not give it. */
function readClipboard(): Promise<string> {
  const clip = typeof navigator !== 'undefined' ? navigator.clipboard : undefined
  return clip?.readText ? clip.readText() : Promise.reject(new Error('no clipboard'))
}

/** VOICE `no-paste`: `paste` (the command, the menu) could not read the clipboard; Ctrl+V still can. */
const NO_PASTE: Say = { text: 'no clipboard access. press ctrl+v instead', code: 1 }

/** Called once, in Home. */
export function useVaultSession(): Vault {
  const [boot] = useState(load)
  /** Undo or redo went over the step that applied a report from inbox/ (set below, once the reports exist). */
  const crossed = useRef<(report: Report, way: Way) => void>(() => {})
  const history = useHistory<Report>(boot.doc, (report, way) => crossed.current(report, way))
  const doc = history.doc
  const today = useToday()
  const [holdSave, setHoldSave] = useState(Boolean(boot.holdSave))

  /* ------------------------------------------------------------- ui state */

  const [ui, setUi] = useState<Ui>(() => ({
    ...INITIAL_UI,
    folded: readFolded(),
    say: boot.notice ? { text: boot.notice, code: 1 } : null,
  }))
  /** Always the latest ui, ahead of the render, so several events in one handler compose. */
  const uiRef = useRef(ui)
  const send = useCallback((e: UiEvent) => {
    const next = reduce(uiRef.current, e)
    if (next === uiRef.current) return
    // The lines read the marks from marks.ts: told here, in the same event, they repaint in the same pass as the change that cleared them.
    if (next.marks !== uiRef.current.marks) setMarks(next.marks)
    uiRef.current = next
    setUi(next)
  }, [])

  useEffect(() => writeFolded(ui.folded), [ui.folded])

  /* ------------------------------------------------------- the session clock */
  /*
   * One clock, in localStorage (`vault:session`), so a reload and a second tab
   * read the same one. The lines read it from Clock.tsx: a start
   * or stop repaints the row, the card and the spine's mark; a tick only the marks.
   */
  const { session, start: startClock, stop: stopClock } = useSession()
  /** The clock ahead of the render, for `ctx()` (a start and a key in one frame). */
  const clockRef = useRef<Session | null>(session)
  clockRef.current = session
  useEffect(() => setClock(session), [session])
  /** The clock from here on: told to Clock.tsx in the same event, so the marks repaint with the change. */
  const setSession = useCallback(
    (s: Session | null) => {
      if (s) startClock(s.id, s.startedAt)
      else stopClock()
      clockRef.current = s
      setClock(s)
    },
    [startClock, stopClock],
  )
  // The lines read the marks from marks.ts: only the rows whose answer changed repaint (`send` tells it first; this keeps it true after a render).
  useEffect(() => setMarks(ui.marks), [ui.marks])

  /** The board already on disk (null: none this tab knows of), so one that came from another tab is not written straight back. Told by the object, never by its text: a board never changes once made. */
  // An untouched seed is not written; a migrated or recovered board is, so the next load reads it directly.
  const lastSaved = useRef<Doc | null>(boot.origin === 'saved' || boot.origin === 'seed' ? boot.doc : null)
  /** True once a board of ours is on disk. */
  const everSaved = useRef(boot.origin === 'saved')

  /* ---------------------------------------------------------- persistence */

  const trimSaid = useRef(false)
  /** The save that waits (`SAVE_AFTER_MS`), or null. */
  const waiting = useRef<number | null>(null)
  /** Saves the board unless it is what is on disk already, and says what the person should know about it. True when it is on disk. */
  const write = useCallback(
    (d: Doc): boolean => {
      if (waiting.current !== null) window.clearTimeout(waiting.current)
      waiting.current = null
      if (d === lastSaved.current) return true
      const saved = save(d)
      if (!saved) {
        send({ type: 'say', say: { text: 'not saved: this browser refused the write. export now', code: 1, keep: true } })
        return false
      }
      lastSaved.current = d
      everSaved.current = true
      // An untouched sample is never written, so the first save is of a board worth keeping.
      askToPersist()
      if (saved !== 'trimmed' || trimSaid.current) return true
      trimSaid.current = true
      send({ type: 'say', say: { text: 'snapshots trimmed to fit. export now', code: 1 } })
      return true
    },
    [send],
  )

  /*
   * A change is drawn first and saved a moment later, so no key waits for the
   * disk. The wait runs from the first change not saved, however many follow.
   * Whatever needs the board on disk calls `write` itself: leaving the page
   * (below), the bridge and the online board before they remember what was agreed,
   * another tab's change, the clock, an export, a board about to be replaced. Two
   * saves never wait: a hidden page's (its timers may not run), and the first of a
   * board never saved (until then those two take it for the sample).
   */
  useEffect(() => {
    if (holdSave || doc === lastSaved.current) return
    if (!everSaved.current || document.visibilityState === 'hidden') write(doc)
    else waiting.current ??= window.setTimeout(() => write(history.ref.current), SAVE_AFTER_MS)
  }, [doc, history.ref, holdSave, write])
  // Taken off the page with a save still waiting: it is not dropped.
  useEffect(
    () => () => {
      if (waiting.current !== null) write(history.ref.current)
    },
    [history.ref, write],
  )

  /**
   * Both sides minted the same new id and yours moved: whatever holds it here
   * follows, in the same pass as the board. The clocked task's clock goes with
   * it, from the same start.
   */
  const followIds = useCallback(
    (moved: ReadonlyMap<number, number> | undefined) => {
      if (!moved?.size) return
      const was = clockRef.current
      const clock = followSession(was, moved)
      if (clock !== was) setSession(clock)
      send({ type: 'moved', ids: moved })
    },
    [send, setSession],
  )

  const { adopt, amend } = history
  useEffect(() => {
    /** Another tab's change is not this tab's to undo, so it does not go on this tab's undo stack. The board already on screen is no change. */
    const show = (doc: Doc) => {
      adopt(doc)
      // On disk now: this board. Only an id counter of ours that is ahead of theirs is still to be written.
      const now = history.ref.current
      lastSaved.current = highId(now) > highId(doc) ? doc : now
      everSaved.current = true
    }
    const heard = (remote: Doc, around: SavedAround) => {
      const mine = history.ref.current
      // A board whose saving is held was never this tab's to put on disk.
      const unsaved = !holdSave && mine !== lastSaved.current
      const since = around.since()
      const before = unsaved || since ? around.before() : null
      // An edit not on disk yet was made on the board last on disk here, which the other tab may have saved over before this.
      const plan = planTab({ mine, unsaved, theirs: remote, before: unsaved && before && !since ? (lastSaved.current ?? before) : before, since })
      if (plan.act === 'wait') return
      if (plan.doc === remote) {
        show(remote)
        return followIds(plan.moved)
      }
      // Two saves at once: this tab puts them together, and the other takes that.
      if (plan.clash) snapshot(remote, true)
      adopt(plan.doc)
      followIds(plan.moved)
      lastSaved.current = null
      if (!holdSave) write(history.ref.current)
    }
    const stop = subscribe(heard)
    // Brought back by the Back button, a page was told nothing of what was saved while it was away.
    const onShow = (e: PageTransitionEvent) => {
      const saved = e.persisted && !holdSave ? onDisk() : null
      if (saved) heard(saved, { before: () => lastSaved.current, since: () => null })
    }
    window.addEventListener('pageshow', onShow)
    return () => {
      stop()
      window.removeEventListener('pageshow', onShow)
    }
  }, [adopt, followIds, history.ref, holdSave, write])

  /* -------------------------------------------------------- last seen */
  /*
   * Leaving stamps when, synchronously, beside the board and never in it: it
   * is not an edit, and the other tabs' boards (and their undo) are left alone.
   */
  useEffect(() => {
    const mark = () => {
      // Whatever is on the board now is written as the page goes: the effect that usually saves may never run.
      if (!holdSave) write(history.ref.current)
      writeSeen(Date.now())
    }
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') mark()
    }
    window.addEventListener('pagehide', mark)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      window.removeEventListener('pagehide', mark)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [history.ref, holdSave, write])

  /* ------------------------------------------------------------ the bridge */

  /** What the say was when the bridge's offer went up: if nothing has been said since, the offer's words stand when it goes. */
  const sayAtOffer = useRef<Say | null>(null)
  // A notice with an action (`restore mine`, `redo`) is an offer: its own mark, which the next message does not replace.
  const notifyOf = (text: string, action?: { label: string; run: () => void }, notice?: boolean) => {
    if (action && notice) {
      // Answering it takes it down first, so the change it makes does not put its words back.
      const run = () => {
        send({ type: 'offer', say: null })
        action.run()
      }
      sayAtOffer.current = uiRef.current.say
      send({ type: 'offer', say: { text, code: 0, act: { label: action.label, run } } })
    } else if (uiRef.current.say?.act?.label === 'look' && ALL_WELL.test(text)) return
    else send({ type: 'say', say: { text, code: 0, ...(action && { act: { label: action.label, run: action.run } }) } })
  }
  // The board moved on: the offer goes; its words stand as an ordinary say, unless something newer was said since.
  const retractOf = () => {
    const offer = uiRef.current.offer
    if (!offer) return
    send({ type: 'offer', say: null })
    if (uiRef.current.say === sayAtOffer.current) send({ type: 'say', say: { text: offer.text, code: offer.code } })
  }
  const since = useSince(history.ref, (text) => {
    // A notice from loading, or the held save's, is not pushed aside: `since` still lists it.
    if (uiRef.current.say?.code === 1) return
    send({ type: 'say', say: { text, code: 0, act: { label: 'look', run: () => send({ type: 'sheet', sheet: { kind: 'since' } }) } } })
  })
  /** A copy from outside is one undo step; over the never-saved sample (or a board not taken) it simply replaces it. */
  const receive = (d: Doc, how: AdoptHow) => {
    lastSaved.current = null
    if (how.undoable) since.arrived(history.ref.current, d)
    const back = how.undoable ? history.receive(d, how.remapped) : undefined
    if (!back) history.adopt(d)
    followIds(how.remapped)
    return back
  }
  const [turn] = useState(createTurns)
  const bridgeRef = useRef<ReturnType<typeof useBridge> | null>(null)
  // Before the bridge, so its first contact is the first of all.
  const online = useOnline({
    doc,
    live: history.ref,
    saved: () => !holdSave && write(history.ref.current),
    adopt: (d, how) => {
      // The PC helper goes by the same ids: what it knows moves with them.
      const helper = bridgeRef.current?.across(how.whole ? NO_BOARD : history.ref.current, d, how.remapped)
      const back = receive(helper ? withSeq(d, highId(helper.doc)) : d, how)
      if (how.whole) send({ type: 'reset' })
      if (helper) bridgeRef.current?.agreeOn(helper)
      return back
    },
    redo: () => void history.redo(),
    notify: notifyOf,
    retract: retractOf,
    look: (what) => send({ type: 'sheet', sheet: { kind: what } }),
    settled: since.tell,
    turn,
  })
  const bridge = useBridge({
    doc,
    live: history.ref,
    saved: () => !holdSave && write(history.ref.current),
    adopt: receive,
    keepIds: () => (online.on && online.known() ? 'mine' : 'theirs'),
    settled: since.tell,
    turn,
    // Yours is back: the offer is answered.
    restore: (d) => {
      history.commit(d)
      send({ type: 'offer', say: null })
    },
    redo: () => history.redo(),
    notify: notifyOf,
    retract: retractOf,
  })
  bridgeRef.current = bridge
  const { settings, setSettings, status } = bridge
  const wire = useMemo<WireState>(() => ({ on: settings.enabled, status, url: settings.url, token: Boolean(settings.token) }), [settings.enabled, settings.url, settings.token, status])
  /** The latest wire and bridge settings, for key handlers and `apply` ahead of the render. */
  const wireRef = useRef(wire)
  wireRef.current = wire
  const settingsRef = useRef(settings)
  settingsRef.current = settings

  /* ------------------------------------------------- reports in inbox/ */

  const { reports, current: reportsNow, answer, putBack } = useReports(bridge.inbox, bridge.dismissInbox)
  const inbox = useMemo(() => inboxLines(doc, reports), [doc, reports])

  /** Puts an answered report back in inbox/, and says so when this browser will not keep it. */
  const unanswer = useCallback(
    (report: Report) => {
      if (!putBack(report)) send({ type: 'say', say: { text: 'not saved: this browser refused the write. export now', code: 1, keep: true } })
    },
    [putBack, send],
  )
  // Undone, its words are no longer on the board, so it waits in inbox/ again; redone, it is applied again and leaves (as `apply` does, only once the board that holds it is saved).
  crossed.current = (report, way) => {
    if (way === 'undo') unanswer(report)
    else if (!holdSave && write(history.ref.current)) answer(report)
  }

  /** The say `wire on` put up (`bridge connecting · HOST`): once the bridge has answered, or not, it is brought up to date. */
  const connecting = useRef<Say | null>(null)
  useEffect(() => {
    const was = connecting.current
    if (status === 'connecting' || !was) return
    connecting.current = null
    // Only while nothing newer stands there (the bridge's own `bridge on`, a refusal, your next message).
    if (uiRef.current.say === was) send({ type: 'say', say: { text: wireLine(wireRef.current), code: 0 } })
  }, [status, send])

  /* ------------------------------------------------------------- settle */

  // Whatever points at a row or a report that went (deleted, undone, answered in another tab, another writer) is dropped.
  useEffect(() => {
    const { sheet } = uiRef.current
    const keys = reports.map((r) => r.key)
    // Its sheet is open and it was answered elsewhere: the sheet closes, and says why.
    const gone = sheet?.kind === 'report' && sheet.report !== undefined && !keys.includes(sheet.report)
    send({ type: 'settle', doc, reports: keys })
    if (gone) send({ type: 'say', say: { text: REPORT_GONE, code: 0 } })
  }, [doc, reports, send])
  // A clock on a task that is no longer there has nothing to run for: stopped, nothing booked.
  useEffect(() => {
    if (session && !byId(doc, session.id)) setSession(null)
  }, [doc, session, setSession])

  /* ------------------------------------------------------------ applying */

  const { commit, undo, redo, replace } = history
  const ctx = useCallback(
    (): Ctx => ({ doc: history.ref.current, ui: uiRef.current, today, now: Date.now(), snaps, wire: wireRef.current, clock: clockRef.current, reports: reportsNow, since: () => since.list(history.ref.current) }),
    [history.ref, reportsNow, since, today],
  )

  /** Puts a doc on the undo stack (`report`: the one it applied); true when it changed anything. */
  const put = useCallback(
    (next: Doc | undefined, report?: Report): boolean => {
      if (!next || next === history.ref.current) return false
      commit(next, undefined, undefined, report)
      return true
    },
    [commit, history.ref],
  )

  /**
   * A doc that replaces the board (an import, a snapshot restore): a running
   * clock is booked to the outgoing board as its own step and stopped (it
   * never carries on against a stranger with the same id, and undo brings
   * yours back with the time on it); the outgoing board goes to snapshots
   * first, the swap is one undo step, and whatever pointed into the old board
   * is dropped (the offer made on it too).
   */
  const swap = useCallback(
    (next: Doc | undefined): boolean => {
      if (!next) return false
      if (!holdSave) write(history.ref.current)
      const running = clockRef.current
      if (running) {
        const booked = bookSession(history.ref.current, running, Date.now()).doc
        if (booked !== history.ref.current) commit(booked)
        setSession(null)
      }
      try {
        snapshot(history.ref.current, true)
      } catch {
        /* a snapshot that does not fit is not worth refusing the swap over: undo still puts yours back */
      }
      replace(next)
      send({ type: 'reset' })
      return true
    },
    [commit, history.ref, holdSave, replace, send, setSession, write],
  )

  /** The say after a change: its `undo` takes back that change, while nothing has happened since. */
  const sayWithUndo = useCallback(
    (say: Say, after: Doc): Say => ({
      ...say,
      act: say.act ?? {
        label: 'undo',
        run: () => {
          if (sameDoc(history.ref.current, after)) undo()
          send({ type: 'say', say: null })
        },
      },
    }),
    [history.ref, send, undo],
  )

  const back = useCallback(
    (way: 'undo' | 'redo') => {
      const moved = way === 'undo' ? undo() : redo()
      if (!moved && way === 'undo') send({ type: 'say', say: { text: 'nothing to undo.', code: 1 } })
    },
    [redo, send, undo],
  )

  /** `copied.` only once the browser took it, and only if nothing newer was said while it decided. */
  const copyThenSay = useCallback(
    (text: string, said: Say | null) => {
      const showing = uiRef.current.say
      void copy(text).then((ok) => {
        if (uiRef.current.say === showing) send({ type: 'say', say: ok ? said : NOT_COPIED })
      })
    },
    [send],
  )

  /** `paste` read the clipboard: what it holds goes to paste-tree, through `run` (set below, once it exists). */
  const pasted = useRef<(text: string) => void>(() => {})

  const apply = useCallback(
    (out: Outcome) => {
      if (out.history) back(out.history)
      if (out.paste) readClipboard().then((text) => pasted.current(text), () => send({ type: 'say', say: NO_PASTE }))
      // The board the change is made from, with no undo step of its own: undo of the change comes back to it.
      if (out.booked) amend(out.booked)
      const changed = out.swap ? swap(out.doc) : put(out.doc, out.answered)
      // The clock is kept beside the board and heard by the other tabs at once: the board it runs on, or its time was booked to, is on disk first.
      if (out.clock !== undefined) {
        if (!holdSave) write(history.ref.current)
        setSession(out.clock)
      }
      // Applied: only once the board that holds it is on disk (until then it waits on, and a second apply finds it all already there). Dismissed: at once.
      if (out.answered && (!changed || (!holdSave && write(history.ref.current)))) answer(out.answered)
      out.ui?.forEach(send)
      if (out.wire) {
        setSettings({ ...settingsRef.current, enabled: out.wire === 'on' })
        connecting.current = out.wire === 'on' ? (out.say ?? null) : null
      }
      if (out.offer) uiRef.current.offer?.act?.run()
      if (out.file) {
        if (!holdSave) write(history.ref.current)
        downloadText(out.file.name, out.file.text, 'application/json')
        noteExport(Date.now())
      }
      if (out.pick) pickFile(out.pick)
      if (out.copy != null) {
        copyThenSay(out.copy, out.say ?? null)
        if (out.open) follow(out.open)
        return
      }
      if (out.open) follow(out.open)
      if (out.answered && !changed && out.say) {
        const report = out.answered
        const run = () => {
          send({ type: 'say', say: null })
          unanswer(report)
        }
        send({ type: 'say', say: { ...out.say, act: { label: 'put it back', run } } })
        return
      }
      if (out.say) send({ type: 'say', say: changed ? sayWithUndo(out.say, history.ref.current) : out.say })
    },
    [amend, answer, back, copyThenSay, history.ref, holdSave, put, sayWithUndo, send, setSession, setSettings, swap, unanswer, write],
  )

  /** While rows are marked, a BATCH action from a key, or aimed at a marked row, acts on every marked row. */
  const run = useCallback(
    (id: string, target?: Target) => {
      const c = ctx()
      apply(batches(id, c, target) ? performBatch(id, c, target) : perform(id, c, target))
    },
    [apply, ctx],
  )
  useEffect(() => {
    pasted.current = (text) => run('paste-tree', { text })
  }, [run])

  // Sunday's first open offers the weekly review, once a week. A test runner is never offered it, and a notice already up is not pushed aside.
  useEffect(() => {
    if (navigator.webdriver || uiRef.current.say) return
    try {
      const key = reviewOffer(new Date(), localStorage.getItem(REVIEW_OFFERED_KEY))
      if (!key) return
      localStorage.setItem(REVIEW_OFFERED_KEY, key)
      send({ type: 'say', say: { text: 'sunday. review the week? open', code: 0, act: { label: 'open', run: () => run('review') } } })
    } catch {
      /* storage refused: no offer, no harm */
    }
  }, [run, send])

  /** The reports by the names `inbox/NAME` gives them, for the shell. */
  const waitingIn = useCallback((c: Ctx) => inboxLines(c.doc, c.reports?.() ?? []).flatMap((l) => (l.kind === 'report' ? [{ id: l.id, name: lineName(l) }] : [])), [])

  const exec = useCallback(
    (line: string) => {
      const c = ctx()
      const r: ShellResult = runShell(line, { doc: c.doc, cwd: c.ui.cwd, now: new Date(c.now), waiting: waitingIn(c) })
      // A line that changes the board is done by the registry, exactly as by key or mouse; one that names a marked row, on every marked row (performCall).
      if (r.call) {
        const out = performCall(r.call, c)
        apply(out)
        if (out.doc && r.select != null && !out.ui?.some((e) => e.type === 'cursor')) send({ type: 'cursor', id: r.select })
        return
      }
      const now = history.ref.current
      if (r.cwd !== undefined) send({ type: 'cwd', id: r.cwd, doc: now })
      if (r.select != null) send({ type: 'cursor', id: r.select })
      if (r.open != null) send({ type: 'open', id: r.open })
      const fx = r.effect
      if (fx) {
        if (fx.kind === 'pivot') send({ type: 'face', face: uiRef.current.face === 'board' ? 'tree' : 'board' })
        else if (fx.kind === 'undo' || fx.kind === 'redo') back(fx.kind)
        else if (fx.kind === 'close') send({ type: 'open', id: null })
        else if (fx.kind === 'dusted') send({ type: 'dusted', show: !uiRef.current.dusted })
        else if (fx.kind === 'fold') send({ type: 'fold', id: fx.id, folded: fx.folded })
        else if (fx.kind === 'filter') send({ type: 'line', text: fx.text })
        else if (fx.kind === 'copy') {
          copyThenSay(fx.text, { text: r.text, code: r.code })
          if (fx.open) follow(fx.open)
          return
        }
      }
      if (r.clear || !r.text) {
        if (r.clear) send({ type: 'say', say: null })
        return
      }
      send({ type: 'say', say: { text: r.text, code: r.code } })
    },
    [apply, back, copyThenSay, ctx, history.ref, send, waitingIn],
  )

  /** The prompt line's reading: a command's hint is what the registry would say. */
  const readOf = useCallback((c: Ctx): Reading => readLine(c.ui.line, { doc: c.doc, cwd: c.ui.cwd, now: new Date(c.now), waiting: waitingIn(c), preview: (call) => previewCall(call, c) }), [waitingIn])
  // Read from the latest ui and doc: the line, the folder, the board, the offer (`restore mine`), the marks (a command on a marked row runs on them all), the clip (`put`), the wire (`wire on`), the clock (`clock stop`) and the reports (`open inbox/NAME`) are all it depends on.
  const { line, cwd, offer, marks, clip } = ui
  const reading = useMemo(
    () => readOf({ doc, ui: { ...uiRef.current, line, cwd, offer, marks, clip }, today, now: Date.now(), snaps, wire, clock: session, reports: () => reports, since: () => since.list(doc) }),
    [readOf, since, doc, line, cwd, offer, marks, clip, today, wire, session, reports],
  )
  const read = useCallback(() => readOf(ctx()), [readOf, ctx])

  // VOICE `held-save`.
  const held = useMemo(() => (holdSave ? { text: "not saving: the saved board couldn't be read or set aside. export first", act: { label: 'save over it', run: () => setHoldSave(false) } } : null), [holdSave])
  // One standing thing at a time, the worst: a save that is held comes first.
  const trouble = holdSave ? null : online.stands
  const stands = useMemo(() => {
    if (!trouble) return null
    const { text, act } = STANDING[trouble]
    return { text, act: { label: act, run: () => (act === 'reload' ? window.location.reload() : send({ type: 'sheet', sheet: { kind: 'online' } })) } }
  }, [trouble, send])

  return useMemo(
    () => ({ doc, ui, today, run, exec, send, canUndo: history.canUndo, canRedo: history.canRedo, ctx, snaps, reading, read, held, stands, wire, online, since, inbox }),
    [doc, ui, today, run, exec, send, history.canUndo, history.canRedo, ctx, reading, read, held, stands, wire, online, since, inbox],
  )
}
