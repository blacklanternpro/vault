import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { BridgeAuthError, readBridgeBase, writeBridgeBase } from '../model/bridge'
import { sanitizeDoc } from '../model/doc'
import { countChanges, sameDoc } from '../model/merge'
import {
  ONLINE_BASE_KEY,
  ONLINE_KEY,
  OnlineError,
  onlineSignIn,
  onlineSignOut,
  pullOnline,
  pushOnline,
  readOnlineSettings,
  restoreOnline,
  writeOnlineSettings,
  type OnlineBoard,
  type OnlineCopy,
  type OnlineSettings,
  type OnlineTrouble,
} from '../model/online'
import { onDisk, snapshot } from '../model/store'
import { adoptMessage } from '../model/sync'
import type { Doc } from '../model/types'
import { createBridgeSync, type Adoption } from './bridgeSync'
import { aloneInTabs, type Turn } from './turns'
import { localSavedAt, type AdoptHow } from './useBridge'

/*
 * Keeps this browser's board and the online one in step, with the PC helper's
 * own engine (bridgeSync.ts) over another transport. A contact is a pull, then
 * a push, a take or a three-way merge. They happen on opening, on coming back
 * to the tab, every PULL_MS while it is in view, and PUSH_MS after a change.
 *
 * With both this and the PC helper on, the browser is where the two meet and
 * the online board wins: its ids stand (`across`, `keepIds`), it goes first,
 * and the two take turns (turns.ts). The helper needs no way online itself.
 *
 * Being offline is ordinary: changes wait in this browser and merge on the way
 * back. Whatever is wrong online (`status`) is said once, in words, and never
 * stops work here.
 *
 * The first contact of a browser with no agreed copy never merges and never
 * guesses. It asks (`choice`): put this board online, or take the online one.
 * The one not taken goes to snapshots. The untouched sample is never put
 * online.
 */

export type OnlineStatus = 'off' | 'connecting' | 'on' | 'choose' | Exclude<OnlineTrouble, 'copy'>

/** The first connection's question. `sample`: this browser has nothing of its own yet. `moved`: the online board changed since it was last asked. */
export type Choice = { mine: { rows: number; at: number; sample: boolean }; theirs: { rows: number; at: number }; moved: boolean }

export type Online = {
  on: boolean
  status: OnlineStatus
  /** The trouble that waits for Jake, from when it is found until it is cured: one at a time. */
  stands: Standing | null
  /** When this browser and the online board last had the same new thing; null for never. */
  savedAt: number | null
  /** With `lost` and `damaged`: the newest copy kept. */
  newest: OnlineCopy | null
  choice: Choice | null
  /** How many rows and notes here have not reached the online board. Counted when asked. */
  waiting: () => number
  /** True once this browser has an agreed copy: from then on it syncs without asking. */
  known: () => boolean
  /** Signs in and connects. Resolves to how long new sign-ins are locked, in seconds (0: just wrong), or null for in. Rejects with an OnlineError. */
  signIn: (passphrase: string) => Promise<number | null>
  /** Connects a browser whose sign-in still stands. */
  connect: () => void
  signOut: () => Promise<void>
  /** Answers `choice`. `put` also starts an empty board online when this browser holds only the sample. */
  put: () => Promise<void>
  take: () => Promise<void>
  /** A lost or damaged board: this browser's own goes back online, on top of the newest copy kept. */
  repair: () => Promise<boolean>
  /** Puts a kept copy back online and takes it here; this board goes to snapshots first. */
  restore: (id: string) => Promise<boolean>
  syncNow: () => Promise<void>
}

type Action = { label: string; run: () => void }

type Options = {
  doc: Doc
  live: { readonly current: Doc }
  /** Shows a doc that came from online. `whole`: another board altogether, so nothing that pointed into the old one may stay. Returns the board undo goes back to, if there is one. */
  adopt: (doc: Doc, how: AdoptHow & { whole?: true }) => Doc | void
  /** Puts the board on screen on disk now; false when it is not there after all (see useBridge). */
  saved: () => boolean
  redo: () => void
  /** `notice`: about the board's data, to be answered. */
  notify: (text: string, action?: Action, notice?: boolean) => void
  retract: () => void
  /** Opens the sheet that deals with it. */
  look: (what: 'online' | 'snapshots') => void
  /** A contact that brought something in is over. */
  settled: () => void
  /** Never at the same time as the PC helper's contacts. */
  turn: Turn
}

export const PULL_MS = 30_000
export const PUSH_MS = 2000
/** Another tab was in touch this recently: its pull will do for this one, which hears of it through storage. */
const SHARED_MS = 25_000
/** `focus` and `visibilitychange` come together. */
const TWICE_MS = 1500
const LAST_KEY = 'vault:online-at'

const HERE = globalThis.location?.origin ?? ''
const EMPTY: Doc = sanitizeDoc({ nodes: [], notes: [], events: [] })
const alone = aloneInTabs('vault:online')
const inView = () => document.visibilityState !== 'hidden'
const isBlank = (doc: Doc) => doc.nodes.length === 0 && doc.notes.length === 0

/**
 * What does not pass by itself: Jake has to do something, so it stands on the
 * prompt line until it is cured, whatever happens meanwhile (`stands`). `act` is
 * the word to press. VOICE `online-stands`.
 */
export const STANDING = {
  lost: { text: 'the online board is missing. yours is safe here', act: 'look' },
  damaged: { text: 'the online board is damaged. yours is safe here', act: 'look' },
  auth: { text: 'online: this sign-in has ended. sign in again to sync', act: 'sign in' },
  'old-page': { text: 'this page is older than the online board. reload it', act: 'reload' },
  big: { text: 'too big to go online: over 4 MB. working locally', act: 'look' },
} as const satisfies Partial<Record<OnlineStatus, { text: string; act: string }>>
export type Standing = keyof typeof STANDING
const isStanding = (s: OnlineStatus): s is Standing => s in STANDING
/** Only these say it is over. With no answer (offline, starting up) it is still so, as far as anyone knows. */
const CURED: readonly OnlineStatus[] = ['on', 'off', 'choose', 'not-set-up']

/** What passes by itself is said once. VOICE `online-trouble`. */
const PASSING: Partial<Record<OnlineStatus, string>> = {
  'new-page': 'this page is newer than the online board. working locally, trying again',
  offline: 'offline · working locally',
  away: "the online board isn't answering. working locally",
  'not-set-up': 'no online board is set up for this site. working locally',
}

function lastContact(): number {
  try {
    return Number(localStorage.getItem(LAST_KEY)) || 0
  } catch {
    return 0
  }
}

type State = Pick<Online, 'status' | 'stands' | 'savedAt' | 'newest' | 'choice'>
type Engine = ReturnType<typeof createBridgeSync>

export function useOnline(options: Options): Online {
  const { doc } = options
  const [settings, setSettingsState] = useState<OnlineSettings>(readOnlineSettings)
  const [state, setState] = useState<State>({ status: settings.on ? 'connecting' : 'off', stands: null, savedAt: null, newest: null, choice: null })
  /** The latest options, for work that outlives a render. */
  const opt = useRef(options)
  opt.current = options
  const engineRef = useRef<Engine | null>(null)
  /** What the last answer said of itself. */
  const last = useRef({ trouble: null as OnlineError | null, restored: 0 })
  /** The online board the question was asked about. */
  const asked = useRef<OnlineBoard | null>(null)
  /** One contact, and the steps of it that a thing asked for by hand ends with; the running connection's own. */
  const contactRef = useRef<(() => Promise<void>) | null>(null)
  const firstRef = useRef<(moved?: boolean) => Promise<void>>(async () => {})
  const settleRef = useRef<(now: OnlineStatus, more?: Partial<State>) => void>(() => {})
  const failedRef = useRef<() => void>(() => {})
  const status = useRef<OnlineStatus>(state.status)
  /** Each adopted board → the one it replaced, by their `nodes`: an undo that steps back across it is told (as in useBridge). */
  const crossings = useRef(new WeakMap<Doc['nodes'], Doc['nodes']>())
  const noticeOn = useRef<Doc | null>(null)
  const prevDoc = useRef(doc)

  const mine = useCallback(() => opt.current.live.current, [])
  const base = useCallback(() => engineRef.current?.agreed() ?? readBridgeBase(HERE, ONLINE_BASE_KEY), [])

  const show = useCallback((next: Partial<State> & { status: OnlineStatus }) => {
    status.current = next.status
    setState((s) => {
      const stands = isStanding(next.status) ? next.status : CURED.includes(next.status) ? null : s.stands
      const to = { newest: null, choice: null, ...next, stands, savedAt: next.savedAt ?? s.savedAt }
      return s.status === to.status && s.stands === to.stands && s.savedAt === to.savedAt && s.newest?.id === to.newest?.id && s.choice === to.choice ? s : to
    })
  }, [])

  const setSettings = useCallback((on: boolean) => {
    const next = { on, at: Date.now() }
    writeOnlineSettings(next)
    setSettingsState(next)
  }, [])

  // Another tab signed in, or out.
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === ONLINE_KEY || e.key === null) setSettingsState(readOnlineSettings())
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])

  /** One call, with what it says kept for the words. */
  const call = useCallback(async <T,>(job: () => Promise<T>): Promise<T> => {
    try {
      last.current.trouble = null
      return await job()
    } catch (err) {
      last.current.trouble = err instanceof OnlineError ? err : new OnlineError('away')
      throw err
    }
  }, [])

  useEffect(() => {
    if (!settings.on) {
      engineRef.current = null
      show({ status: 'off' })
      return
    }
    let stopped = false
    /** A sign-in that ended: nothing is asked again until somebody signs in (a new `settings.at`). */
    let halted = false
    /** The last thing said about it, so each is said once. */
    let told: OnlineStatus | null = null
    let pending: { text: string; look: boolean; on: Doc } | null = null
    show({ status: 'connecting' })

    const adopt = (next: Doc, how: Adoption): boolean => {
      if (stopped) return false
      const restored = last.current.restored > (engine.agreed()?.rev ?? 0)
      const conflicts = how.kind === 'merge' ? how.result.conflicts : []
      const remapped = how.kind === 'merge' && how.result.remapped.size ? how.result.remapped : undefined
      const before = opt.current.adopt(next, { undoable: true, ...(remapped && { remapped }) }) ?? how.before
      const kept = snapshot(before, restored || conflicts.length > 0)
      if (how.kind === 'merge' && conflicts.some((c) => c.kept === 'mine')) snapshot(how.theirs, true)
      crossings.current.set(next.nodes, before.nodes)
      const at = mine()
      if (restored) pending = { text: `the online board went back to an earlier copy${kept ? '. yours is in snapshots' : ''}`, look: kept, on: at }
      // Only what lost, or came back, is worth words: the rest is on the board to see, and one undo away.
      else if (how.kind === 'merge' && conflicts.length) pending = { text: adoptMessage({ kind: 'merge', rev: how.rev, doc: next, result: how.result }, 'the online board'), look: conflicts.some((c) => c.kept === 'mine'), on: at }
      adopted = true
      return true
    }
    let adopted = false

    const engine = createBridgeSync({
      transport: {
        pull: async () => {
          try {
            const board = await call(() => pullOnline(engine.agreed()?.rev))
            last.current.restored = board.restored
            return board
          } catch (err) {
            throw last.current.trouble?.kind === 'auth' ? new BridgeAuthError('online') : err
          }
        },
        push: async (d, at) => {
          try {
            const r = await call(() => pushOnline(d, at))
            if (!r.ok && r.board) last.current.restored = r.board.restored
            return r
          } catch {
            const auth = last.current.trouble?.kind === 'auth'
            return { ok: false, conflict: false, error: 'online', ...(auth && { auth: true as const }) }
          }
        },
      },
      mine,
      mineUnsaved: () => localSavedAt() === 0,
      agreed: readBridgeBase(HERE, ONLINE_BASE_KEY),
      loadAgreed: () => {
        const stored = readBridgeBase(HERE, ONLINE_BASE_KEY)
        if (!stored || (stored.at ?? 0) <= (engine.agreed()?.at ?? 0)) return null
        // Agreed by another tab for the board it saved: until that one is on screen here, ours would read as an edit against it.
        const disk = onDisk()
        return disk && !sameDoc(disk, mine()) ? null : stored
      },
      saveAgreed: (a) => {
        if (opt.current.saved()) writeBridgeBase(HERE, a, ONLINE_BASE_KEY)
      },
      adopt,
    })
    engineRef.current = engine

    const tell = (now: OnlineStatus) => {
      if (told === now) return
      const was = told
      told = now
      const text = PASSING[now]
      if (text) opt.current.notify(text)
      // Back again after words that said otherwise; the first time there is nothing to say.
      else if (now === 'on' && was && was !== 'choose') opt.current.notify('online again')
    }

    const settle = (now: OnlineStatus, more: Partial<State> = {}) => {
      halted = now === 'auth'
      show({ status: now, savedAt: engine.agreed()?.at ?? null, ...more })
      tell(now)
    }
    const failed = () => {
      const t = last.current.trouble
      const kind = t?.kind ?? 'away'
      settle(kind === 'copy' ? 'away' : kind, { newest: t?.newest ?? null })
    }

    /** No agreed copy: the same board on both sides needs no question, anything else does. */
    const first = async (moved = false) => {
      let theirs: OnlineBoard
      try {
        theirs = await call(() => pullOnline())
      } catch {
        if (!stopped) failed()
        return
      }
      if (stopped) return
      const here = mine()
      if (theirs.rev > 0 && localSavedAt() > 0 && sameDoc(here, theirs.doc)) {
        engine.agreeOn({ rev: theirs.rev, doc: theirs.doc })
        return settle('on')
      }
      const before = asked.current
      asked.current = theirs
      const sample = localSavedAt() === 0
      settle('choose', {
        choice: {
          mine: { rows: here.nodes.length, at: localSavedAt(), sample },
          theirs: { rows: isBlank(theirs.doc) ? 0 : theirs.doc.nodes.length, at: theirs.savedAt },
          moved: moved || (before !== null && status.current === 'choose' && before.rev !== theirs.rev),
        },
      })
    }

    const contact = () =>
      opt.current.turn(() =>
        alone(async () => {
          if (stopped || halted) return
          try {
            localStorage.setItem(LAST_KEY, String(Date.now()))
          } catch {
            /* the tabs do not hear of each other: each pulls for itself */
          }
          if (!engine.agreed()) return first()
          const outcome = await engine.run()
          if (stopped) return
          if (outcome === 'online') settle('on')
          else failed()
          if (adopted) opt.current.settled()
          adopted = false
          if (pending) {
            const { text, look, on } = pending
            pending = null
            const act = look ? { label: 'look', run: () => opt.current.look('snapshots') } : undefined
            noticeOn.current = act && mine() === on ? on : null
            opt.current.notify(text, noticeOn.current ? act : undefined, noticeOn.current !== null)
          }
        }),
      )
    contactRef.current = contact
    firstRef.current = first
    settleRef.current = settle
    failedRef.current = failed

    let at = Date.now()
    const soon = () => {
      if (!inView() || Date.now() - at < TWICE_MS) return
      at = Date.now()
      void contact()
    }
    const changed = () => {
      const agreed = engine.agreed()
      return agreed !== null && !sameDoc(mine(), agreed.doc)
    }
    const onVisibility = () => {
      if (inView()) soon()
      // Leaving: what is here goes now, while the page still may.
      else if (status.current === 'on' && changed()) void contact()
    }
    const tick = () => {
      if (!inView() || (Date.now() - lastContact() < SHARED_MS && !changed())) return
      void contact()
    }
    void contact()
    const timer = window.setInterval(tick, PULL_MS)
    window.addEventListener('focus', soon)
    window.addEventListener('online', soon)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      stopped = true
      contactRef.current = null
      engineRef.current = null
      asked.current = null
      window.clearInterval(timer)
      window.removeEventListener('focus', soon)
      window.removeEventListener('online', soon)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [settings, call, mine, show])

  // Every change of board: an undo that steps back over what came in is named; a notice made on another board is taken down.
  useEffect(() => {
    const prev = prevDoc.current
    prevDoc.current = doc
    if (prev === doc) return
    if (crossings.current.get(prev.nodes) === doc.nodes) {
      snapshot(prev, true)
      noticeOn.current = doc
      opt.current.notify('undid what came from online', { label: 'redo', run: () => mine() === doc && opt.current.redo() }, true)
      return
    }
    if (noticeOn.current && doc !== noticeOn.current) {
      noticeOn.current = null
      opt.current.retract()
    }
  }, [doc, mine])

  // A change here goes online after a pause. One that came from there, or that another tab has sent already, does not.
  useEffect(() => {
    if (!settings.on) return
    const t = window.setTimeout(() => {
      const agreed = base()
      if (agreed && status.current !== 'offline' && !sameDoc(mine(), agreed.doc)) void contactRef.current?.()
    }, PUSH_MS)
    return () => window.clearTimeout(t)
  }, [doc, settings.on, base, mine])

  /* ---------------------------------------------------------- what is asked */

  const api = useMemo(() => {
    const syncNow = async () => {
      await contactRef.current?.()
    }
    /** Something asked for by hand, alone, over the engine that is running. False when it did not work; the state then says why. */
    const byHand = (job: (engine: Engine) => Promise<void>) =>
      opt.current.turn(() =>
        alone(async () => {
          const engine = engineRef.current
          if (!engine) return false
          try {
            await job(engine)
            return true
          } catch {
            failedRef.current()
            return false
          }
        }),
      )
    const words = (rows: number) => `${rows} ${rows === 1 ? 'row' : 'rows'}`

    return {
      syncNow,
      waiting: () => {
        const agreed = base()
        return agreed ? countChanges(sanitizeDoc(agreed.doc), sanitizeDoc(mine())) : 0
      },
      known: () => base() !== null,
      signIn: async (passphrase: string) => {
        const r = await onlineSignIn(passphrase)
        if (!r.ok) return r.lockedFor
        setSettings(true)
        return null
      },
      connect: () => setSettings(true),
      signOut: async () => {
        // What has not gone yet goes first, if it can.
        if (status.current === 'on') await syncNow()
        try {
          await onlineSignOut()
        } catch {
          /* no answer: off here all the same, and the sign-in can be ended from another device */
        }
        setSettings(false)
        opt.current.notify('signed out. this browser keeps its board')
      },
      put: async () => {
        await byHand(async (engine) => {
          const theirs = asked.current
          if (!theirs) return
          const sample = localSavedAt() === 0
          // The sample is nobody's work: all it can start is an empty board.
          if (sample && !isBlank(theirs.doc)) return
          const board = sample ? EMPTY : mine()
          const r = await call(() => pushOnline(board, theirs.rev))
          if (!r.ok) return firstRef.current(true)
          if (!isBlank(theirs.doc)) snapshot(theirs.doc, true)
          if (sample) opt.current.adopt(EMPTY, { undoable: false, whole: true })
          engine.agreeOn({ rev: r.rev ?? theirs.rev + 1, doc: board })
          settleRef.current('on')
          opt.current.notify(sample ? 'an empty board is online' : `this board is online · ${words(board.nodes.length)}`)
        })
      },
      take: async () => {
        await byHand(async (engine) => {
          // As it is now, not as it was when it was asked about.
          const theirs = await call(() => pullOnline())
          if (isBlank(theirs.doc)) return firstRef.current(true)
          const kept = localSavedAt() > 0 && snapshot(mine(), true)
          opt.current.adopt(theirs.doc, { undoable: false, whole: true })
          engine.agreeOn({ rev: theirs.rev, doc: theirs.doc })
          settleRef.current('on')
          opt.current.notify(`took the online board · ${words(theirs.doc.nodes.length)}${kept ? '. yours is in snapshots' : ''}`)
        })
      },
      repair: async () => {
        const ok = await byHand(async (engine) => {
          const agreed = engine.agreed()
          if (!agreed) return
          const newest = last.current.trouble?.newest ?? null
          if (!newest) {
            // Nothing was kept. With no file there either, this board starts it again; a damaged one is not written over blind.
            if (last.current.trouble?.kind === 'lost') engine.agreeOn({ rev: 0, doc: EMPTY })
            return
          }
          // The kept copy goes back first, and counts as what both had: so what this browser has beyond it reads as new, not as deleted.
          const board = await call(() => restoreOnline(newest.id, agreed.rev))
          engine.agreeOn({ rev: board.rev, doc: board.doc })
        })
        await syncNow()
        if (!ok || status.current !== 'on') return false
        opt.current.notify(`this board is back online · ${words(mine().nodes.length)}`)
        return true
      },
      restore: async (id: string) => {
        if (status.current === 'on') await syncNow()
        const ok = await byHand(async (engine) => {
          snapshot(mine(), true)
          await call(() => restoreOnline(id, engine.agreed()?.rev))
        })
        await syncNow()
        return ok && status.current !== 'away' && status.current !== 'offline'
      },
    }
  }, [base, call, mine, setSettings])

  return useMemo(() => ({ on: settings.on, ...state, ...api }), [settings.on, state, api])
}
