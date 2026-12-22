import { UNSORTED, folderNamed, splitFolder } from './capture.js'
import { searchIds, byId } from './doc.js'
import { isHomeVerb, runShell, tokenize, type ShellCall, type ShellContext } from './shell.js'

/*
 * What a typed line will do before Enter, for the prompt's hint. Pure: a
 * command is dry-run through runShell, which never writes anything itself.
 */

export type Reading =
  | { kind: 'empty' }
  | { kind: 'filter'; hits: number; hint: string }
  /**
   * Enter makes a task of `text`, exactly as typed (its leading `folder/ ` and
   * capture sigils are read by `new-task`), in the folder `parent`; null is no
   * folder in scope: `unsorted/`.
   */
  | { kind: 'create'; parent: number | null; text: string; hint: string }
  | { kind: 'command'; ok: boolean; hint: string }

/** A leading `>` or `:` always makes a command. */
const forced = (line: string): boolean => /^\s*[>:]/.test(line)

/** A known verb followed by a space: a command, unless it fails its dry run and its words match rows (then it filters). */
function verbLed(line: string): boolean {
  const [verb] = tokenize(line.trim(), true)
  return Boolean(verb) && isHomeVerb(verb.toLowerCase()) && /^\s*\S+\s/.test(line)
}

export type ReadContext = ShellContext & {
  /**
   * What a line that changes the board would say, by the screen's registry
   * (src/home/commands.ts `previewCall`). Without it, or when it has nothing
   * to say (`text: ''`), the hint echoes the line.
   */
  preview?: (call: ShellCall) => { ok: boolean; text: string }
}

/** The dry run of a command line: what it will print, or why it won't run. */
function dryRun(line: string, text: string, ctx: ReadContext): Reading {
  const r = runShell(line, { ...ctx, home: true })
  if (!r.ok) return { kind: 'command', ok: false, hint: r.text }
  const typed = text.replace(/^[>:]\s*/, '')
  if (r.call) {
    // A call with nothing to say (it only asks for something: a file, a sheet) previews as the line itself.
    const p = ctx.preview?.(r.call)
    if (!p) return { kind: 'command', ok: true, hint: `⏎ ${typed}` }
    return p.ok ? { kind: 'command', ok: true, hint: `⏎ ${p.text || typed}` } : { kind: 'command', ok: false, hint: p.text }
  }
  const said = r.text.split('\n')[0] || typed
  return { kind: 'command', ok: true, hint: `⏎ ${said}` }
}

/**
 * The order: a leading `:` or `>` is always a command. A known verb followed
 * by a space is a command when its dry run succeeds or its words match
 * nothing; when the dry run fails and the words do match rows, it stays a
 * filter, so `next steps`, `due diligence` and `open issues` keep filtering.
 * Other words that match rows are a filter, a bare verb with hits included;
 * a bare verb that matches nothing is a command (`undo`); anything else is
 * the create line, in the folder it names, else the one in scope, else
 * `unsorted/`. A folder's name with no task after it is `no match.`.
 */
export function readLine(line: string, ctx: ReadContext): Reading {
  const text = line.trim()
  if (!text) return { kind: 'empty' }
  if (forced(line)) return dryRun(line, text, ctx)
  const hits = searchIds(ctx.doc, text).size
  const filter: Reading = { kind: 'filter', hits, hint: `${hits} match · esc clears` }
  if (verbLed(line)) {
    const run = dryRun(line, text, ctx)
    return run.kind === 'command' && !run.ok && hits > 0 ? filter : run
  }
  if (hits > 0) return filter
  const [verb] = tokenize(text, true)
  if (verb && isHomeVerb(verb.toLowerCase())) return dryRun(line, text, ctx)
  // Never re-read as a command line: quotes, apostrophes and slashes in the name are the name.
  const here = ctx.cwd != null ? byId(ctx.doc, ctx.cwd) : undefined
  const named = splitFolder(ctx.doc, text)
  if (!named.text) return { kind: 'filter', hits: 0, hint: 'no match.' }
  const folder = named.parent != null ? byId(ctx.doc, named.parent) : (here ?? folderNamed(ctx.doc, UNSORTED))
  const name = folder ? folder.title.trim() || '_' : UNSORTED
  return { kind: 'create', parent: here?.id ?? null, text, hint: `⏎ touch ${name}/${named.text}` }
}
