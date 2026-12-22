import { describe, expect, it } from 'vitest'
import { notSetUp, openWire } from './env'
import { handleOAuth } from './oauth'
import { handleSession } from './session'

const ENV = { VAULT_PASSPHRASE: 'p'.repeat(16), VAULT_SECRET: 's'.repeat(32), VAULT_ORIGIN: 'https://vault.example', BLOB_READ_WRITE_TOKEN: 'test-token' }

describe('openWire', () => {
  it('opens when everything is there', () => {
    expect(openWire(ENV)).toMatchObject({ origin: 'https://vault.example', passphrase: ENV.VAULT_PASSPHRASE })
    expect(openWire({ ...ENV, VAULT_ORIGIN: 'https://vault.example/' })?.origin).toBe('https://vault.example')
    expect(openWire({ ...ENV, VAULT_ORIGIN: 'http://localhost:4184' })?.origin).toBe('http://localhost:4184')
  })
  it.each<[string, Record<string, string | undefined>]>([
    ['no passphrase', { VAULT_PASSPHRASE: undefined }],
    ['a passphrase of 15', { VAULT_PASSPHRASE: 'p'.repeat(15) }],
    ['no secret', { VAULT_SECRET: undefined }],
    ['a secret of 31', { VAULT_SECRET: 's'.repeat(31) }],
    ['no blob token', { BLOB_READ_WRITE_TOKEN: '' }],
    ['no origin', { VAULT_ORIGIN: undefined }],
    ['an origin that is no address', { VAULT_ORIGIN: 'vault.example' }],
    ['an origin with a path', { VAULT_ORIGIN: 'https://vault.example/app' }],
    ['an origin over plain http', { VAULT_ORIGIN: 'http://vault.example' }],
  ])('is not set up with %s', (_name, over) => {
    expect(openWire({ ...ENV, ...over })).toBeNull()
  })
})

describe('not set up', () => {
  it('is all any route says', async () => {
    const at = (path: string, method = 'GET') => new Request(`https://vault.example${path}`, { method })
    const answers = [
      notSetUp(),
      await handleSession(at('/api/session', 'POST'), null),
      ...(await Promise.all(['prm', 'as', 'register', 'authorize', 'token', 'nope', null].flatMap((op) => ['GET', 'POST', 'OPTIONS'].map((m) => handleOAuth(at('/x', m), op, null))))),
    ]
    for (const res of answers) {
      expect(res.status).toBe(503)
      expect(await res.text()).toBe('not set up')
    }
  })
})
