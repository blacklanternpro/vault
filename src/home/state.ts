import type { Clip } from '../model/clip'
import { byId } from '../model/doc'
import type { Doc, Lane } from '../model/types'

/*
 * The home's UI state: which side is open, where the keys go, which row the
 * cursor is on, what is being typed. Pure: the reducer takes an event and
 * gives a new state back; the board data itself lives in the Doc, never here.
 */

/** Which side is open. */
export type Face = 'board' | 'tree'
/** Where the keys go. `prompt` is the prompt line (a text field). */
export type Zone = 'tree' | 'board' | 'drawer' | 'prompt'

export type Edit =
  | { kind: 'rename'; id: number }
  /** parent null = a new folder; with a lane, a task with no folder in scope (`unsorted/`, unless its line names one) */
  | { kind: 'new'; parent: number | null; before: number | null; lane?: Lane }
  | { kind: 'field'; id: number; field: 'due' | 'start' | 'next' | 'leftOff' | 'link' | 'body' | 'prompt' | 'note' }

/** `keep`: about Jake's own board being at risk, so nothing that stands on the prompt line comes back over it. */
export type Say = { text: string; code: 0 | 1 | 127; keep?: true; act?: { label: string; run: () => void } }

/** What the one slide-in sheet shows (src/home/Sheet.tsx). `month` is `YYYY-MM`; `id` is the report's card; `report` names the one waiting in inbox/ that it shows (`id` null: it has no task), absent for a pasted one; `note` is the note read in full. */
export type SheetView = { kind: 'settings' } | { kind: 'snapshots' } | { kind: 'wire' } | { kind: 'online' } | { kind: 'claude' } | { kind: 'since' } | { kind: 'time'; month: string } | { kind: 'review' } | { kind: 'report'; id: number | null; report?: string } | { kind: 'note'; note: string }

export type Ui = {
  face: Face
  zone: Zone
  cursor: number | null
  /** The folder the board is focused on (project focus); null is `~`. */
  cwd: number | null
  /** The task card that is open. */
  open: number | null
  /** Which opening of the card this is: another number for another task, the same when only the open task's id moved, so what is being typed in it stays. */
  card: number
  folded: readonly number[]
  dusted: boolean
  edit: Edit | null
  /** What is typed on the prompt line. */
  line: string
  /** `all` = the keys sheet; x = y = -1 means "at the cursor row". */
  menu: { id: number | null; x: number; y: number; all?: boolean } | null
  /** The row being moved with `m`. */
  picker: number | null
  /** `rows`: asked with rows marked, so `count` is every row that goes (VOICE `rm-rows`). */
  confirm: { id: number; count: number; rows?: true } | null
  say: Say | null
  /** The slide-in sheet, where the task card slides in; never open with it. */
  sheet: SheetView | null
  /**
   * An offer that must not be lost (the bridge's `restore mine`, its `redo`):
   * its own mark on the prompt line. A `say` never touches it; it stays until
   * it is answered or the board changes.
   */
  offer: Say | null
  /** The marked rows: an action aimed at one of them acts on them all (actions.ts `performBatch`). */
  marks: readonly number[]
  /** What was yanked last, for `p` and `P`: copies to make, never ids, so it outlives the rows it came from. */
  clip: Clip | null
  /** The line in inbox/ the keys are on (a note's id, or a report's key: inbox.ts): never with a cursor row; `y` and `n` answer a change, `Enter` opens a report, `m` files a draft or a note, `x` drops any of the three. */
  draft: string | null
  /** Every note in inbox/ shows, not only the first few. */
  notes: boolean
  /** The draft or note `m` is filing: the filing picker is open on it (a picker level, as `picker` is). */
  filing: string | null
}

export const INITIAL_UI: Ui = {
  face: 'board',
  zone: 'board',
  cursor: null,
  cwd: null,
  open: null,
  card: 0,
  folded: [],
  dusted: false,
  edit: null,
  line: '',
  menu: null,
  picker: null,
  confirm: null,
  say: null,
  sheet: null,
  offer: null,
  marks: [],
  clip: null,
  draft: null,
  notes: false,
  filing: null,
}

export type UiEvent =
  | { type: 'cursor'; id: number | null; zone?: Zone }
  | { type: 'face'; face: Face }
  | { type: 'zone'; zone: Zone }
  /** With `doc`, an id that is not a folder is ignored. */
  | { type: 'cwd'; id: number | null; doc?: Doc }
  | { type: 'open'; id: number | null }
  /** A merge moved ids of yours (old → new): whatever points at those rows follows. */
  | { type: 'moved'; ids: ReadonlyMap<number, number> }
  | { type: 'fold'; id: number; folded: boolean }
  | { type: 'dusted'; show: boolean }
  | { type: 'edit'; edit: Edit | null }
  | { type: 'line'; text: string }
  | { type: 'menu'; menu: Ui['menu'] }
  | { type: 'picker'; id: number | null }
  | { type: 'confirm'; confirm: Ui['confirm'] }
  | { type: 'say'; say: Say | null }
  /** Puts up the standing offer, or (null) takes it down. */
  | { type: 'offer'; say: Say | null }
  /** Sets the marked rows; empty clears them. */
  | { type: 'marks'; ids: readonly number[] }
  /** Holds what was yanked (a newer yank replaces it), or (null) lets it go. */
  | { type: 'clip'; clip: Clip | null }
  /** The keys go to a draft (closing the task card, the cursor off its row), or (null) leave it. */
  | { type: 'draft'; id: string | null }
  /** Every note in inbox/ shows from here on. */
  | { type: 'notes' }
  /** The filing picker opens on a draft or a note, or (null) closes. */
  | { type: 'filing'; id: string | null }
  /** A view opens the sheet and closes the task card, the menu, the picker and a field; null closes it. */
  | { type: 'sheet'; sheet: SheetView | null }
  /**
   * The board was replaced (an import, a snapshot restore): whatever pointed
   * into the old one goes (cursor, task card, folder, field, picker, confirm,
   * menu, sheet, the offer made on it, the marks, the draft the keys were on and
   * the filing picker) and the keys go back to the open side.
   * What was yanked stays: it holds copies, never ids, so it can be put on the new board.
   * Later tasks add what else it drops.
   */
  | { type: 'reset' }
  /** The doc or the reports waiting (`reports`, by key) changed: drop whatever points at a row, a draft or a report that is gone. */
  | { type: 'settle'; doc: Doc; reports?: readonly string[] }
  /** Back out one level: confirm or menu → edit → picker (or filing) → task card or sheet → marks → line → cwd. */
  | { type: 'escape' }

const isFolder = (doc: Doc, id: number) => byId(doc, id)?.parent === null

export function reduce(ui: Ui, e: UiEvent): Ui {
  switch (e.type) {
    case 'cursor':
      return { ...ui, cursor: e.id, zone: e.zone ?? ui.zone, draft: null }
    case 'face':
      return { ...ui, face: e.face, zone: e.face }
    case 'zone':
      return { ...ui, zone: e.zone }
    case 'cwd':
      if (e.id != null && e.doc && !isFolder(e.doc, e.id)) return ui
      return { ...ui, cwd: e.id }
    case 'open':
      return e.id == null ? { ...ui, open: null, zone: ui.face } : { ...ui, open: e.id, card: e.id === ui.open ? ui.card : ui.card + 1, cursor: e.id, zone: 'drawer', sheet: null, draft: null }
    case 'moved':
      return follow(ui, e.ids)
    case 'fold': {
      const has = ui.folded.includes(e.id)
      if (has === e.folded) return ui
      return { ...ui, folded: e.folded ? [...ui.folded, e.id] : ui.folded.filter((f) => f !== e.id) }
    }
    case 'dusted':
      return { ...ui, dusted: e.show }
    case 'edit':
      return { ...ui, edit: e.edit }
    case 'line':
      return { ...ui, line: e.text }
    case 'menu':
      return { ...ui, menu: e.menu }
    case 'picker':
      return { ...ui, picker: e.id }
    case 'confirm':
      return { ...ui, confirm: e.confirm }
    case 'say':
      return { ...ui, say: e.say }
    case 'offer':
      return { ...ui, offer: e.say }
    case 'marks':
      return !e.ids.length && !ui.marks.length ? ui : { ...ui, marks: e.ids }
    case 'clip':
      return { ...ui, clip: e.clip }
    case 'draft':
      // The keys leave the task card with it; the prompt line keeps them (a command named the draft).
      return e.id == null ? { ...ui, draft: null } : { ...ui, draft: e.id, cursor: null, open: null, zone: ui.zone === 'drawer' ? ui.face : ui.zone }
    case 'notes':
      return { ...ui, notes: true }
    case 'filing':
      return { ...ui, filing: e.id }
    case 'sheet':
      // Nothing stays open beneath it with its keys blocked.
      return e.sheet ? { ...ui, sheet: e.sheet, open: null, menu: null, picker: null, filing: null, edit: null, zone: ui.face } : { ...ui, sheet: null }
    case 'reset':
      return { ...ui, cursor: null, open: null, cwd: null, edit: null, picker: null, confirm: null, menu: null, sheet: null, offer: null, marks: [], draft: null, notes: false, filing: null, zone: ui.face }
    case 'settle':
      return settle(ui, e.doc, e.reports ?? [])
    case 'escape':
      return escape(ui)
  }
}

function escape(ui: Ui): Ui {
  if (ui.confirm || ui.menu) return { ...ui, confirm: null, menu: null }
  if (ui.edit) return { ...ui, edit: null }
  if (ui.picker != null || ui.filing != null) return { ...ui, picker: null, filing: null }
  if (ui.open != null || ui.sheet) return { ...ui, open: null, sheet: null, zone: ui.face }
  if (ui.marks.length) return { ...ui, marks: [] }
  if (ui.line) return { ...ui, line: '' }
  if (ui.cwd != null) return { ...ui, cwd: null }
  return ui
}

function follow(ui: Ui, ids: ReadonlyMap<number, number>): Ui {
  const to = <T extends number | null>(id: T) => (id == null ? id : (ids.get(id) ?? id)) as T
  const { edit, menu, confirm, sheet } = ui
  return {
    ...ui,
    cursor: to(ui.cursor),
    cwd: to(ui.cwd),
    open: to(ui.open),
    picker: to(ui.picker),
    folded: ui.folded.map(to),
    marks: ui.marks.map(to),
    edit: edit && (edit.kind === 'new' ? { ...edit, parent: to(edit.parent), before: to(edit.before) } : { ...edit, id: to(edit.id) }),
    menu: menu && { ...menu, id: to(menu.id) },
    confirm: confirm && { ...confirm, id: to(confirm.id) },
    sheet: sheet?.kind === 'report' ? { ...sheet, id: to(sheet.id) } : sheet,
  }
}

/** The rows an edit hangs on; the edit goes when any of them does. */
function editAnchors(edit: Edit): number[] {
  if (edit.kind !== 'new') return [edit.id]
  return [edit.parent, edit.before].filter((id): id is number => id != null)
}

function settle(ui: Ui, doc: Doc, reports: readonly string[]): Ui {
  const has = (id: number) => byId(doc, id) !== undefined
  const next: Ui = { ...ui }
  let changed = false
  const drop = <K extends keyof Ui>(key: K, value: Ui[K]) => {
    next[key] = value
    changed = true
  }
  if (ui.cursor != null && !has(ui.cursor)) drop('cursor', null)
  if (ui.open != null && !has(ui.open)) {
    drop('open', null)
    if (ui.zone === 'drawer') drop('zone', ui.face)
  }
  if (ui.edit && !editAnchors(ui.edit).every(has)) drop('edit', null)
  if (ui.cwd != null && !(has(ui.cwd) && isFolder(doc, ui.cwd))) drop('cwd', null)
  if (ui.picker != null && !has(ui.picker)) drop('picker', null)
  if (ui.confirm && !has(ui.confirm.id)) drop('confirm', null)
  if (ui.menu && ui.menu.id != null && !has(ui.menu.id)) drop('menu', null)
  // A waiting report outlives its task (the sheet then shows its words), but not its own answer.
  if (ui.sheet?.kind === 'report' && !(ui.sheet.report ? reports.includes(ui.sheet.report) : ui.sheet.id != null && has(ui.sheet.id))) drop('sheet', null)
  const note = (id: string) => doc.notes.some((n) => n.id === id)
  if (ui.sheet?.kind === 'note' && !note(ui.sheet.note)) drop('sheet', null)
  const folded = ui.folded.filter(has)
  if (folded.length !== ui.folded.length) drop('folded', folded)
  const marks = ui.marks.filter(has)
  if (marks.length !== ui.marks.length) drop('marks', marks)
  if (ui.draft != null && !note(ui.draft) && !reports.includes(ui.draft)) drop('draft', null)
  if (ui.filing != null && !note(ui.filing)) drop('filing', null)
  return changed ? next : ui
}
