import { byId, isCard, kindOf } from '../model/doc'
import type { ShellCall } from '../model/shell'
import type { Lane } from '../model/types'
import { perform, type Ctx, type Outcome, type Target } from './actions'

/*
 * The prompt line's one write path. The shell (src/model/shell.ts) parses a
 * line and resolves its rows; a line that changes the board comes back as a
 * `ShellCall`, and this table hands it to the action registry, the same run a
 * key or a drag takes. So `done X` on the prompt line stamps `touched`, writes
 * the trail line, clears the claude mark, nudges past the ACTIVE cap, holds
 * tonight to three and feeds `done today` exactly as `d` does, in the same
 * words. Pure, like the registry.
 */

/** A command that would change nothing: the change is already so. VOICE `no-change`. */
export const NO_CHANGE = 'nothing changed.'

const LANE_ACTION: Record<Lane, string> = {
  pending: 'set-pending',
  rnd: 'set-rnd',
  active: 'set-active',
  done: 'set-done',
  dusted: 'set-dusted',
}

const TEXT_ACTION = {
  rename: 'rename',
  due: 'set-due',
  defer: 'set-start',
  next: 'set-next',
  leftoff: 'left-off',
  body: 'set-body',
  prompt: 'set-prompt',
  link: 'link',
  unlink: 'link-remove',
} as const

/**
 * Verb → registry action and target. Null: the line asks for what is already
 * so. `done` and `undone` never toggle (the `d` key does; ACTIONS.md
 * `set-done`): `done` on a done row and `undone` on one that is not done
 * change nothing.
 */
export function actionFor(call: ShellCall, ctx: Ctx): { id: string; target: Target } | null {
  const isDone = (id: number) => byId(ctx.doc, id)?.status === 'done'
  const doneId = (id: number) => (byId(ctx.doc, id) && isCard(ctx.doc, byId(ctx.doc, id)!) ? 'set-done' : 'tick')
  switch (call.verb) {
    case 'mkdir':
      return { id: 'new-folder', target: { text: call.text } }
    case 'touch':
      return { id: kindOf(ctx.doc, call.parent) === 'project' ? 'new-task' : 'new-subtask', target: { parent: call.parent, text: call.text } }
    case 'mv':
      return { id: 'move', target: { id: call.row, parent: call.dest } }
    case 'mv-out':
      return { id: 'outdent', target: { id: call.row, command: true } }
    case 'mv-above':
      return { id: 'reorder', target: { id: call.row, before: call.above } }
    case 'rm':
      return { id: 'rm-r-folder', target: { id: call.row, text: 'y' } }
    case 'lane':
      // set-done on a done row would toggle it back; the command means "be done".
      if (call.lane === 'done') return isDone(call.row) ? null : { id: doneId(call.row), target: { id: call.row } }
      return { id: LANE_ACTION[call.lane], target: { id: call.row } }
    case 'done':
      return isDone(call.row) ? null : { id: doneId(call.row), target: { id: call.row } }
    case 'undone':
      return isDone(call.row) ? { id: doneId(call.row), target: { id: call.row } } : null
    case 'urgent':
      return { id: 'set-urgent', target: { id: call.row } }
    case 'tonight':
      return { id: 'tonight', target: { id: call.row } }
    default:
      return { id: TEXT_ACTION[call.verb], target: { id: call.row, text: call.text } }
  }
}

/** What the call does, through the registry. A call that changes nothing says so. */
export function performCall(call: ShellCall, ctx: Ctx): Outcome {
  const a = actionFor(call, ctx)
  const out = a ? perform(a.id, ctx, a.target) : {}
  if (out.doc || out.say) return out
  return { ...out, say: { text: NO_CHANGE, code: 0 } }
}

/** The dry run for the prompt's hint: what Enter would say, and whether it is refused. */
export function previewCall(call: ShellCall, ctx: Ctx): { ok: boolean; text: string } {
  const say = performCall(call, ctx).say!
  return { ok: say.code === 0, text: say.text }
}
