import { BridgeAuthError, type PullResult, type PushResult } from '../model/bridge'
import { highId } from '../model/doc'
import { moveIds, sameDoc, type MergeResult, type Side } from '../model/merge'
import { agreedAcross, agreedMoved, asOurs, planSync, pushLanded, type Agreed, type Theirs } from '../model/sync'
import type { Doc } from '../model/types'

/*
 * One contact with the agent bridge, done: pull, decide (../model/sync.ts),
 * then push, take or merge. Kept out of the React hook so it can be tested
 * against a fake bridge without a browser.
 *
 * Contacts run one at a time: a poll and a debounced push never race each
 * other into a needless 409. A refusal (409) comes back round as "both
 * changed" and merges again, at most MAX_ROUNDS times per contact; past that
 * the board stays as it is on screen and the next contact tries again.
 *
 * With two other sides (the online board and the PC helper) there is one of
 * these for each, and the browser is where they meet. An id has to name one
 * task in all three places, so the online board's ids stand: a new row the
 * helper gave the same id moves (`keepIds: 'mine'`), and when the online merge
 * moves a row of ours the helper's side is told (`across`). Until a push has
 * carried that to the helper, its copy is read through the move (sync.ts
 * `asOurs`). The two never run at once: whoever makes them sees to that.
 */

export type Transport = {
  /** `GET /health`: there at all, keeping every field we write, and taking our token? Optional (a bare transport just pulls). */
  health?: () => Promise<{ up: boolean; authorized: boolean; old?: boolean; refused?: boolean }>
  pull: () => Promise<PullResult>
  push: (doc: Doc, base: number) => Promise<PushResult>
}

/**
 * How an outside copy came in. `before` is the board the person had, for
 * "restore mine"; `rev` the bridge's rev it came from. `unsaved`: the board
 * replaced was the never-saved sample, so there is nothing of theirs to restore.
 */
export type Adoption =
  | { kind: 'take'; before: Doc; rev: number; changes?: number; unsaved?: boolean }
  | { kind: 'merge'; before: Doc; rev: number; theirs: Doc; result: MergeResult }

/** `old`: the helper is on an older board format; `refused`: it does not let this page's address in. Either way nothing was pulled or pushed. */
export type Outcome = 'online' | 'offline' | 'auth' | 'old' | 'refused'

export type SyncDeps = {
  transport: Transport
  /** The board on screen now. */
  mine: () => Doc
  /** True while this browser has never saved a board of its own (the sample). */
  mineUnsaved: () => boolean
  /** Whose new row moves when both sides gave one id to two: mine unless this says 'mine' stay. */
  keepIds?: () => Side
  /** The last doc both sides had, from storage; null when there is none. */
  agreed: Agreed | null
  /**
   * Re-reads the stored base at the start of each contact: another tab may
   * have agreed on something newer since (each tab keeps its own in memory).
   * The one agreed on later (`at`) wins.
   */
  loadAgreed?: () => Agreed | null
  saveAgreed: (agreed: Agreed) => void
  /** Show `next` instead of what is on screen. Called only when it differs. False when it was not shown (the bridge was turned off meanwhile): then nothing was agreed. */
  adopt: (next: Doc, how: Adoption) => boolean | void
}

const MAX_ROUNDS = 4

/**
 * The agreed doc, its id counter no further than the one on screen. A counter
 * of theirs that is ahead never reaches the screen by itself, and remembered
 * as agreed it would hide that the ids up to it are spent: a new row here
 * would take one an agent still holds.
 */
function countedNoFurther(doc: Doc, mine: number): Doc {
  if (highId(doc) <= mine) return doc
  return Object.freeze({ ...doc, seq: Math.max(mine, highId({ ...doc, seq: 0 })) })
}

export function createBridgeSync(deps: SyncDeps) {
  let agreed = deps.agreed
  let running: Promise<Outcome> | null = null
  let queued: Promise<Outcome> | null = null
  /**
   * A push whose answer never came (timeout, sleep): it may have landed. If
   * the next pull holds exactly it, it did, and it becomes the agreed base;
   * otherwise later edits would merge against an old base and come back
   * doubled (renumbered tasks, suffixed notes, time counted twice).
   * `since`: what another side's copies have done to our ids meanwhile.
   */
  let unanswered: { doc: Doc; base: number; since: ((a: Agreed) => Agreed)[] } | null = null

  const agree = (next: Agreed) => {
    if (agreed && agreed.rev === next.rev && agreed.doc === next.doc && agreed.moved === next.moved) return
    // A move the other side has now been told of is over: only a caller that says so keeps it.
    agreed = { rev: next.rev, doc: countedNoFurther(next.doc, highId(deps.mine())), at: Date.now(), ...(next.moved?.size && { moved: next.moved }) }
    deps.saveAgreed(agreed)
  }

  /** After a push: ok → agreed on what was pushed; refused → their copy for the next round; else the outcome. */
  async function push(doc: Doc, base: number): Promise<Theirs | Outcome> {
    unanswered = { doc, base, since: [] }
    const r = await deps.transport.push(doc, base)
    if (r.ok || r.conflict) unanswered = null
    if (r.ok) {
      // A legacy bridge without `rev` in its answer: -1 makes the next contact compare by content.
      agree({ rev: r.rev ?? -1, doc })
      return 'online'
    }
    if (r.conflict) return { doc: r.doc, rev: r.rev }
    return r.auth ? 'auth' : 'offline'
  }

  async function once(): Promise<Outcome> {
    if (deps.transport.health) {
      const h = await deps.transport.health()
      if (!h.up) return 'offline'
      if (h.refused) return 'refused'
      if (h.old) return 'old'
      if (!h.authorized) return 'auth'
    }
    let theirs: Theirs
    try {
      theirs = await deps.transport.pull()
    } catch (err) {
      return err instanceof BridgeAuthError ? 'auth' : 'offline'
    }
    const stored = deps.loadAgreed?.()
    if (stored && (!agreed || (stored.at ?? 0) > (agreed.at ?? 0))) agreed = stored
    if (unanswered) {
      const { doc, base, since } = unanswered
      const landed = (rev: number) => agree(since.reduce((a, move) => move(a), { rev, doc } as Agreed))
      if (sameDoc(theirs.doc, doc)) landed(theirs.rev)
      else if (agreed && pushLanded(agreed.doc, doc, theirs.doc)) landed(base + 1)
      unanswered = null
    }
    for (let round = 0; round < MAX_ROUNDS; round++) {
      const mine = deps.mine()
      const pending = agreed?.moved
      if (pending) theirs = { ...theirs, doc: asOurs(theirs.doc, agreed, highId(mine)) }
      const plan = planSync(agreed, mine, theirs, { mineUnsaved: deps.mineUnsaved(), keepIds: deps.keepIds?.() })
      let next: Theirs | Outcome
      if (plan.act === 'none') {
        if (!pending) {
          if (plan.agreed) agree(plan.agreed)
          return 'online'
        }
        // The same board under other ids: theirs still has to hear of them.
        next = await push(mine, theirs.rev)
      } else if (plan.act === 'take') {
        const unsaved = !agreed && deps.mineUnsaved()
        // Shown first, agreed after: agreed on a copy that never reached the board, the next contact would push the old board over it.
        const shown = sameDoc(plan.doc, mine) || deps.adopt(plan.doc, { kind: 'take', before: mine, rev: plan.rev, changes: plan.changes, ...(unsaved ? { unsaved } : {}) })
        if (shown === false) return 'offline'
        // Their own counter, not the one on screen (`plan.doc` carries that): ids up to ours are not spent over there.
        agree({ rev: plan.rev, doc: theirs.doc, moved: pending })
        if (!pending) return 'online'
        next = await push(plan.doc, plan.rev)
      } else if (plan.act === 'push') {
        next = await push(plan.doc, plan.base)
      } else {
        const shown = sameDoc(plan.doc, mine) || deps.adopt(plan.doc, { kind: 'merge', before: mine, rev: theirs.rev, theirs: theirs.doc, result: plan.result })
        if (shown === false) return 'offline'
        // Their copy is now the common ancestor of what is on screen and of whatever they write next.
        const { theirsRemapped } = plan.result
        const now = { rev: theirs.rev, doc: moveIds(theirs.doc, theirsRemapped), moved: pending }
        agree(theirsRemapped.size ? agreedMoved({ ...now, doc: theirs.doc }, theirsRemapped) : now)
        if (!agreed?.moved && sameDoc(plan.doc, theirs.doc)) return 'online'
        next = await push(plan.doc, theirs.rev)
      }
      if (typeof next === 'string') return next
      theirs = next
    }
    return 'online'
  }

  /** One contact. A call while one is running waits for it and then makes one more (calls in the meantime share it). */
  function run(): Promise<Outcome> {
    if (!running) {
      running = once().finally(() => {
        running = null
      })
      return running
    }
    if (!queued) {
      queued = running.then(() => {
        queued = null
        return run()
      })
    }
    return queued
  }

  return {
    run,
    agreed: () => agreed,
    /** Both sides have this now, however it came about (a first connection, a kept copy put back online, a move). Between contacts only. */
    agreeOn: (next: Agreed) => {
      agree(next)
    },
    /**
     * Another side's copy is about to be shown: what was agreed here, as it reads
     * afterwards (sync.ts `agreedAcross`), to be given to `agreeOn` once it is.
     */
    across: (before: Doc, next: Doc, moved?: ReadonlyMap<number, number>): Agreed | null => {
      unanswered?.since.push((a) => agreedAcross(a, before, next, moved))
      return agreed && agreedAcross(agreed, before, next, moved)
    },
  }
}
