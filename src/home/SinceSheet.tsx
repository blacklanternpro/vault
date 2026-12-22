import { useEffect, useMemo, useRef, type KeyboardEvent } from 'react'
import { byFolder, type Change } from '../model/since'
import { typed } from './keys'
import { SHEET_NAME, SheetEmpty, SheetFrame } from './Sheet'
import { changeWords, SAID, SIGN } from './sinceWords'
import { useVault } from './useVault'

/*
 * *While you were out*: what Claude did since Jake last looked, under the
 * folders it was done in. `u` on a line takes that one thing back, `U` all of
 * them as one undo step; one that waits takes `y` or `n`, as in inbox/. Being
 * open is being seen (useSince.ts).
 */

const pad = (n: number) => String(n).padStart(2, '0')
/** `23:12`, with the day before it when that was not today: `21 dec 23:12`. */
function at(ms: number): string {
  const d = new Date(ms)
  const time = `${pad(d.getHours())}:${pad(d.getMinutes())}`
  return d.toDateString() === new Date().toDateString() ? time : `${d.getDate()} ${d.toLocaleString('en', { month: 'short' }).toLowerCase()} ${time}`
}

export function SinceView() {
  const { doc, since, run, send } = useVault()
  const changes = useMemo(() => since.list(doc), [doc, since])
  const box = useRef<HTMLDivElement>(null)
  const { look, looked } = since
  useEffect(look, [look, changes])
  useEffect(() => looked, [looked])
  const now = Date.now()

  /** The line goes with what it was about: focus stays in the list, on the one that takes its place. */
  const act = (id: string, target: { text: string }, line: string) => {
    const lines = () => [...(box.current?.querySelectorAll<HTMLElement>('[data-change]') ?? [])]
    const was = lines().findIndex((l) => l.dataset.change === line)
    run(id, target)
    setTimeout(() => {
      const left = lines()
      ;(left[Math.min(Math.max(was, 0), left.length - 1)] ?? box.current?.closest<HTMLElement>('aside'))?.focus()
    })
  }
  const open = (c: Change) => {
    if (c.act.do === 'ask' || c.act.do === 'proposal') {
      send({ type: 'sheet', sheet: null })
      send({ type: 'face', face: 'tree' })
      send({ type: 'draft', id: c.act.do === 'ask' ? c.act.ask.id : c.act.proposal.id })
    } else if (c.node !== null) send({ type: 'open', id: c.node })
  }
  const answer = (c: Change, yes: boolean) => {
    if (c.act.do === 'ask' || c.act.do === 'proposal') act(yes ? 'take' : 'drop', { text: c.act.do === 'ask' ? c.act.ask.id : c.act.proposal.id }, c.id)
  }
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return
    const key = typed(e)
    const id = (e.target as HTMLElement).closest<HTMLElement>('[data-line]')?.dataset.line
    const c = changes.find((x) => x.id === id)
    if (key === 'U') act('take-back-all', { text: '' }, '')
    else if (c && key === 'u') act('take-back', { text: c.id }, c.id)
    else if (c?.kind === 'waiting' && (key === 'y' || key === 'n')) answer(c, key === 'y')
    else return
    e.preventDefault()
    e.stopPropagation()
  }
  const landed = changes.filter((c) => c.kind !== 'waiting').length

  return (
    <SheetFrame kind="since" name={SHEET_NAME.since} title={SHEET_NAME.since}>
      <div ref={box} onKeyDown={onKey}>
        {!changes.length && <SheetEmpty />}
        {byFolder(changes).map((g) => (
          <section className="sh-section" key={g.folder} aria-label={g.folder}>
            <h3 className="sh-sub">
              {g.folder}/ <span className="sh-count">{g.changes.length}</span>
            </h3>
            {g.changes.map((c) => {
              const words = changeWords(c, now)
              return (
                <div className="sh-pair" key={c.id} data-line={c.id}>
                  <button type="button" className="sh-row" data-row="1" data-change={c.id} data-testid={`since-${c.kind}`} title={words} onClick={() => open(c)}>
                    <span className="sh-sign" role="img" aria-label={SAID[c.kind]}>
                      {SIGN[c.kind]}
                    </span>
                    <span className="sh-label">{words}</span>
                    {c.at > 0 && <span className="sh-value">{at(c.at)}</span>}
                  </button>
                  {c.kind === 'waiting' ? (
                    <>
                      <button type="button" className="sh-dust" aria-label={`Take it: ${words}`} onClick={() => answer(c, true)}>
                        take it
                      </button>
                      <button type="button" className="sh-dust" aria-label={`Leave it: ${words}`} onClick={() => answer(c, false)}>
                        leave it
                      </button>
                    </>
                  ) : (
                    <button type="button" className="sh-dust" aria-label={`Take back: ${words}`} onClick={() => act('take-back', { text: c.id }, c.id)}>
                      take back
                    </button>
                  )}
                </div>
              )
            })}
          </section>
        ))}
        {landed > 0 && (
          <button type="button" className="sh-apply" data-row="1" onClick={() => act('take-back-all', { text: '' }, '')}>
            {`take back all ${landed}`}
          </button>
        )}
      </div>
    </SheetFrame>
  )
}
