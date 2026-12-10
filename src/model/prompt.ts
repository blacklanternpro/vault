import { searchIds, byId } from './doc'
import { isHomeVerb, runShell, tokenize, type ShellCall, type ShellContext } from './shell'

/*
 * What a typed line will do before Enter, for the prompt's hint. Pure: a
 * command is dry-run through runShell, which never writes anything itself.
 */

export type Reading =
  | { kind: 'empty' }
  | { kind: 'filter'; hits: number; hint: string }
  /** Enter makes a task called `text`, exactly as typed (capture sigils read), in the folder `parent`. */
  | { kind: 'create'; parent: number; text: string; hint: string }
  | { kind: 'command'; ok: boolean; hint: string }

/** A command is a leading `>` or `:`, or a known verb followed by a space; anything else is a search. */
function isCommand(line: string): boolean {
  if (/^\s*[>:]/.test(line)) return true
  const [verb] = tokenize(line.trim(), true)
  return Boolean(verb) && isHomeVerb(verb.toLowerCase()) && /^\s*\S+\s/.test(line)
}

export type ReadContext = ShellContext & {
  /**
   * What a line that changes the board would say, by the screen's registry
   * (src/home/commands.ts `previewCall`). Without it the hint echoes the line.
   */
  preview?: (call: ShellCall) => { ok: boolean; text: string }
}

/** The dry run of a command line: what it will print, or why it won't run. */
function dryRun(line: string, text: string, ctx: ReadContext): Reading {
  const r = runShell(line, { ...ctx, home: true })
  if (!r.ok) return { kind: 'command', ok: false, hint: r.text }
  if (r.call) {
    const p = ctx.preview?.(r.call)
    if (!p) return { kind: 'command', ok: true, hint: `⏎ ${text.replace(/^[>:]\s*/, '')}` }
    return p.ok ? { kind: 'command', ok: true, hint: `⏎ ${p.text}` } : { kind: 'command', ok: false, hint: p.text }
  }
  const said = r.text.split('\n')[0] || text.replace(/^[>:]\s*/, '')
  return { kind: 'command', ok: true, hint: `⏎ ${said}` }
}

/**
 * The order: a command (a leading `:` or `>`, or a known verb followed by a
 * space, whatever it matches); words that match rows are a filter, a bare
 * verb with hits included; a bare verb that matches nothing is a command
 * (`undo`); inside a folder, the create line; else `no match.`.
 */
export function readLine(line: string, ctx: ReadContext): Reading {
  const text = line.trim()
  if (!text) return { kind: 'empty' }
  if (isCommand(line)) return dryRun(line, text, ctx)
  const hits = searchIds(ctx.doc, text).size
  if (hits > 0) return { kind: 'filter', hits, hint: `${hits} match · esc clears` }
  const [verb] = tokenize(text, true)
  if (verb && isHomeVerb(verb.toLowerCase())) return dryRun(line, text, ctx)
  const here = ctx.cwd != null ? byId(ctx.doc, ctx.cwd) : undefined
  if (here) {
    // Never re-read as a command line: quotes, apostrophes and slashes in the name are the name.
    const name = here.title.trim() || '_'
    return { kind: 'create', parent: here.id, text, hint: `⏎ touch ${name}/${text}` }
  }
  return { kind: 'filter', hits: 0, hint: 'no match.' }
}
