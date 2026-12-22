import { byId, isCard, kindOf } from '../model/doc'
import type { ShellCall } from '../model/shell'
import type { Lane } from '../model/types'
import { NO_CHANGE, batches, perform, performBatch, type Ctx, type Outcome, type Target } from './actions'
import type { UiEvent } from './state'

export { NO_CHANGE }

/*
 * The prompt line's one write path. The shell (src/model/shell.ts) parses a
 * line and resolves its rows; a line that changes the board comes back as a
 * `ShellCall`, and this table hands it to the action registry, the same run a
 * key or a drag takes. So `done X` on the prompt line stamps `touched`, writes
 * the trail line, clears the claude mark, nudges past the ACTIVE cap, holds
 * tonight to three and feeds `done today` exactly as `d` does, in the same
 * words. A command that names a marked row acts on every marked row, as the
 * key and the menu do (`performBatch`). Pure, like the registry.
 */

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
  note: 'note',
} as const

/**
 * Verb → registry action and target. Null: the line asks for what is already
 * so. `done` and `undone` never toggle (the `d` key does; ACTIONS.md
 * `set-done`): `done` on a done row and `undone` on one that is not done
 * change nothing.
 */
export function actionFor(call: ShellCall, ctx: Ctx): { id: string; target: Target } | null {
  // A marked row already done still names the batch: the rest of the marks get done (a batch never flips one back).
  const isDone = (id: number) => byId(ctx.doc, id)?.status === 'done' && !ctx.ui.marks.includes(id)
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
      return byId(ctx.doc, call.row)?.status === 'done' ? { id: doneId(call.row), target: { id: call.row } } : null
    case 'urgent':
      return { id: 'set-urgent', target: { id: call.row } }
    case 'tonight':
      return { id: 'tonight', target: { id: call.row } }
    case 'mark':
      return { id: 'mark', target: { id: call.row } }
    case 'yank':
      return { id: 'yank', target: { id: call.row } }
    case 'clock':
      return { id: 'clock', target: { id: call.row } }
    case 'report':
      return { id: 'report', target: { id: call.row } }
    case 'put':
      return { id: 'put', target: { parent: call.dest } }
    case 'file-draft':
      return { id: 'file-draft', target: { text: call.draft, parent: call.dest } }
    case 'discard-draft':
      return { id: 'discard-draft', target: { text: call.draft } }
    case 'file-line':
      return { id: 'file-line', target: { text: call.note, parent: call.dest } }
    case 'open-note':
    case 'remove-note':
      return { id: call.verb, target: { text: call.note } }
    case 'open-report':
    case 'dismiss-report':
      return { id: call.verb, target: { text: call.report } }
    case 'export-tree':
      // No path at `~` is the whole board, never the cursor row.
      return { id: 'export-tree', target: { id: call.row } }
    case 'do':
      return { id: call.action, target: { text: call.text } }
    default:
      return { id: TEXT_ACTION[call.verb], target: { id: call.row, text: call.text } }
  }
}

/** Closing a field: what a text-taking action gives back when the text changes nothing. */
const closesField = (e: UiEvent) => e.type === 'edit' && e.edit === null

/**
 * The outcome does nothing at all: no change, nothing said, nothing opened or
 * asked for (a sheet, a file, the bridge's switch, the offer's answer, the clipboard, the clock).
 * Closing a field is not doing something.
 */
function empty(out: Outcome): boolean {
  const asks = out.file || out.pick || out.swap || out.copy != null || out.open || out.history || out.wire || out.offer || out.paste || out.answered || out.clock !== undefined
  return !out.doc && !out.say && !asks && (out.ui ?? []).every(closesField)
}

/**
 * A call that names a marked row runs on every marked row; `undone` never does
 * (a batch never flips a done row back), and `rm` asks as a delete does when a
 * non-empty folder is among the marks.
 */
function run(call: ShellCall, a: { id: string; target: Target }, ctx: Ctx): Outcome {
  if (call.verb === 'undone' || !batches(a.id, ctx, a.target)) return perform(a.id, ctx, a.target)
  return performBatch(call.verb === 'rm' ? 'delete' : a.id, ctx, a.target)
}

/** What the call does, through the registry. A call that does nothing at all says so. */
export function performCall(call: ShellCall, ctx: Ctx): Outcome {
  const a = actionFor(call, ctx)
  const out = a ? run(call, a, ctx) : {}
  if (!empty(out)) return out
  return { ...out, say: { text: NO_CHANGE, code: 0 } }
}

/** The dry run for the prompt's hint: what Enter would say, and whether it is refused. Nothing to say: `text` is empty. */
export function previewCall(call: ShellCall, ctx: Ctx): { ok: boolean; text: string } {
  const say = performCall(call, ctx).say
  return say ? { ok: say.code === 0, text: say.text } : { ok: true, text: '' }
}
