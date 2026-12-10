import { searchIds, byId } from './doc'
import { isHomeVerb, pathOf, runShell, tokenize, type ShellContext } from './shell'

/*
 * What a typed line will do before Enter, for the prompt's hint. Pure: a
 * command is dry-run through runShell, which never writes anything itself.
 */

export type Reading =
  | { kind: 'empty' }
  | { kind: 'filter'; hits: number; hint: string }
  | { kind: 'create'; line: string; hint: string }
  | { kind: 'command'; ok: boolean; hint: string }

/** A command is a leading `>` or `:`, or a known verb followed by a space; anything else is a search. */
function isCommand(line: string): boolean {
  if (/^\s*[>:]/.test(line)) return true
  const [verb] = tokenize(line.trim())
  return Boolean(verb) && isHomeVerb(verb.toLowerCase()) && /^\s*\S+\s/.test(line)
}

/** The dry run of a command line: what it will print, or why it won't run. */
function dryRun(line: string, text: string, ctx: ShellContext): Reading {
  const r = runShell(line, { ...ctx, home: true })
  if (!r.ok) return { kind: 'command', ok: false, hint: r.text }
  const said = r.text.split('\n')[0] || text.replace(/^[>:]\s*/, '')
  return { kind: 'command', ok: true, hint: `⏎ ${said}` }
}

/**
 * The order: a command (a leading `:` or `>`, or a known verb followed by a
 * space, whatever it matches); words that match rows are a filter, a bare
 * verb with hits included; a bare verb that matches nothing is a command
 * (`undo`); inside a folder, the create line; else `no match.`.
 */
export function readLine(line: string, ctx: ShellContext): Reading {
  const text = line.trim()
  if (!text) return { kind: 'empty' }
  if (isCommand(line)) return dryRun(line, text, ctx)
  const hits = searchIds(ctx.doc, text).size
  if (hits > 0) return { kind: 'filter', hits, hint: `${hits} match · esc clears` }
  const [verb] = tokenize(text)
  if (verb && isHomeVerb(verb.toLowerCase())) return dryRun(line, text, ctx)
  const here = ctx.cwd != null ? byId(ctx.doc, ctx.cwd) : undefined
  if (here) {
    // The hint reads short; what runs is absolute, so a task in the folder whose name starts like it cannot capture the line.
    const name = here.title.trim() || '_'
    return { kind: 'create', line: `touch ${pathOf(ctx.doc, here.id)}/${text}`, hint: `⏎ touch ${name}/${text}` }
  }
  return { kind: 'filter', hits: 0, hint: 'no match.' }
}
