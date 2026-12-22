import { Client, StreamableHTTPClientTransport, UnauthorizedError, type OAuthClientProvider } from '@modelcontextprotocol/client'

/*
 * Claude, for tests: a real MCP client over HTTP that signs in through the
 * passphrase page as Claude does, with Jake at the page.
 */

const CALLBACK = 'https://claude.ai/api/mcp/auth_callback'

/** What Claude keeps, and Jake at the page: he reads it and types the passphrase. */
export class Signing implements OAuthClientProvider {
  callback: URLSearchParams | null = null
  private info: Awaited<ReturnType<OAuthClientProvider['clientInformation']>>
  private kept: Awaited<ReturnType<OAuthClientProvider['tokens']>>
  private verifier = ''
  private readonly passphrase: string
  readonly redirectUrl = CALLBACK
  readonly clientMetadata = { redirect_uris: [CALLBACK], client_name: 'Claude', token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'] }
  constructor(passphrase: string) {
    this.passphrase = passphrase
  }
  state = () => 'st-1'
  clientInformation = () => this.info
  saveClientInformation: NonNullable<OAuthClientProvider['saveClientInformation']> = (info) => void (this.info = info)
  tokens = () => this.kept
  saveTokens: OAuthClientProvider['saveTokens'] = (tokens) => void (this.kept = tokens)
  saveCodeVerifier = (v: string) => void (this.verifier = v)
  codeVerifier = () => this.verifier
  async redirectToAuthorization(url: URL) {
    const page = await (await fetch(url)).text()
    const txn = /name="txn" value="([^"]+)"/.exec(page)![1]
    const res = await fetch(new URL('/authorize', url), { method: 'POST', body: new URLSearchParams({ txn, passphrase: this.passphrase }), redirect: 'manual' })
    this.callback = new URL(res.headers.get('location')!).searchParams
  }
}

/** Connects as Claude does: refused, sent to the page, back with a code, in. */
export async function connectClaude(origin: string, passphrase: string): Promise<{ client: Client; signing: Signing }> {
  const url = new URL('/api/mcp', origin)
  const signing = new Signing(passphrase)
  const first = new StreamableHTTPClientTransport(url, { authProvider: signing })
  const refused = await new Client({ name: 'claude', version: '1' }).connect(first).then(
    () => null,
    (err: unknown) => err,
  )
  if (!(refused instanceof UnauthorizedError)) throw new Error('let in without a sign-in')
  await first.finishAuth(signing.callback!)
  const client = new Client({ name: 'claude', version: '1' })
  await client.connect(new StreamableHTTPClientTransport(url, { authProvider: signing }))
  return { client, signing }
}

/** One tool call; its text. */
export async function callTool(client: Client, name: string, args: Record<string, unknown> = {}): Promise<string> {
  const res = await client.callTool({ name, arguments: args })
  const text = (res.content as { text: string }[])[0].text
  if (res.isError) throw new Error(text)
  return text
}
