import { BRIDGE_BASE_KEY } from './bridge.js'
import { sanitizeDoc } from './doc.js'
import { ONLINE_BASE_KEY } from './online.js'
import { looksLikeSpeck, parseLegacy } from './legacy.js'
import { seedDoc } from './seed.js'
import type { Doc } from './types.js'

/*
 * Persistence. The board is one JSON document in localStorage, wrapped in a
 * versioned envelope. Around it:
 *   - rolling snapshots (at most one every ten minutes; which are kept, and
 *     how far back they reach: `keepSnapshots`),
 *   - first-run migration from the old SPECK text save, which is left untouched,
 *   - an unreadable save is set aside rather than overwritten, and the newest
 *     snapshot loads in its place,
 *   - export/import as a JSON file, which is the real backup: localStorage can
 *     be cleared by the browser along with everything in it.
 *
 * Beside the board, under keys of their own: when it was last left
 * (`vault:seen`) and last exported (`vault:exported`). Neither is an edit, so
 * neither is written into the board, where it would reach the other tabs.
 */

export const DOC_KEY = 'vault:doc'
export const BACKUP_KEY = 'vault:backups'
export const SEEN_KEY = 'vault:seen'
export const EXPORTED_KEY = 'vault:exported'
const PERSIST_KEY = 'vault:persist-asked'
export const LEGACY_KEYS = ['speck-os-v2', 'speck-os-v1'] as const
const VERSION = 1
const BACKUP_EVERY_MS = 10 * 60 * 1000
const DAY_MS = 86_400_000

type Envelope = { app: 'vault'; version: number; savedAt: number; doc: Doc }
export type Backup = { at: number; doc: Doc }

export type LoadResult = {
  doc: Doc
  origin: 'saved' | 'migrated' | 'backup' | 'seed'
  /** Something the person should be told on load, or nothing. */
  notice?: string
  /**
   * The saved board could not be read and there was no room to set it aside,
   * so it is still sitting under its own key: the shell must not save over it
   * until the person says so.
   */
  holdSave?: boolean
}

function storage(): Storage | null {
  try {
    const s = window.localStorage
    s.getItem(DOC_KEY)
    return s
  } catch {
    return null
  }
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const

/** A snapshot's time as VOICE writes it: `21:04 14 Nov` — 24-hour, local; the month is spelled out here, never read from the browser's locale. */
export function snapStamp(at: number): string {
  const d = new Date(at)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${p(d.getHours())}:${p(d.getMinutes())} ${d.getDate()} ${MONTHS[d.getMonth()]}`
}

function stamp(at: number): string {
  return new Date(at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
}

/** Reads a saved or exported document: an envelope, or a bare { nodes, notes }. Throws if it is neither. */
export function readDoc(raw: string): Doc {
  const parsed: unknown = JSON.parse(raw)
  if (parsed && typeof parsed === 'object' && 'doc' in parsed) return sanitizeDoc((parsed as Envelope).doc)
  return sanitizeDoc(parsed)
}

export function envelope(doc: Doc): string {
  const env: Envelope = { app: 'vault', version: VERSION, savedAt: Date.now(), doc }
  return JSON.stringify(env)
}

/* ----------------------------------------------------------------- backups */

export function listBackups(): Backup[] {
  const s = storage()
  if (!s) return []
  try {
    const raw = s.getItem(BACKUP_KEY)
    if (!raw) return []
    const list: unknown = JSON.parse(raw)
    if (!Array.isArray(list)) return []
    const out: Backup[] = []
    for (const item of list) {
      try {
        if (item && typeof item.at === 'number') out.push({ at: item.at, doc: sanitizeDoc(item.doc) })
      } catch {
        /* skip a damaged snapshot, keep the rest */
      }
    }
    return out.sort((a, b) => b.at - a.at)
  } catch {
    return []
  }
}

/** When the last snapshot was taken, kept under its own tiny key so the every-save check never parses the snapshots. */
const BACKUP_AT_KEY = 'vault:backups:at'

/** What the newest snapshot's time was last written as (`vault:backups:at`), or null: the key a cache of the list can hang on. */
export function backupsStamp(): string | null {
  try {
    return storage()?.getItem(BACKUP_AT_KEY) ?? null
  } catch {
    return null
  }
}

/** A local calendar day as a whole number, one more each day (never 24-hour steps, so a clock change cannot shift it). */
function localDay(at: number): number {
  const d = new Date(at)
  return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY_MS)
}

/** The calendar week (Monday to Sunday) a local day is in. Day 0, 1 Jan 1970, was a Thursday. */
const weekOf = (day: number): number => Math.floor((day + 3) / 7)

/**
 * The snapshots worth keeping, newest first: the newest 10, then the newest of
 * each local day for 14 days, then the newest of each week for 8 weeks. Weeks
 * are the calendar's, so what one pruning keeps the next one keeps too.
 */
export function keepSnapshots(list: Backup[], now: number): Backup[] {
  const today = localDay(now)
  const days = new Set<number>()
  const weeks = new Set<number>()
  return [...list]
    .sort((a, b) => b.at - a.at)
    .filter((b, i) => {
      const day = localDay(b.at)
      const week = weekOf(day)
      const ofDay = today - day < 14 && !days.has(day)
      const ofWeek = weekOf(today) - week < 8 && !weeks.has(week)
      days.add(day)
      weeks.add(week)
      return i < 10 || ofDay || ofWeek
    })
}

/** Half of them, for room: every other one goes, so the newest stays and the reach back is thinned, not cut off. */
function thin(list: Backup[]): Backup[] {
  return list.length < 2 ? [] : list.filter((_, i) => i % 2 === 0)
}

function latestSnapshotAt(s: Storage): number | null {
  const at = Number(s.getItem(BACKUP_AT_KEY))
  if (at > 0) return at
  try {
    const raw = s.getItem(BACKUP_KEY)
    const list: unknown = raw ? JSON.parse(raw) : []
    return Array.isArray(list) && typeof list[0]?.at === 'number' ? list[0].at : null
  } catch {
    return null
  }
}

/** Writes the list, thinned until it fits; `at` is when the last one was taken. Says what was kept, and whether some had to go for room. */
function writeBackups(s: Storage, list: Backup[], at: number): { kept: Backup[]; trimmed: boolean } {
  let keep = keepSnapshots(list, Date.now())
  let trimmed = false
  while (keep.length) {
    try {
      s.setItem(BACKUP_KEY, JSON.stringify(keep))
      // When one was last taken, not the first one's own time: after the clock was put back, that one is still to come.
      s.setItem(BACKUP_AT_KEY, String(at))
      return { kept: keep, trimmed }
    } catch {
      // Out of room: thin the snapshots and try again.
      keep = thin(keep)
      trimmed = true
    }
  }
  s.removeItem(BACKUP_KEY)
  s.removeItem(BACKUP_AT_KEY)
  return { kept: [], trimmed }
}

function putBack(s: Storage, [list, at]: [string | null, string | null]): void {
  try {
    if (list != null) s.setItem(BACKUP_KEY, list)
    if (at != null) s.setItem(BACKUP_AT_KEY, at)
  } catch {
    /* another tab took the room meanwhile */
  }
}

/**
 * Snapshots are the one thing of ours that can give way when storage is full.
 * Thins them by half (then half again) until `attempt` succeeds, and says
 * whether it had to. False, with the snapshots as they were, if even with
 * none left it does not.
 */
function makeRoom(s: Storage, attempt: () => void): SaveResult {
  // Read only once it is out of room: reading means parsing every snapshot, and most saves fit.
  let list: Backup[] | null = null
  /** The snapshots as they were: put back when even their room is not enough, or a refused save would cost them too. */
  let was: [string | null, string | null] = [null, null]
  for (;;) {
    try {
      attempt()
      return list ? 'trimmed' : true
    } catch {
      if (!list) {
        list = listBackups()
        was = [s.getItem(BACKUP_KEY), s.getItem(BACKUP_AT_KEY)]
      }
      if (!list.length) {
        putBack(s, was)
        return false
      }
      list = thin(list)
      writeBackups(s, list, Number(was[1]) || (list[0]?.at ?? 0))
    }
  }
}

/**
 * Snapshots the doc, unless one was taken in the last ten minutes (or `force`).
 * True when the doc is the newest snapshot afterwards (taken now, or already
 * there), so a caller can say "yours is in snapshots" only when it is.
 */
export function snapshot(doc: Doc, force = false): boolean {
  return takeSnapshot(doc, force).newest
}

/** `snapshot`, and whether others had to go to fit it. */
function takeSnapshot(doc: Doc, force = false): { newest: boolean; trimmed: boolean } {
  const s = storage()
  const no = { newest: false, trimmed: false }
  if (!s || doc.nodes.length + doc.notes.length === 0) return no
  const at = latestSnapshotAt(s)
  // The every-save path: decided from one tiny key, without parsing the snapshots.
  // A last one still to come means the clock was put back: due, or there would be none until then.
  const since = at == null ? Infinity : Date.now() - at
  if (!force && since >= 0 && since < BACKUP_EVERY_MS) return no
  const list = listBackups()
  const latest = list[0]
  if (latest && JSON.stringify(latest.doc) === JSON.stringify(doc)) return { newest: true, trimmed: false }
  const now = Date.now()
  const { kept, trimmed } = writeBackups(s, [{ at: now, doc }, ...list], now)
  return { newest: kept.some((b) => b.at === now), trimmed }
}

/* -------------------------------------------------------------- load / save */

export function load(): LoadResult {
  const s = storage()
  if (!s) {
    return {
      doc: seedDoc(),
      origin: 'seed',
      notice: "This browser won't let VAULT save. Changes last until the tab closes — use Export to keep them.",
    }
  }

  const raw = s.getItem(DOC_KEY)
  if (raw != null) {
    try {
      const doc = readDoc(raw)
      snapshot(doc)
      return { doc, origin: 'saved' }
    } catch {
      // What was agreed with the bridge (and with the online board) goes with the board it was agreed on: against it, the older board loaded here would read as an edit, and be pushed over the bridge's good copy.
      s.removeItem(BRIDGE_BASE_KEY)
      s.removeItem(ONLINE_BASE_KEY)
      // Never overwrite what we could not read: park it (making room if we must), then fall back to the newest snapshot.
      const list = listBackups()
      // One dated in the future was taken before the clock was put back, so it is not the newest.
      const latest = list.find((b) => b.at <= Date.now()) ?? list[0]
      const parked = makeRoom(s, () => s.setItem(`vault:unreadable:${Date.now()}`, raw))
      const kept = parked
        ? 'The unreadable copy has been kept aside.'
        : "Browser storage is too full to set the unreadable copy aside, so VAULT won't save over it until you say so. Export a copy of this board first."
      if (latest) {
        return {
          doc: latest.doc,
          origin: 'backup',
          notice: `Your saved board couldn't be read, so the snapshot from ${stamp(latest.at)} was loaded. ${kept}`,
          holdSave: !parked,
        }
      }
      return {
        doc: seedDoc(),
        origin: 'seed',
        notice: `Your saved board couldn't be read and there was no snapshot to fall back on. ${kept}`,
        holdSave: !parked,
      }
    }
  }

  for (const key of LEGACY_KEYS) {
    const legacy = s.getItem(key)
    if (!legacy || !looksLikeSpeck(legacy)) continue
    const doc = parseLegacy(legacy)
    if (doc.nodes.length === 0) continue
    snapshot(doc, true)
    return {
      doc,
      origin: 'migrated',
      notice: `Brought across ${doc.nodes.length} items and ${doc.notes.length} notes from the old save. The old save is left as it was.`,
    }
  }

  return { doc: seedDoc(), origin: 'seed' }
}

/** `'trimmed'`: saved, and snapshots had to go to make room for it. */
export type SaveResult = boolean | 'trimmed'

/** Writes the doc. Returns false when the browser refused, and `'trimmed'` when snapshots were dropped to fit, so the shell can say so. */
export function save(doc: Doc): SaveResult {
  const s = storage()
  if (!s) return false
  const body = envelope(doc)
  // The board always wins over old snapshots for space.
  const saved = makeRoom(s, () => s.setItem(DOC_KEY, body))
  if (!saved) return false
  try {
    if (takeSnapshot(doc).trimmed) return 'trimmed'
  } catch {
    /* a snapshot that does not fit is not worth failing a save over */
  }
  return saved
}

/* ------------------------------------------------------ beside the board */

function readStamp(key: string): number | null {
  try {
    const at = Number(storage()?.getItem(key))
    return Number.isFinite(at) && at > 0 ? at : null
  } catch {
    return null
  }
}

function writeStamp(key: string, at: number): void {
  try {
    storage()?.setItem(key, String(at))
  } catch {
    /* no room for a stamp: the last one stands */
  }
}

/** When this browser last left the board, ms since epoch; an old board's own stamp when there is none yet. */
export function readSeen(doc: Doc): number | null {
  return readStamp(SEEN_KEY) ?? doc.lastSeen ?? null
}

export function writeSeen(at: number): void {
  writeStamp(SEEN_KEY, at)
}

/** When this browser last wrote the board to a file, or null. */
export function lastExport(): number | null {
  return readStamp(EXPORTED_KEY)
}

export function noteExport(at: number): void {
  writeStamp(EXPORTED_KEY, at)
}

/** The last export as VOICE writes it, by the local calendar: `exported today`, `exported yesterday`, `exported 9 days ago`, `never exported`. */
export function exportedWord(at: number | null, now: number): string {
  if (at === null) return 'never exported'
  const days = localDay(now) - localDay(at)
  return `exported ${days < 1 ? 'today' : days === 1 ? 'yesterday' : `${days} days ago`}`
}

/** Asks the browser, once ever, not to clear this site's storage when it runs short. The answer changes nothing here, so it is not read. */
export function askToPersist(): void {
  try {
    const s = storage()
    if (!s || s.getItem(PERSIST_KEY)) return
    s.setItem(PERSIST_KEY, '1')
    void navigator.storage?.persist?.().catch(() => {})
  } catch {
    /* not asked: the board is saved all the same */
  }
}

/** The board in a saved text, or null when there is none or it cannot be read. */
function readable(raw: string | null): Doc | null {
  try {
    return raw == null ? null : readDoc(raw)
  } catch {
    return null
  }
}

/** The board on disk now, or null when there is none to read. */
export function onDisk(): Doc | null {
  try {
    return readable(storage()?.getItem(DOC_KEY) ?? null)
  } catch {
    return null
  }
}

/**
 * Around another tab's save, for `planTab`: what was on disk before it, and
 * what is there now if someone has saved since. Read only when asked: most
 * saves need neither.
 */
export type SavedAround = { before: () => Doc | null; since: () => Doc | null }

/** Calls back when another tab saves, with the doc it saved. */
export function subscribe(onChange: (doc: Doc, around: SavedAround) => void): () => void {
  const handler = (e: StorageEvent) => {
    if (e.key !== DOC_KEY || e.newValue == null) return
    // What we cannot read is not taken: keep what we have.
    const doc = readable(e.newValue)
    if (doc) onChange(doc, { before: () => readable(e.oldValue), since: () => (storage()?.getItem(DOC_KEY) === e.newValue ? null : onDisk()) })
  }
  window.addEventListener('storage', handler)
  return () => window.removeEventListener('storage', handler)
}

/* ---------------------------------------------------------- export / import */

export function exportFileName(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `vault-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}.json`
}

const MIB = 1024 * 1024

/** A file's size as VOICE writes it: `0 KB`, `184 KB` (rounded up, so a file is never `0 KB` unless empty), `5.0 MB` from 1 MiB. */
export function sizeLabel(bytes: number): string {
  if (bytes >= MIB) return `${(bytes / MIB).toFixed(1)} MB`
  return `${Math.ceil(Math.max(0, bytes) / 1024)} KB`
}

export function exportText(doc: Doc): string {
  const env: Envelope = { app: 'vault', version: VERSION, savedAt: Date.now(), doc }
  return JSON.stringify(env, null, 2)
}

/** Accepts a VAULT export, a bare doc, or an old SPECK text save. */
export function importText(text: string): Doc {
  const trimmed = text.trim()
  if (trimmed.startsWith('{')) return readDoc(trimmed)
  if (looksLikeSpeck(trimmed)) return parseLegacy(trimmed)
  throw new Error("That file isn't a VAULT export or an old SPECK save.")
}
