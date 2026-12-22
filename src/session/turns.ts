/*
 * Taking turns. The online board and the PC helper are both merged into the
 * board on screen, and a merge may give rows new ids, so one of them never
 * starts while the other is half way through. Two tabs of one browser take
 * turns online the same way, so they never race each other into a refusal.
 */

export type Turn = <T>(job: () => Promise<T>) => Promise<T>

/** Jobs given to one `Turn` run one at a time, in the order they came. */
export function createTurns(): Turn {
  let last: Promise<unknown> = Promise.resolve()
  return (job) => {
    const run = last.then(job, job)
    last = run.catch(() => {})
    return run
  }
}

/** No longer than this: a tab the phone has put to sleep may never give its turn back. */
const WAIT_MS = 20_000

/** Runs `job` while no other tab runs one under `name`. Where the browser has no locks, or the wait is too long, it just runs: the server still refuses a stale save. */
export const aloneInTabs =
  (name: string): Turn =>
  async (job) => {
    const locks = typeof navigator === 'undefined' ? undefined : (navigator.locks as LockManager | undefined)
    if (!locks) return job()
    let ran = false
    try {
      return await (locks.request(name, { signal: AbortSignal.timeout(WAIT_MS) }, () => {
        ran = true
        return job()
      }) as ReturnType<typeof job>)
    } catch (err) {
      if (ran) throw err
      return job()
    }
  }
