import { FIELD_WORD, type Ask, type Proposal } from '../model/verbs'
import { rowsOf, valueWord, type Item } from './waiting'
import type { Acts } from './Row'

/*
 * What waits in inbox/ for a yes, drawn as a draft is: a head line with `y` and
 * `n` on hover or focus (a click puts the keys on it), what it would do quietly
 * under it. The Directory lists them above the pasted drafts.
 */

/** How many lines show under a head; the rest are counted. */
const PREVIEW = 8
/** A long text is there to be read before a yes, so more of it shows. */
const TEXT_PREVIEW = 40

/** The whole of a long text he is asked about, once the keys are on it: the head shows only its start. */
function AskText({ ask }: { ask: Ask }) {
  const all = ask.to.split('\n')
  const lines = all.slice(0, TEXT_PREVIEW)
  return (
    <div className="dr-pv" data-testid="ask-text">
      {lines.map((line, i) => (
        <div key={i} className="dr-pl dr-pw">
          {line || ' '}
        </div>
      ))}
      {all.length > lines.length && <div className="dr-pl dr-pm">… {all.length - lines.length} more</div>}
    </div>
  )
}

/** A proposal's lines: its tasks with their subtasks and what they carry, on dashed stems. */
function Lines({ proposal, now }: { proposal: Proposal; now: number }) {
  const lines = proposal.tasks.flatMap((t) => [
    { sub: false, text: [t.title, ...(t.status ? [valueWord('status', t.status, now)] : []), ...Object.entries(t.fields).map(([f, v]) => `${FIELD_WORD[f as Ask['field']]} ${valueWord(f as Ask['field'], v, now)}`)].join(' · ') },
    ...t.subtasks.map((s) => ({ sub: true, text: `[${s.done ? 'x' : ' '}] ${s.title}` })),
  ])
  const shown = lines.slice(0, PREVIEW)
  const more = lines.length - shown.length
  return (
    <div className="dr-pv">
      {shown.map((l, i) => (
        <div key={i} className={'dr-c dr-pc' + (i === shown.length - 1 ? ' l' : '')}>
          <div className="dr-pl">
            {l.sub ? '  ' : ''}
            {l.text}
          </div>
        </div>
      ))}
      {more > 0 && <div className="dr-pl dr-pm">… {more} more</div>}
    </div>
  )
}

export function AskItem({ item, on, now, acts }: { item: Item; on: boolean; now: number; acts: Acts }) {
  const { run, send } = acts
  const { id, name, ask, proposal } = item
  const long = ask && ask.field !== 'due' && ask.field !== 'start' && ask.field !== 'status'
  const n = proposal ? rowsOf(proposal) : 0
  const says = ask
    ? `${ask.field === 'status' ? '' : `${FIELD_WORD[ask.field]} `}${valueWord(ask.field, ask.from, now)} → ${valueWord(ask.field, ask.to, now)}`
    : `${n} ${n === 1 ? 'row' : 'rows'}`
  return (
    <div className="dr-dh">
      <span
        className="dr-row"
        data-testid={`waits-${id}`}
        data-cursor={on ? '' : undefined}
        onClick={(e) => {
          if (!(e.target instanceof Element && e.target.closest('.dr-handles'))) send({ type: 'draft', id })
        }}
      >
        <button type="button" className={on ? 'dr-name live dr-cur' : 'dr-name live'}>
          {ask ? ask.title.trim() || '_' : name}
          {on && <span className="dr-cc">_</span>}
        </button>
        <em className="dr-meta">· {says}</em>
        <span className="dr-handles">
          <button type="button" className="dr-handle live" aria-label={`Yes to ${name}`} onClick={() => run('take', { text: id })}>
            y
          </button>
          <button type="button" className="dr-handle live" aria-label={`No to ${name}`} onClick={() => run('drop', { text: id })}>
            n
          </button>
        </span>
      </span>
      {ask && long && on && ask.to && <AskText ask={ask} />}
      {proposal && <Lines proposal={proposal} now={now} />}
    </div>
  )
}
