import { deriveKeys, type Keys } from './auth.js'
import { BlobFileStore, type FileStore } from './store.js'

/*
 * What the connector needs from its environment. All of it, or it is not set up
 * and every route says so and nothing else.
 *
 *   VAULT_PASSPHRASE       what Jake types to sign in, 16 characters or more
 *   VAULT_SECRET           signs the tokens, 32 characters or more; changing it signs everyone out
 *   VAULT_ORIGIN           the public address, https://…, no path
 *   BLOB_READ_WRITE_TOKEN  the private Blob store; Vercel sets it
 */

/** Everything a route needs. Tests build their own, on a MemoryStore. */
export type Wire = {
  origin: string
  passphrase: string
  keys: Keys
  store: FileStore
  /** The clock, in ms. */
  now?: () => number
  /** Fetches a client's metadata document. */
  fetchImpl?: typeof fetch
}

export const MIN_PASSPHRASE = 16
export const MIN_SECRET = 32

/** The origin exactly as a browser writes it: https, or http on this computer. Null for anything more or less. */
function originFrom(value: string): string | null {
  try {
    const u = new URL(value)
    const local = u.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname)
    return (u.protocol === 'https:' || local) && u.href === `${u.origin}/` ? u.origin : null
  } catch {
    return null
  }
}

/** Null when anything is missing or too short. It never says which. */
export function openWire(env: Record<string, string | undefined> = process.env): Wire | null {
  const { VAULT_PASSPHRASE: passphrase = '', VAULT_SECRET: secret = '', VAULT_ORIGIN = '', BLOB_READ_WRITE_TOKEN: token = '' } = env
  const origin = originFrom(VAULT_ORIGIN)
  if (passphrase.length < MIN_PASSPHRASE || secret.length < MIN_SECRET || !origin || !token) return null
  return { origin, passphrase, keys: deriveKeys(secret), store: new BlobFileStore(token) }
}

export function notSetUp(): Response {
  return new Response('not set up', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } })
}
