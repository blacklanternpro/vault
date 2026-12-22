import { briefOf } from './brief.js'
import { coworkHandoff } from './cowork.js'
import { addNode, byId, cardOf, childrenOf, depthOf, inSubtree, isCard, laneOf, outdentNode, projectOf, projectsOf, removeNode, reparentNode, setStatus, subtreeIds, updateNode } from './doc.js'
import { draftsOf } from './draft.js'
import { noteRow, plainNotes } from './note.js'
import { monthOf } from './timesheet.js'
import { LANES, LANE_LABEL, type Doc, type Lane, type Node } from './types.js'

/*
 * The shell: a one-line grammar over the graph, pure like the rest of the
 * model. A line goes in with the doc and a working directory (a project, or
 * nothing for `~`); a result comes out saying what to print and what changed.
 * The shell never writes anything itself — a changed Doc is handed back for the
 * studio to commit, so every mutation is undoable and gets its toast.
 *
 *   paths     project/TASK/subtask — each segment is a case-insensitive prefix
 *             of a child's name, spaces and punctuation ignored; a unique
 *             prefix wins, an ambiguous one is refused with the candidates.
 *   commands  ls cd touch mkdir mv rm done undone st urgent rename open pwd help clear
 */

/** The verbs without `home` (the first set). */
export const VERBS = ['ls', 'cd', 'touch', 'mkdir', 'mv', 'rm', 'done', 'undone', 'st', 'urgent', 'rename', 'open', 'pwd', 'help', 'clear'] as const
/** Every verb, the new home's included (`runShell` takes the home's only with `home: true`). */
export const HOME_VERBS = [...VERBS, 'man', 'start', 'defer', 'due', 'next', 'leftoff', 'note', 'link', 'unlink', 'tonight', 'brief', 'cowork', 'body', 'prompt', 'fold', 'unfold', 'close', 'pivot', 'undo', 'redo', 'grep', 'export', 'import', 'settings', 'snapshots', 'restore', 'wire', 'mark', 'yank', 'put', 'paste', 'clock', 'time', 'review', 'report', 'take', 'drop'] as const
export type Verb = (typeof VERBS)[number]
export type HomeVerb = (typeof HOME_VERBS)[number]

/** A verb of the old board. The palette and the old screen use this one. */
export function isVerb(word: string): word is Verb {
  return (VERBS as readonly string[]).includes(word)
}

/** A verb of any screen, the new home's included. */
export function isHomeVerb(word: string): word is HomeVerb {
  return (HOME_VERBS as readonly string[]).includes(word)
}

export type ShellContext = {
  doc: Doc
  cwd: number | null
  /** For the brief's time stamps; defaults to now. (Date words are the home's registry's to read.) */
  now?: Date
  /** The new home: its verbs and loose names. Without it the shell is the old board's. */
  home?: boolean
  /** Home: the reports waiting in inbox/, oldest first, each by the name `inbox/NAME` gives it (they are not in the doc; the drafts and notes are). */
  waiting?: ReadonlyArray<{ id: string; name: string }>
}

/** What the screen should do besides commit a Doc. */
export type ShellEffect =
  | { kind: 'pivot' }
  | { kind: 'undo' }
  | { kind: 'redo' }
  | { kind: 'close' }
  | { kind: 'dusted' }
  | { kind: 'fold'; id: number; folded: boolean }
  | { kind: 'filter'; text: string }
  /** `text` for the clipboard; `open` is a link to follow after. */
  | { kind: 'copy'; text: string; open?: string }

export type ShellResult = {
  ok: boolean
  /** What to print under the prompt. Empty for `clear`. */
  text: string
  /** A changed Doc to commit, so the change is undoable and gets a toast. */
  doc?: Doc
  /** A new working directory: a project, or null for `~`. Absent when unchanged. */
  cwd?: number | null
  /** The card to open in the drawer. */
  open?: number
  /** The node to select (a node just made, or just changed). */
  select?: number
  /** A node to delete through the studio's own delete, which carries the Undo toast. */
  remove?: number
  clear?: boolean
  effect?: ShellEffect
  /** Home only: a line that changes the board, parsed and resolved, for the screen's registry to do (no `doc` comes with it). */
  call?: ShellCall
  /** 0 done, 1 refused, 127 not a verb. */
  code: 0 | 1 | 127
}

/**
 * Home only. The shell parses the line and resolves its rows; the change itself
 * is the home's action registry's to make, so a command lands exactly as the
 * same thing done by key or by mouse (touched, trail line, the claude mark,
 * the ACTIVE nudge, tonight's limit) and says the same words.
 */
export type ShellCall =
  | { verb: 'mkdir'; text: string }
  /** `text` is the name with its capture sigils, as typed. */
  | { verb: 'touch'; parent: number; text: string }
  /** Into a folder or task; `dest` null makes it a folder. */
  | { verb: 'mv'; row: number; dest: number | null }
  /** `mv PATH .`: out one level. */
  | { verb: 'mv-out'; row: number }
  | { verb: 'mv-above'; row: number; above: number }
  /** `st`, `start`, `mv PATH LANE`. */
  | { verb: 'lane'; row: number; lane: Lane }
  | { verb: 'rm' | 'done' | 'undone' | 'urgent' | 'tonight' | 'mark'; row: number }
  /** `yank PATH`: copy the row and what is in it. */
  | { verb: 'yank'; row: number }
  /** `clock PATH`: the session clock on the row's card (start, stop, or move it there). `clock stop` is a `do`. */
  | { verb: 'clock'; row: number }
  /** `report PATH`: the report paste for the row's card. */
  | { verb: 'report'; row: number }
  /** `put DEST/`: the copies yanked, inside that row, last. */
  | { verb: 'put'; dest: number }
  /** `mv inbox/NAME DEST/`: the draft (a note id) filed into DEST; null makes it a folder of its own. */
  | { verb: 'file-draft'; draft: string; dest: number | null }
  /** `rm inbox/NAME`: the draft dropped. */
  | { verb: 'discard-draft'; draft: string }
  /** `mv inbox/NAME DEST/`: the note as a task in a folder, or a subtask in a task. */
  | { verb: 'file-line'; note: string; dest: number }
  /** `open inbox/NAME`, `rm inbox/NAME`: a note, read in full or removed. */
  | { verb: 'open-note' | 'remove-note'; note: string }
  /** `open inbox/NAME`, `rm inbox/NAME`: a report waiting, shown on its sheet or dismissed. */
  | { verb: 'open-report' | 'dismiss-report'; report: string }
  /** `export --tree [PATH]`: the row as tree text on the clipboard; null, the whole board. */
  | { verb: 'export-tree'; row: number | null }
  | { verb: 'rename' | 'due' | 'defer' | 'next' | 'leftoff' | 'note' | 'body' | 'prompt' | 'link' | 'unlink'; row: number; text: string }
  /** A line that names no row: the registry action to run, with its text when it takes one. */
  | { verb: 'do'; action: string; text?: string }

/* ------------------------------------------------------------------ tokens */

/**
 * Shell-style words: split on whitespace, with "double" and 'single' quotes
 * grouping. With `home`, a backslash inside quotes escapes the quote or a
 * backslash (`"say \"hi\""`); without it (the old board) a backslash is an
 * ordinary letter, as it has always been there (`"C:\dir\"` is `C:\dir\`).
 */
export function tokenize(line: string, home = false): string[] {
  const out: string[] = []
  let cur = ''
  let quote: string | null = null
  let has = false
  let escaped = false
  for (const ch of line) {
    if (escaped) {
      cur += ch === quote || ch === '\\' ? ch : '\\' + ch
      escaped = false
      continue
    }
    if (quote) {
      if (home && ch === '\\') escaped = true
      else if (ch === quote) quote = null
      else cur += ch
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      has = true
      continue
    }
    if (/\s/.test(ch)) {
      if (has) out.push(cur)
      cur = ''
      has = false
      continue
    }
    cur += ch
    has = true
  }
  if (escaped) cur += '\\'
  if (has) out.push(cur)
  return out
}

/* ------------------------------------------------------------------- paths */

/** Letters and digits only, lower-cased: `SITE REDESIGN` and `site-re` compare on the same footing. */
function fold(s: string): string {
  return s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')
}

export type Resolved = { ok: true; node: Node | null } | { ok: false; error: string }

/** One segment against one node's children: exact beats prefix; one prefix wins; several are refused. */
export function matchChild(doc: Doc, parent: number | null, segment: string): Resolved {
  const want = fold(segment)
  const kids = childrenOf(doc, parent)
  if (!want) return { ok: false, error: `empty name in path` }
  const exact = kids.filter((k) => fold(k.title) === want)
  if (exact.length) return { ok: true, node: exact[0] }
  const prefixed = kids.filter((k) => fold(k.title).startsWith(want))
  if (prefixed.length === 1) return { ok: true, node: prefixed[0] }
  if (prefixed.length > 1) return { ok: false, error: `ambiguous "${segment}": ${prefixed.map((k) => k.title.trim() || '_').join(', ')}` }
  return { ok: false, error: `no such path: ${segment}` }
}

/**
 * Resolves a path against the working directory. `.` is here, `..` is up,
 * `/` and `~` are the top. A relative path that finds nothing under the
 * working directory is tried again from the top, so `homepage/site` works
 * wherever you are.
 */
export function resolvePath(doc: Doc, cwd: number | null, path: string): Resolved {
  const raw = path.trim()
  const base = cwd != null && byId(doc, cwd) ? cwd : null
  if (raw === '' || raw === '.') return { ok: true, node: base == null ? null : byId(doc, base) ?? null }
  if (raw === '/' || raw === '~') return { ok: true, node: null }
  let absolute = false
  let rest = raw
  if (rest.startsWith('~/')) {
    absolute = true
    rest = rest.slice(2)
  } else if (rest.startsWith('/')) {
    absolute = true
    rest = rest.slice(1)
  }
  const segments = rest.split('/').map((s) => s.trim()).filter(Boolean)
  const walk = (from: number | null): Resolved => {
    let at: number | null = from
    for (const seg of segments) {
      if (seg === '.') continue
      if (seg === '..') {
        at = at == null ? null : (byId(doc, at)?.parent ?? null)
        continue
      }
      const hit = matchChild(doc, at, seg)
      if (!hit.ok) return hit
      at = hit.node ? hit.node.id : null
    }
    return { ok: true, node: at == null ? null : byId(doc, at) ?? null }
  }
  if (absolute || base == null) return walk(null)
  const relative = walk(base)
  if (relative.ok) return relative
  const fromTop = walk(null)
  return fromTop.ok ? fromTop : relative
}

/**
 * A row by loose name, for when a one-segment path finds nothing: a unique
 * case-insensitive prefix among the cards under cwd, then among all cards,
 * then the same by substring. Several at the first tier that finds any are refused.
 */
export function resolveLoose(doc: Doc, cwd: number | null, word: string): Resolved {
  const want = fold(word)
  if (!want) return { ok: false, error: 'empty name in path' }
  const all = doc.nodes.filter((n) => isCard(doc, n))
  const under = cwd != null && byId(doc, cwd) ? all.filter((n) => inSubtree(doc, cwd, n.id)) : all
  const scopes = under.length === all.length ? [all] : [under, all]
  const tests: Array<(t: string) => boolean> = [(t) => t.startsWith(want), (t) => t.includes(want)]
  for (const test of tests) {
    for (const scope of scopes) {
      const hits = scope.filter((n) => test(fold(n.title)))
      const exact = hits.filter((n) => fold(n.title) === want)
      if (exact.length === 1) return { ok: true, node: exact[0] }
      if (hits.length === 1) return { ok: true, node: hits[0] }
      if (hits.length > 1) return { ok: false, error: `which one? ${hits.map(name).sort((a, b) => a.localeCompare(b)).join(', ')}` }
    }
  }
  return { ok: false, error: `no such path: ${word}` }
}

/** `~/homepage/SITE REDESIGN` — the full path of a node, `~` for the top. */
export function pathOf(doc: Doc, id: number | null): string {
  const parts: string[] = []
  let node = id == null ? undefined : byId(doc, id)
  const seen = new Set<number>()
  while (node && !seen.has(node.id)) {
    seen.add(node.id)
    parts.unshift(node.title.trim() || '_')
    node = byId(doc, node.parent)
  }
  return parts.length ? `~/${parts.join('/')}` : '~'
}

function name(node: Node): string {
  return node.title.trim() || '_'
}

/* -------------------------------------------------------------- completion */

export type Completion = {
  /** The partial path with its last segment completed as far as it can be. */
  text: string
  /** Children that fit the last segment, for a Tab that cannot finish the word alone. */
  candidates: string[]
}

/** Tab on a partial path: finishes the last segment when one child fits it, or lists the children that do. */
export function completePath(doc: Doc, cwd: number | null, partial: string): Completion {
  const cut = partial.lastIndexOf('/')
  const head = cut < 0 ? '' : partial.slice(0, cut + 1)
  const tail = cut < 0 ? partial : partial.slice(cut + 1)
  const parent = resolvePath(doc, cwd, head === '' ? '.' : head)
  if (!parent.ok) return { text: partial, candidates: [] }
  const kids = childrenOf(doc, parent.node ? parent.node.id : null)
  const want = fold(tail)
  const fits = kids.filter((k) => fold(k.title).startsWith(want))
  const names = fits.map((k) => name(k) + (k.parent == null ? '/' : ''))
  if (fits.length === 1) return { text: head + names[0], candidates: names }
  if (fits.length === 0) return { text: partial, candidates: [] }
  // Several fit: give the longest run of letters they share, which is at least what was typed.
  let common = names[0]
  for (const n of names) {
    let i = 0
    while (i < common.length && i < n.length && common[i].toLowerCase() === n[i].toLowerCase()) i += 1
    common = common.slice(0, i)
  }
  return { text: head + (common.length > tail.length ? common : tail), candidates: names }
}

/* ----------------------------------------------------------------- listing */

/** The subtree as the directory draws it: stems, `name/` for projects, the lane on tasks, `[x]` on subtasks. */
export function listing(doc: Doc, root: number | null): string {
  const roots = root == null ? projectsOf(doc) : [byId(doc, root)].filter((n): n is Node => Boolean(n))
  if (!roots.length) return root == null ? '(no projects)' : '(nothing)'
  const lines: Array<{ stem: string; label: string; status: string }> = []
  const walk = (node: Node, rails: boolean[]) => {
    const depth = depthOf(doc, node.id)
    const stem = rails.length === 0 ? '' : rails.slice(0, -1).map((more) => (more ? '│   ' : '    ')).join('') + (rails[rails.length - 1] ? '├── ' : '└── ')
    const label = depth === 0 ? `${name(node)}/` : depth === 1 ? name(node) : `[${node.status === 'done' ? 'x' : ' '}] ${name(node)}`
    lines.push({ stem, label, status: depth === 1 ? LANE_LABEL[laneOf(node.status)] : '' })
    const kids = childrenOf(doc, node.id)
    kids.forEach((kid, i) => walk(kid, [...rails, i < kids.length - 1]))
  }
  for (const r of roots) walk(r, [])
  const width = Math.min(48, Math.max(0, ...lines.filter((l) => l.status).map((l) => l.stem.length + l.label.length))) + 2
  return lines.map((l) => (l.status ? (l.stem + l.label).padEnd(width) + l.status : l.stem + l.label)).join('\n')
}

/* ------------------------------------------------------------------- links */

/**
 * One of a row's links by its url or label: an exact match first (case does
 * not matter), else a unique prefix of either. The index into `node.links`.
 */
export function findLink(node: Node, word: string): { ok: true; at: number } | { ok: false; error: string } {
  const w = word.trim().toLowerCase()
  const links = node.links ?? []
  if (!w) return { ok: false, error: 'unlink path LINK' }
  const exact = links.flatMap((l, i) => (l.url.toLowerCase() === w || l.label.toLowerCase() === w ? [i] : []))
  if (exact.length === 1) return { ok: true, at: exact[0] }
  if (exact.length > 1) return { ok: false, error: `${word}: which one? ${exact.map((i) => links[i].url).join(', ')}` }
  const fits = links.flatMap((l, i) => (l.url.toLowerCase().startsWith(w) || l.label.toLowerCase().startsWith(w) ? [i] : []))
  if (fits.length === 1) return { ok: true, at: fits[0] }
  if (fits.length > 1) return { ok: false, error: `${word}: which one? ${fits.map((i) => links[i].label).join(', ')}` }
  return { ok: false, error: `${word}: no such link` }
}

/** The row without that link. */
export function withoutLink(doc: Doc, node: Node, at: number): Doc {
  return updateNode(doc, node.id, { links: (node.links ?? []).filter((_, i) => i !== at) })
}

/* ------------------------------------------------------------------- lanes */

const LANE_WORDS: Record<string, Lane> = { 'r&d': 'rnd', rd: 'rnd', research: 'rnd', todo: 'pending', doing: 'active' }

/** A lane by name or prefix: `a` is ACTIVE, `du` is DUSTED, `d` is refused. */
export function laneFrom(word: string): { ok: true; lane: Lane } | { ok: false; error: string } {
  const w = word.trim().toLowerCase()
  if (!w) return { ok: false, error: 'which lane? pending, rnd, active, done or dusted' }
  if (LANE_WORDS[w]) return { ok: true, lane: LANE_WORDS[w] }
  const exact = LANES.find((l) => l === w || LANE_LABEL[l].toLowerCase() === w)
  if (exact) return { ok: true, lane: exact }
  const fits = LANES.filter((l) => l.startsWith(w))
  if (fits.length === 1) return { ok: true, lane: fits[0] }
  if (fits.length > 1) return { ok: false, error: `ambiguous lane "${word}": ${fits.join(', ')}` }
  return { ok: false, error: `no such lane "${word}"; try pending, rnd, active, done or dusted` }
}

/* -------------------------------------------------------------------- help */

/** VOICE `not-a-month`: `time` with a word that is no month. */
export const NOT_A_MONTH = 'not a month. try nov, 2026-11'

export const HOME_HELP = [
  'ls [path]          list a project or task as a tree',
  'cd [path]          narrow to a project (cd .. or cd / to clear)',
  'touch path/NAME    new task in a project, or subtask in a task',
  'mkdir NAME         new project',
  'mv path dest/      move into dest (mv path . outdents, mv path / makes a project)',
  'rm [-r] path       delete (-r takes what is inside too)',
  'done path          tick it · undone path to untick',
  'st path lane       set the lane: pending rnd active done dusted',
  'urgent path        flag or unflag',
  'rename path "NAME" new name',
  'open path          open it in the drawer',
  'pwd · help · clear',
  'man [verb]         the line for a verb, or the whole sheet (man vault)',
  'start path         set it ACTIVE · st path next / prev goes one lane along',
  'defer path DATE    hide it until DATE (defer path - to show it again)',
  'due path DATE      set the due date (due path - clears it)',
  'next path "TEXT"   the one next action · leftoff path "TEXT" where you got to',
  'note path "TEXT"   a line on its trail, as typed (it stays in the board)',
  'link path URL [LABEL]  add a link · unlink path LINK takes one off (its url or label)',
  'tonight path       on or off tonight (three at most)',
  'brief path         copy the task as a brief',
  'cowork path        copy the brief + grill-me, open it in cowork',
  'body path "TEXT"   the description · prompt path "TEXT" saves a prompt, prompt path copies it',
  'fold path          fold a folder · unfold path opens it',
  'grep WORD          filter the tree to rows that hold WORD',
  'close · pivot · undo · redo',
  'export             write the board to a file · export --tree [path] copies it as a tree',
  'import             read a board file; yours goes to snapshots first',
  'settings           export, import, snapshots, wire, time, review',
  'snapshots          list them · restore N puts the Nth back',
  'wire on            sync with the PC helper · wire off · wire status',
  'mark path          mark or unmark a row; an action on a marked row acts on them all',
  'yank path          copy a row and what is in it · put dest/ pastes the copies',
  "paste              the clipboard's list becomes a draft in inbox/",
  'clock path         start or stop the session clock on a task · clock stop',
  'time [MONTH]       hours by folder for a month (nov, 2026-11)',
  'review             the week: done, stuck, due, rotting',
  "report path        paste an agent's report; see the plan, then apply it",
  'take NAME          yes to what claude asks in inbox/ · drop NAME no · take all',
  'open inbox/name    a report or a note, in full · rm inbox/name drops it · open inbox/ shows every note',
  'paths: project/TASK/subtask — a unique prefix of each name will do, case does not matter',
].join('\n')

/** The sheet the old board shows: the original verbs only. */
export const HELP = HOME_HELP.split('\n')
  .filter((l, i, all) => i < all.indexOf('pwd · help · clear') + 1 || l.startsWith('paths:'))
  .join('\n')

/* --------------------------------------------------------------------- run */

type Out = Omit<ShellResult, 'code'> & { code?: ShellResult['code'] }
const fail = (error: string): Out => ({ ok: false, text: error })

/** Lanes in the order a card travels them. */
const TRAVEL: Lane[] = ['pending', 'rnd', 'active', 'done']

/** The line from HOME_HELP that covers a verb, or null. */
function helpLine(verb: string): string | null {
  const at = new RegExp(`(^|· )${verb.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}( |$)`)
  return HOME_HELP.split('\n').find((l) => at.test(l)) ?? null
}

/** Runs one line. Pure: the result carries what to print and any Doc to commit. */
export function runShell(line: string, ctx: ShellContext): ShellResult {
  const out = exec(line, ctx)
  return { ...out, code: out.code ?? (out.ok ? 0 : 1) }
}

function exec(line: string, ctx: ShellContext): Out {
  const { doc } = ctx
  const cwd = ctx.cwd != null && byId(doc, ctx.cwd) ? ctx.cwd : null
  const home = ctx.home === true
  const tokens = tokenize(line.replace(home ? /^\s*[>:]\s*/ : /^\s*>\s*/, ''), home)
  if (!tokens.length) return { ok: true, text: '' }
  const [verb, ...args] = tokens
  const word = verb.toLowerCase()
  if (!home && !isVerb(word)) return { ok: false, text: `unknown command "${verb}"; try help`, code: 127 }
  const rest = args.join(' ')

  const node = (path: string): Resolved => resolvePath(doc, cwd, path)
  /** A row by path, or by loose name when a one-segment path finds nothing. */
  const find = (path: string): Resolved => {
    const hit = node(path)
    if (!home || hit.ok || /[/~]/.test(path) || ['', '.', '..'].includes(path.trim())) return hit
    const loose = resolveLoose(doc, cwd, path.trim())
    return loose.ok || loose.error.startsWith('which one?') ? loose : hit
  }
  const need = (path: string, what = 'a task or subtask'): { ok: true; node: Node } | { ok: false; error: string } => {
    const hit = find(path)
    if (!hit.ok) return hit
    if (!hit.node) return { ok: false, error: `that is the top; give ${what}` }
    return { ok: true, node: hit.node }
  }

  /** A task or subtask (never a project) by path. */
  const row = (path: string, verb: string): { ok: true; node: Node } | { ok: false; error: string } => {
    const hit = need(path)
    if (!hit.ok) return hit
    if (hit.node.parent == null) return { ok: false, error: `${name(hit.node)}/ is a project; ${verb} takes a task or subtask` }
    return hit
  }
  /** Home: the change goes back as a call, for the registry to make; the row it names gets the cursor. */
  const calls = (call: ShellCall): Out => ({ ok: true, text: '', call, ...('row' in call && call.verb !== 'rm' && call.verb !== 'export-tree' && { select: call.row }) })
  const toLane = (path: string, lane: Lane): Out => {
    const hit = row(path, 'st')
    if (!hit.ok) return fail(hit.error)
    if (home) return calls({ verb: 'lane', row: hit.node.id, lane })
    return { ok: true, text: `${name(hit.node)} → ${LANE_LABEL[lane]}`, doc: setStatus(doc, hit.node.id, lane), select: hit.node.id }
  }
  /** `PATH TEXT` where the last argument is the text. */
  const pathAndText = (usage: string): { ok: true; path: string; text: string } | { ok: false; error: string } =>
    args.length < 2 ? { ok: false, error: usage } : { ok: true, path: args.slice(0, -1).join(' '), text: args[args.length - 1] }
  const setField = (verb: 'next' | 'leftoff' | 'note' | 'body'): Out => {
    const t = pathAndText(`${word} path "TEXT"`)
    if (!t.ok) return fail(t.error)
    // A bare multi-word name with no quoted text must not write.
    if (args[args.length - 1] !== '' && row(rest, word).ok) return fail(`${word} path "TEXT" — quote the text`)
    const hit = row(t.path, word)
    if (!hit.ok) return fail(hit.error)
    return calls({ verb, row: hit.node.id, text: t.text })
  }
  /**
   * Home: `inbox/NAME` names a draft, a report or a note when the path names no real
   * row: the one whose name NAME starts (letters and digits, any case; an exact
   * name wins). Null when it is not such a path or nothing fits; several are
   * refused, but of several reports for one task it is the oldest.
   */
  type Waits = 'draft' | 'report' | 'note'
  const inboxAt = (path: string, kinds: ReadonlyArray<Waits>): { ok: true; kind: Waits; id: string } | { ok: false; error: string } | null => {
    const at = /^(?:~\/|\/)?inbox\/(.*?)\/*$/i.exec(path.trim())
    const want = at ? fold(at[1]) : ''
    if (!home || !want || find(path).ok) return null
    const all = [
      ...(ctx.waiting ?? []).map((r) => ({ ...r, kind: 'report' as const })),
      ...draftsOf(doc).map((d) => ({ id: d.id, name: d.draft.name, kind: 'draft' as const })),
      ...plainNotes(doc).map((n) => ({ id: n.id, name: noteRow(n.text).title, kind: 'note' as const })),
    ].filter((l) => kinds.includes(l.kind))
    const exact = all.filter((l) => fold(l.name) === want)
    const fits = exact.length ? exact : all.filter((l) => fold(l.name).startsWith(want))
    if (!fits.length) return null
    if (fits.length > 1 && !fits.every((l) => l.kind === 'report' && l.name === fits[0].name)) return { ok: false, error: `which one? ${[...new Set(fits.map((l) => l.name))].join(', ')}` }
    return { ok: true, kind: fits[0].kind, id: fits[0].id }
  }
  const isInbox = (path: string) => home && /^(?:~\/|\/)?inbox\/?$/i.test(path.trim()) && !childrenOf(doc, null).some((f) => fold(f.title) === 'inbox')
  const setDate = (verb: 'due' | 'defer'): Out => {
    const t = pathAndText(`${word} path DATE — or ${word} path - to clear`)
    if (!t.ok) return fail(t.error)
    const hit = row(t.path, word)
    if (!hit.ok) return fail(hit.error)
    return calls({ verb, row: hit.node.id, text: t.text })
  }

  switch (word) {
    case 'help':
      return { ok: true, text: home ? HOME_HELP : HELP }
    case 'man': {
      const verb = (args[0] ?? 'vault').toLowerCase()
      if (verb === 'vault') return { ok: true, text: HOME_HELP }
      const hit = helpLine(verb)
      return hit ? { ok: true, text: hit } : fail(`no manual for ${args[0]}.`)
    }
    case 'start':
      return toLane(rest, 'active')
    case 'defer':
    case 'due':
      return setDate(word)
    case 'next':
    case 'leftoff':
    case 'note':
    case 'body':
      return setField(word)
    case 'link': {
      const at = args.findIndex((a) => /^[a-z][a-z0-9+.-]*:/i.test(a))
      if (at < 1) return fail('link path URL [LABEL]')
      const hit = row(args.slice(0, at).join(' '), 'link')
      if (!hit.ok) return fail(hit.error)
      return calls({ verb: 'link', row: hit.node.id, text: args.slice(at).join(' ') })
    }
    case 'unlink': {
      if (args.length < 2) return fail('unlink path LINK')
      const hit = row(args.slice(0, -1).join(' '), 'unlink')
      if (!hit.ok) return fail(hit.error)
      return calls({ verb: 'unlink', row: hit.node.id, text: args[args.length - 1] })
    }
    case 'tonight': {
      const hit = row(rest, 'tonight')
      if (!hit.ok) return fail(hit.error)
      if (!isCard(doc, hit.node)) return fail(`${name(hit.node)} is a line inside a task; tonight takes a task`)
      return calls({ verb: 'tonight', row: hit.node.id })
    }
    case 'brief': {
      // At the home a folder is refused, as cowork does; the old board's brief is unchanged.
      const hit = home ? row(rest, 'brief') : need(rest)
      if (!hit.ok) return fail(hit.error)
      const text = briefOf(doc, hit.node.id, ctx.now?.getTime())
      return { ok: true, text: `brief copied · ${text.split('\n').length} lines`, effect: { kind: 'copy', text } }
    }
    case 'cowork': {
      const hit = row(rest, 'cowork')
      if (!hit.ok) return fail(hit.error)
      if (!isCard(doc, hit.node)) return fail(`${name(hit.node)} is a line inside a task; cowork takes a task`)
      const { text, link, say } = coworkHandoff(doc, hit.node.id, ctx.now?.getTime())
      return { ok: true, text: say, effect: { kind: 'copy', text, open: link } }
    }
    case 'prompt': {
      // The whole line as a path wins: `prompt NAV RESTRUCTURE` copies, it never saves "RESTRUCTURE".
      const whole = args.length === 1 || args[args.length - 1] !== '' ? row(rest, 'prompt') : null
      if (args.length === 1 || (whole && whole.ok)) {
        const hit = row(rest, 'prompt')
        if (!hit.ok) return fail(hit.error)
        if (!hit.node.prompt) return fail('no prompt yet.')
        return { ok: true, text: 'prompt copied.', effect: { kind: 'copy', text: hit.node.prompt } }
      }
      const t = pathAndText('prompt path "TEXT" — or prompt path to copy it')
      if (!t.ok) return fail(t.error)
      const hit = row(t.path, 'prompt')
      if (!hit.ok) return fail(hit.error)
      return calls({ verb: 'prompt', row: hit.node.id, text: t.text })
    }
    case 'fold':
    case 'unfold': {
      const hit = need(rest, 'a folder or task')
      if (!hit.ok) return fail(hit.error)
      return { ok: true, text: `${word}ed ${name(hit.node)}`, effect: { kind: 'fold', id: hit.node.id, folded: word === 'fold' } }
    }
    case 'close':
    case 'pivot':
    case 'undo':
    case 'redo':
      return { ok: true, text: '', effect: { kind: word } }
    case 'grep':
      return rest.trim() ? { ok: true, text: '', effect: { kind: 'filter', text: rest.trim() } } : fail('grep what? grep WORD')
    case 'export':
    case 'import':
    case 'settings':
    case 'snapshots':
    case 'paste':
    case 'review':
      // `export --tree [PATH]`: the row, else the working folder, else the whole board. A path that names nothing is refused, so it stays a search.
      if (word === 'export' && args[0]?.toLowerCase() === '--tree') {
        const hit = args.length > 1 ? find(args.slice(1).join(' ')) : { ok: true as const, node: cwd == null ? null : (byId(doc, cwd) ?? null) }
        if (!hit.ok) return fail(hit.error)
        return calls({ verb: 'export-tree', row: hit.node ? hit.node.id : null })
      }
      // Else they take no words. Refused, a search that starts with one (`import contacts`) stays a search.
      if (args.length) return fail(`${word} takes no words`)
      return calls({ verb: 'do', action: word === 'export' || word === 'import' ? `${word}-file` : word === 'paste' ? 'paste-tree' : word })
    case 'take':
    case 'drop':
      // The home knows what waits and by which names; one that fits nothing is refused there, so `drop shadows` stays a search.
      return calls({ verb: 'do', action: word, text: rest.trim() || undefined })
    case 'time': {
      // Nothing, or exactly one month word monthOf reads; else refused, so `time sheet design` stays a search.
      if (!args.length) return calls({ verb: 'do', action: 'timesheet' })
      if (args.length === 1 && monthOf(args[0], (ctx.now ?? new Date()).getTime())) return calls({ verb: 'do', action: 'timesheet', text: args[0] })
      return fail(NOT_A_MONTH)
    }
    case 'restore':
      // `restore mine` answers the bridge's offer; else one whole number, else refused: `restore the old hero` stays a search.
      if (args.length === 1 && args[0].toLowerCase() === 'mine') return calls({ verb: 'do', action: 'restore-mine' })
      if (args.length === 1 && /^\d+$/.test(args[0])) return calls({ verb: 'do', action: 'snapshots', text: args[0] })
      return fail('restore N — or restore mine')
    case 'wire': {
      // Bare, the sheet; else exactly one of on, off, status. Anything more is refused, so `wire frames` stays a search.
      if (!args.length) return calls({ verb: 'do', action: 'wire' })
      const how = args[0].toLowerCase()
      if (args.length === 1 && (how === 'on' || how === 'off' || how === 'status')) return calls({ verb: 'do', action: 'wire', text: how })
      return fail('wire on — or wire off, wire status')
    }
    case 'mark': {
      // Exactly one path, and one that names a row: refused, `mark the hero` stays a search.
      if (!args.length) return fail('mark path')
      const hit = need(rest, 'a row to mark')
      if (!hit.ok) return fail(hit.error)
      return calls({ verb: 'mark', row: hit.node.id })
    }
    case 'yank': {
      // As mark: one path that names a row, or refused, so `yank the hero` stays a search.
      if (!args.length) return fail('yank path')
      const hit = need(rest, 'a row to yank')
      if (!hit.ok) return fail(hit.error)
      return calls({ verb: 'yank', row: hit.node.id })
    }
    case 'clock': {
      // `clock stop`, the literal word; else exactly one path to a task or subtask. Refused, `clock the hero` stays a search.
      if (args.length === 1 && args[0].toLowerCase() === 'stop') return calls({ verb: 'do', action: 'clock', text: 'stop' })
      if (!args.length) return fail('clock path — or clock stop')
      const hit = row(rest, 'clock')
      if (!hit.ok) return fail(hit.error)
      return calls({ verb: 'clock', row: hit.node.id })
    }
    case 'report': {
      // Exactly one path to a task or subtask. Refused, `report the hero` stays a search.
      if (!args.length) return fail('report path')
      const hit = row(rest, 'report')
      if (!hit.ok) return fail(hit.error)
      return calls({ verb: 'report', row: hit.node.id })
    }
    case 'put': {
      // Exactly one destination, by path as mv's is: `put it off` and `put zzz/` stay searches.
      if (args.length !== 1) return fail('put dest/')
      const hit = node(args[0])
      if (!hit.ok) return fail(hit.error)
      if (!hit.node) return fail('that is the top; give a folder or row to put into')
      return calls({ verb: 'put', dest: hit.node.id })
    }
    case 'clear':
      return { ok: true, text: '', clear: true }
    case 'pwd':
      return { ok: true, text: pathOf(doc, cwd) }
    case 'ls': {
      if (home && args.includes('-a')) return { ok: true, text: '', effect: { kind: 'dusted' } }
      const hit = node(home ? args.filter((a) => a !== '-l').join(' ') : rest)
      if (!hit.ok) return fail(hit.error)
      return { ok: true, text: listing(doc, hit.node ? hit.node.id : null) }
    }
    case 'cd': {
      // `cd inbox/`: what waits, unless a real folder has that name.
      if (isInbox(rest)) return calls({ verb: 'do', action: 'jump-inbox' })
      const hit = node(rest || '/')
      if (!hit.ok) return fail(hit.error)
      const target = hit.node ? projectOf(doc, hit.node.id) ?? null : null
      return { ok: true, text: pathOf(doc, target ? target.id : null), cwd: target ? target.id : null }
    }
    case 'mkdir': {
      const title = rest.trim()
      if (!title) return fail('mkdir what? mkdir NAME')
      if (home) return calls({ verb: 'mkdir', text: title })
      const made = addNode(doc, { parent: null, title })
      return { ok: true, text: `made ${title}/`, doc: made.doc, select: made.id }
    }
    case 'touch': {
      // The path ends at the last `/` before the first sigil word, so a `/` in `> next` text stays text.
      const sigil = home ? /(^|\s)(![^\s]*|\^[^\s]*|>)(?=\s|$)/.exec(rest) : null
      const head = sigil ? rest.slice(0, sigil.index) : rest
      const cut = head.lastIndexOf('/')
      const where = cut < 0 ? '.' : rest.slice(0, cut)
      const text = rest.slice(cut + 1).trim()
      const title = (cut < 0 ? head : head.slice(cut + 1)).trim()
      if (!title && !sigil) return fail('touch what? touch project/NAME, or touch NAME inside a project')
      const hit = node(where)
      if (!hit.ok) return fail(hit.error)
      if (!hit.node) return fail('touch where? touch project/NAME (or cd into a project first)')
      if (home) return calls({ verb: 'touch', parent: hit.node.id, text })
      const made = addNode(doc, { parent: hit.node.id, title })
      return { ok: true, text: `created ${title} in ${name(hit.node)}/`, doc: made.doc, select: made.id }
    }
    case 'mv': {
      if (args.length < 2) return fail('mv path dest/ — or mv path . to outdent')
      const above = home ? args.indexOf('--above') : -1
      if (above >= 0) {
        const a = need(args.slice(0, above).join(' '), 'something to move')
        if (!a.ok) return fail(a.error)
        const b = need(args.slice(above + 1).join(' '), 'a row to go above')
        if (!b.ok) return fail(b.error)
        if (a.node.id === b.node.id) return fail(`${name(a.node)} cannot go above itself`)
        if (a.node.parent !== b.node.parent) return fail(`${name(a.node)} and ${name(b.node)} are not siblings. mv it there first`)
        const sibs = childrenOf(doc, a.node.parent)
        const from = sibs.findIndex((n) => n.id === a.node.id)
        const to = sibs.findIndex((n) => n.id === b.node.id)
        if (to === from + 1) return { ok: true, text: `${name(a.node)} is already above ${name(b.node)}` }
        return calls({ verb: 'mv-above', row: a.node.id, above: b.node.id })
      }
      const destWord = args[args.length - 1]
      const path = args.slice(0, -1).join(' ')
      const draft = inboxAt(path, ['draft', 'note'])
      if (draft) {
        if (!draft.ok) return fail(draft.error)
        const to = node(destWord)
        if (!to.ok) return fail(to.error)
        if (draft.kind === 'note') return to.node ? calls({ verb: 'file-line', note: draft.id, dest: to.node.id }) : fail('a note goes into a folder or a task')
        return calls({ verb: 'file-draft', draft: draft.id, dest: to.node ? to.node.id : null })
      }
      if (home && !destWord.includes('/') && !['.', '..'].includes(destWord)) {
        const lane = laneFrom(destWord.replace(/^\.(?=dusted$)/i, ''))
        const exact = resolvePath(doc, cwd, destWord)
        if (lane.ok && !(exact.ok && exact.node && fold(exact.node.title) === fold(destWord))) return toLane(path, lane.lane)
        // `d` could be done or dusted, and names no row either: say which lanes, not "no such path".
        const could = LANES.filter((l) => l.startsWith(destWord.toLowerCase()))
        if (!lane.ok && could.length > 1 && !exact.ok) return fail(`which lane? ${could.join(', ')}`)
      }
      const hit = need(path, 'something to move')
      if (!hit.ok) return fail(hit.error)
      const moving = hit.node
      if (destWord === '.' || destWord === '..') {
        const next = outdentNode(doc, moving.id)
        if (next === doc) return fail(`${name(moving)} is already at the top`)
        if (home) return calls({ verb: 'mv-out', row: moving.id })
        const parent = byId(doc, moving.parent!)
        const up = parent?.parent == null ? '~' : `${name(byId(doc, parent.parent)!)}/`
        return { ok: true, text: `moved ${name(moving)} → ${up}`, doc: next, select: moving.id }
      }
      const dest = node(destWord)
      if (!dest.ok) return fail(dest.error)
      const parentId = dest.node ? dest.node.id : null
      if (home) return calls({ verb: 'mv', row: moving.id, dest: parentId })
      if (parentId === moving.id || (parentId != null && subtreeIds(doc, moving.id).includes(parentId))) {
        return fail(`cannot move ${name(moving)} into itself`)
      }
      if (moving.parent === parentId && !moving.loose) return fail(`${name(moving)} is already in ${dest.node ? name(dest.node) + '/' : '~'}`)
      const next = reparentNode(doc, moving.id, parentId)
      if (next === doc) return fail(`could not move ${name(moving)}`)
      return { ok: true, text: `moved ${name(moving)} → ${dest.node ? name(dest.node) + '/' : '~'}`, doc: next, select: moving.id }
    }
    case 'rm': {
      const recursive = args.includes('-r') || args.includes('-rf')
      const path = args.filter((a) => a !== '-r' && a !== '-rf').join(' ')
      if (!path.trim()) return fail('rm what? rm [-r] path')
      const line = inboxAt(path, ['report', 'draft', 'note'])
      if (line && !line.ok) return fail(line.error)
      if (line) return calls(line.kind === 'draft' ? { verb: 'discard-draft', draft: line.id } : line.kind === 'note' ? { verb: 'remove-note', note: line.id } : { verb: 'dismiss-report', report: line.id })
      const hit = need(path, 'something to delete')
      if (!hit.ok) return fail(hit.error)
      const inside = subtreeIds(doc, hit.node.id).length - 1
      if (inside && !recursive) return fail(`${name(hit.node)} has ${inside} ${inside === 1 ? 'child' : 'children'}; use rm -r`)
      // Checked here so the error is the shell's; the studio's own delete does the removing, with its Undo.
      if (removeNode(doc, hit.node.id) === doc) return fail(`could not delete ${name(hit.node)}`)
      if (home) return calls({ verb: 'rm', row: hit.node.id })
      return { ok: true, text: `deleted ${name(hit.node)}${inside ? ` and ${inside} inside` : ''}`, remove: hit.node.id }
    }
    case 'done':
    case 'undone': {
      const hit = need(rest)
      if (!hit.ok) return fail(hit.error)
      if (hit.node.parent == null) return fail(`${name(hit.node)}/ is a project; done takes a task or subtask`)
      if (home) return calls({ verb: word, row: hit.node.id })
      const next = setStatus(doc, hit.node.id, word === 'done' ? 'done' : 'pending')
      return { ok: true, text: `${word} ${name(hit.node)}`, doc: next, select: hit.node.id }
    }
    case 'st': {
      if (args.length < 2) return fail('st path lane — pending rnd active done dusted')
      const last = args[args.length - 1].toLowerCase()
      if (home && (last === 'next' || last === 'prev')) {
        const hit = row(args.slice(0, -1).join(' '), 'st')
        if (!hit.ok) return fail(hit.error)
        const at = TRAVEL.indexOf(laneOf(hit.node.status))
        if (at < 0) return fail(`${name(hit.node)} is dusted; give st a lane`)
        const to = TRAVEL[at + (last === 'next' ? 1 : -1)]
        if (!to) return fail(last === 'next' ? `nothing after ${LANE_LABEL[TRAVEL[at]]}` : `nothing before ${LANE_LABEL[TRAVEL[at]]}`)
        return toLane(args.slice(0, -1).join(' '), to)
      }
      const lane = laneFrom(args[args.length - 1])
      if (!lane.ok) return fail(lane.error)
      return toLane(args.slice(0, -1).join(' '), lane.lane)
    }
    case 'urgent': {
      const hit = need(rest)
      if (!hit.ok) return fail(hit.error)
      if (hit.node.parent == null) return fail(`${name(hit.node)}/ is a project; urgent takes a task or subtask`)
      if (home) return calls({ verb: 'urgent', row: hit.node.id })
      const on = !hit.node.urgent
      return { ok: true, text: `${name(hit.node)} is ${on ? 'urgent' : 'no longer urgent'}`, doc: updateNode(doc, hit.node.id, { urgent: on }), select: hit.node.id }
    }
    case 'rename': {
      if (args.length < 2) return fail('rename path "NEW NAME"')
      const title = args[args.length - 1].trim()
      if (!title) return fail('rename to what?')
      const hit = need(args.slice(0, -1).join(' '), 'something to rename')
      if (!hit.ok) return fail(hit.error)
      if (home) return calls({ verb: 'rename', row: hit.node.id, text: title })
      return { ok: true, text: `renamed ${name(hit.node)} → ${title}`, doc: updateNode(doc, hit.node.id, { title }), select: hit.node.id }
    }
    case 'open': {
      if (isInbox(rest)) return calls({ verb: 'do', action: 'more-notes' })
      const line = inboxAt(rest, ['report', 'note'])
      if (line && !line.ok) return fail(line.error)
      if (line) return calls(line.kind === 'note' ? { verb: 'open-note', note: line.id } : { verb: 'open-report', report: line.id })
      const hit = need(rest, 'a task to open')
      if (!hit.ok) return fail(hit.error)
      const card = cardOf(doc, hit.node.id)
      if (!card) return fail(`${name(hit.node)}/ is a project; open takes a task`)
      return { ok: true, text: `opened ${name(card)}`, open: card.id, select: hit.node.id }
    }
    default:
      return { ok: false, text: 'not a thing.', code: 127 }
  }
}

/* ----------------------------------------------------------------- palette */

export type PaletteKind = 'search' | 'command' | 'filter' | 'empty'

export type FilterWords = { project?: string; lane?: string; urgent?: boolean }

/** `p:homepage s:active !` — filter words, or null when any word is something else. */
export function parseFilters(text: string): FilterWords | null {
  const words = text.trim().split(/\s+/).filter(Boolean)
  if (!words.length) return null
  const out: FilterWords = {}
  for (const w of words) {
    if (w === '!') out.urgent = true
    else if (/^p:/i.test(w)) out.project = w.slice(2)
    else if (/^s:/i.test(w)) out.lane = w.slice(2)
    else return null
  }
  return out
}

/**
 * What the one input is doing: a `>` or a verb with its arguments is a
 * command, `p:` `s:` `!` words are filters, and anything else searches.
 * A verb on its own still searches, so typing "done" finds the done things;
 * the line turns into a command once there is a space after the verb.
 */
export function paletteKind(text: string): PaletteKind {
  const t = text.trim()
  if (!t) return 'empty'
  if (text.trimStart().startsWith('>')) return 'command'
  if (parseFilters(t)) return 'filter'
  const [verb] = tokenize(t)
  if (verb && isVerb(verb.toLowerCase()) && (/\s/.test(text.trim()) || ['ls', 'pwd', 'help', 'clear'].includes(verb.toLowerCase()))) return 'command'
  return 'search'
}

export type PaletteRow =
  | { kind: 'task'; id: number; title: string; project: string; where: 'title' | 'subtask' | 'description'; snippet: string }
  | { kind: 'command'; line: string }
  | { kind: 'filter'; label: string; project?: number | null; lane?: Lane | null; urgent?: boolean }
  | { kind: 'none'; label: string }

export const PALETTE_ROWS = 8

/** The rows under the one input: tasks that match, the command, or the filters the words name. */
export function paletteRows(doc: Doc, text: string): PaletteRow[] {
  const kind = paletteKind(text)
  if (kind === 'empty') return []
  if (kind === 'command') return [{ kind: 'command', line: text.trim().replace(/^>\s*/, '') }]
  if (kind === 'filter') return filterRows(doc, parseFilters(text)!)
  return taskRows(doc, text).slice(0, PALETTE_ROWS)
}

function taskRows(doc: Doc, text: string): PaletteRow[] {
  const q = text.trim().toLowerCase()
  const rows: PaletteRow[] = []
  const seen = new Set<number>()
  const snippetOf = (s: string) => {
    const at = s.toLowerCase().indexOf(q)
    const from = Math.max(0, at - 24)
    return (from > 0 ? '…' : '') + s.slice(from, at + q.length + 32).replace(/\s+/g, ' ') + (at + q.length + 32 < s.length ? '…' : '')
  }
  // Grouped by project: walk the projects in order and their cards in order.
  for (const project of projectsOf(doc)) {
    for (const n of doc.nodes) {
      if (n.parent == null || projectOf(doc, n.id)?.id !== project.id) continue
      const title = n.title.toLowerCase().includes(q)
      const body = (n.body ?? '').toLowerCase().includes(q)
      if (!title && !body) continue
      const card = cardOf(doc, n.id)
      if (!card || seen.has(card.id)) continue
      seen.add(card.id)
      const where = card.id === n.id ? (title ? 'title' : 'description') : 'subtask'
      rows.push({ kind: 'task', id: card.id, title: name(card), project: name(project), where, snippet: where === 'title' ? '' : snippetOf(where === 'subtask' ? n.title : n.body ?? '') })
    }
  }
  return rows
}

function filterRows(doc: Doc, words: FilterWords): PaletteRow[] {
  const rows: PaletteRow[] = []
  const base: { lane?: Lane | null; urgent?: boolean; project?: number | null } = {}
  let bad: string | null = null
  if (words.lane !== undefined) {
    const lane = laneFrom(words.lane)
    if (lane.ok) base.lane = lane.lane
    else if (words.lane.trim()) bad = lane.error
  }
  if (words.urgent) base.urgent = true
  if (words.project !== undefined && words.project.trim()) {
    const hit = matchChild(doc, null, words.project)
    if (hit.ok && hit.node) base.project = hit.node.id
    else if (!hit.ok && hit.error.startsWith('ambiguous')) {
      /* listed below */
    } else bad = `no project matches “${words.project}”`
  }
  const label = (extra: string) => [extra, base.lane ? `Status: ${LANE_LABEL[base.lane]}` : '', base.urgent ? 'Urgent only' : ''].filter(Boolean).join(' · ')

  if (words.project !== undefined && base.project === undefined) {
    const want = fold(words.project)
    const fits = projectsOf(doc).filter((p) => !want || fold(p.title).startsWith(want))
    if (!fits.length) return [{ kind: 'none', label: `no project matches “${words.project}”` }]
    for (const p of fits.slice(0, PALETTE_ROWS)) rows.push({ kind: 'filter', label: label(`${name(p)}/`), ...base, project: p.id })
    return rows
  }
  if (words.lane !== undefined && base.lane === undefined) {
    const w = words.lane.trim().toLowerCase()
    const fits = LANES.filter((l) => !w || l.startsWith(w))
    if (!fits.length) return [{ kind: 'none', label: bad ?? `no such lane “${words.lane}”` }]
    const project = base.project != null ? `${name(byId(doc, base.project)!)}/` : ''
    for (const l of fits) rows.push({ kind: 'filter', label: [project, `Status: ${LANE_LABEL[l]}`, base.urgent ? 'Urgent only' : ''].filter(Boolean).join(' · '), ...base, lane: l })
    return rows
  }
  if (bad) return [{ kind: 'none', label: bad }]
  const project = base.project != null ? `${name(byId(doc, base.project)!)}/` : ''
  rows.push({ kind: 'filter', label: label(project) || 'Filter', ...base })
  return rows
}
