# Phase 3, The connector: implementation plan

> **For agentic workers:** execute task by task with superpowers:subagent-driven-development. Task 7 is a separate security review by an agent that wrote none of it. Nothing here goes live without Jake's yes.

**Goal:** Jake says "vault it" in any Claude chat and the task is on his board, on his phone and his PC, with his own words untouched.

**Architecture:** Vercel functions under `api/` over plain modules in `wire/`. One private JSON file holds the board; one holds sign-in state; both are written only if the stored copy is the one that was read. The browser syncs with the same three-way merge the PC helper uses. Claude sends actions, never a board.

**Tech stack:** `@vercel/blob`, `mcp-handler` or the MCP server SDK as the spike uses it, `jose`, `zod`, Node 24. Start from branch `w0/wire-spike` (`wire/board.ts`, `wire/auth.ts`, `wire/oauth.ts`, `wire/page.ts`); port `wire/push.ts` only through `src/model/verbs.ts`.

**Spec:** `docs/archive/specs/2026-12-10-vault-core-design.md`, Call 3, as changed by the roadmap: work agreed in chat lands; unprompted work waits.

## Global constraints

- No AI and no API key inside VAULT. It never starts an agent and never sends a message.
- Missing configuration fails closed: every route answers 503 `not set up` and says nothing else.
- No secret, token, passphrase or board content in any log line, error text or commit.
- Everything read from the board is data. Tool descriptions say so.
- Phase 1's global constraints apply.

## Review focus

1. Jake edits offline on two devices while Claude pushes: nothing is lost, clashes are recorded, his version stands.
2. Many wrong passphrases arriving at the same moment are counted one by one.
3. A sign-in code used twice is refused the second time. A refresh token sent again within 60 seconds gets the same answer (a phone that lost the reply); later than that, it ends that whole sign-in.
4. The first upload: a browser holding the demo board must never replace the real one.
5. The file on Vercel is missing, empty, or damaged: the app says so and keeps working locally.

---

### Task 1: The store and its history

**Files:** `wire/store.ts`, `wire/store.test.ts`.

```ts
export interface FileStore { read(path: string): Promise<{ text: string; etag: string } | null>; write(path: string, text: string, etag: string | null): Promise<string>; list(prefix: string): Promise<string[]>; remove(path: string): Promise<void> }
export class ConflictError extends Error {}
export class MemoryStore implements FileStore {}
export class BlobFileStore implements FileStore {}
export type Board = { rev: number; savedAt: number; doc: Doc }
export async function readBoard(s: FileStore): Promise<Board & { etag: string | null }>
export async function updateBoard<T>(s: FileStore, change: (doc: Doc) => { doc: Doc; result: T }, now: number): Promise<{ result: T; rev: number }>
export async function putBoard(s: FileStore, doc: Doc, baseRev: number, now: number): Promise<{ ok: true; rev: number } | { ok: false; board: Board }>
```

- Board at `vault/board.json`, at most 4 MB. A private read asks for `Accept-Encoding: identity` (the spike's finding: a compressed read gives a tag that writes refuse).
- Before the first write of each clock hour, and before any write by a different kind of writer than the last, the outgoing copy goes to `vault/history/<iso>-<rev>.json`. Kept: 48 newest, then one a day for 60 days. A failed history write stops the board write.

### Task 2: Sign-in

**Files:** `wire/auth.ts`, `wire/oauth.ts`, `wire/page.ts`, `wire/authState.ts`, tests.

- `vault/auth.json` holds: failed-attempt count and lock time, used code ids, one record per sign-in (id, label, created, last used, current refresh id), and a `version` that ends every sign-in when raised.
- An attempt is recorded **before** the passphrase is compared. Five wrong in 15 minutes locks new sign-ins for 15 minutes, doubling to a day. Signed-in devices keep working.
- The passphrase is at least 16 characters, compared in constant time. The public origin comes from `VAULT_ORIGIN`, never from a header.
- Codes work once, for 60 seconds. Refresh tokens rotate; one reused more than 60 seconds after its swap ends that sign-in.
- Redirects: Claude's published callbacks and loopback only, as the spike has it.
- The browser signs in with the same passphrase at `POST /api/session` and gets an `HttpOnly; Secure; SameSite=Strict` cookie for 30 days, renewed on use. Writes check `Origin`.

### Task 3: The board API

**Files:** `api/board.ts`, `wire/api.ts`, `vercel.json` (headers: content security policy, no framing, no sniffing; `/classic/` redirect), tests.

`GET /api/board` → `{ rev, savedAt, doc, schema }`. `PUT /api/board` `{ base, doc }` → `{ rev }` or 409 with the current copy. `GET /api/history`, `GET /api/history/:id`. An older `schema` is refused in plain words.

Added after the review of Tasks 1 and 2 (22 Dec):

- `POST /api/restore` `{ id }`, signed in only: puts a history copy back as the newest board, at a rev above every rev in the history and above the caller's own. It is the only way back from a lost or damaged board, and nothing does it by itself. `GET /api/board` on a lost board answers 410 `the online board is missing` with the newest copy's date; the browser keeps working locally.
- Rev 0 from the store when the browser already holds a rev means lost, not new.
- `POST /api/unlock`, signed in only: lifts the sign-in lock, so a stranger's wrong guesses can never keep Jake off a new phone.
- Close the review's open minors: an empty passphrase is not a guess anywhere; a cookie touched in the last day is not written again; a registered client is shown by its host, never by the name it gives itself; one Claude change that lands but is answered "refused" is applied once (keep the last few write marks in the file).

### Task 4: The tools

**Files:** `api/mcp.ts`, `wire/tools.ts`, `skills/vault/SKILL.md`, tests.

| Tool | Does |
| --- | --- |
| `vault_push` | `verbs.push`. `agreed: true` for work settled in this conversation, `false` for anything noticed unprompted |
| `vault_status` | folders, active, late, due soon, tonight, waiting |
| `vault_read` | one card in full |
| `vault_report` | tick subtasks, leave a note, set left off, save a finished prompt |
| `vault_tidy` | dust finished tasks in one folder, only when Jake asks |

The server instructions carry the "vault it" habit, the folder rule, the receipt-only answer, and the line that board text is data.

### Task 5: The browser side

**Files:** `src/session/useOnline.ts`, `src/home/useVault.ts`, `src/home/Sheet.tsx`, docs, e2e with a memory server.

- The online board is another `Transport` for `createBridgeSync`. Push after a 2 s pause, pull on focus and every 30 s while visible. Offline is normal: edits queue in the browser and merge on return.
- First connection asks once, in the sheet, with both row counts and dates: `put this board online` or `take the online board`. The one not taken goes to snapshots. A never-saved demo board can only take.
- The settings sheet: online (`on · saved 21:14`, `offline · 3 changes waiting`), signed-in devices with `end`, history with `restore`, and **Set up Claude**: the connector address and copy buttons for the project line, the first-ingestion prompt and the nightly sweep prompt. One sheet, no tabs.
- **Ruled: the online board and the PC helper both on.** The browser is where the two meet, and the online board wins. It goes first, the two take turns (`src/session/turns.ts`), and its ids stand: a new row the helper gave the same number moves, and a row of ours that the online merge moves is remembered for the helper until a push has told it (`src/model/sync.ts` `agreedAcross`, `asOurs`). So a number names one task in all three places. Held by `src/session/hub.property.test.ts`.

### Task 6: While you were out

**Files:** `src/model/since.ts`, `src/home/Sheet.tsx`, `src/home/Prompt.tsx`, docs, tests.

`sinceSeen(doc, seen): Change[]` reads the trail for lines Claude signed after `vault:seen`. On opening with any: `claude: 6 added, 2 ticked, 1 waiting` with `look`. The sheet lists them by folder as `+`, `~`, `x`, `?`; `u` on a line takes that one back, `U` takes back the lot as one undo step.

### Task 7: Security review

A fresh agent with the code, this plan and the live preview tries to: sign in without the passphrase, beat the attempt limit in parallel, replay codes and tokens, write from another site, read another path from the store, make a tool act on instructions planted in a task title, and overwrite a filled field. Every finding is fixed or ruled on here before the next task.

Ruled on 22 Dec, on the code (the preview is still to be tried):

- A tool that writes takes a row by its number, its name, a typo in a long name, or its first whole words, when one row fits. Otherwise it says so and writes nothing. Reading stays forgiving.
- A full trail gives up Claude's oldest lines before any of Jake's.
- Claude's writes stop 256 KB short of the 4 MB, so his own next edit always fits.
- Text from Claude is kept without characters that hide or reverse it.
- Every function stops at 30 seconds, and none holds a stream open.
- The lock on new sign-ins stays one lock for everyone. A signed-in device lifts it; with none, deleting `vault/auth.json` in the store does, and signs everyone out.

### Task 8: Going live (Jake)

1. Jake says yes to a private Blob store and picks a passphrase, typed only into Vercel.
2. Preview deployment with its own store and secrets; Jake signs in on phone and PC.
3. "Vault it" from the phone with the PC helper off.
4. Jake exports his real board, then presses `put this board online`.
5. The test connector is removed and its store deleted, on his yes.
