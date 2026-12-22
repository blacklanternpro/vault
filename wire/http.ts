/* What every JSON route answers with, and how it reads a body. */

/** `nosniff` here too: vercel.json sets it for the site, but an answer that holds the board should not lean on that. */
export function json(body: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...extra } })
}

/** The body as text, or null once it passes `max` bytes: the rest is never read, let alone parsed. An answer fetched from elsewhere is read the same way. */
export async function readText(req: Request | Response, max: number): Promise<string | null> {
  if (Number(req.headers.get('content-length')) > max) return null
  if (!req.body) return ''
  const reader = req.body.getReader()
  const chunks: Uint8Array[] = []
  for (let size = 0; ; ) {
    const { done, value } = await reader.read()
    if (done) return Buffer.concat(chunks).toString('utf8')
    size += value.byteLength
    if (size > max) {
      await reader.cancel().catch(() => undefined)
      return null
    }
    chunks.push(value)
  }
}
