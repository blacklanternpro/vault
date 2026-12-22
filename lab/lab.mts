import http from 'node:http'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { chromium } from '@playwright/test'
import { genEnvelope } from '../scripts/gen-board.ts'
// lab.mts MODE --set name[=build[+css file]],... : builds in /tmp/lab, css in lab/css/NAME.css laid over a build.
const arg = (n: string, d: string) => { const i = process.argv.indexOf('--' + n); return i < 0 ? d : process.argv[i + 1] }
const mode = process.argv[2]
const sets = arg('set', 'head').split(',').map((s) => { const [name, of = name] = s.split('='); const [build, css] = of.split('+'); return { name, build, css: css ? fs.readFileSync(`lab/css/${css}.css`, 'utf8') : '' } })
const keys = arg('keys', 'j,^,!,v').split(',')
const rounds = Number(arg('rounds', '2')), reps = Number(arg('reps', '5'))
const env = genEnvelope({ items: 1000, seed: 1 })
const ROOT = process.env.LAB_ROOT ?? '/tmp/lab'
const TYPES: any = { html: 'text/html', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml', woff2: 'font/woff2', jpg: 'image/jpeg' }
const serve = (dir: string): Promise<string> => new Promise((res) => {
  const s = http.createServer((q, r) => {
    let p = path.join(dir, new URL(q.url!, 'http://x').pathname)
    if (fs.existsSync(p) && fs.statSync(p).isDirectory()) p = path.join(p, 'index.html')
    if (!fs.existsSync(p)) { r.writeHead(404); return r.end() }
    r.writeHead(200, { 'content-type': TYPES[path.extname(p).slice(1)] ?? 'application/octet-stream' }); fs.createReadStream(p).pipe(r)
  })
  s.listen(0, '127.0.0.1', () => res(`http://localhost:${(s.address() as any).port}/`)); s.unref()
})
const q = (xs: number[], p: number) => { const s = [...xs].sort((a, b) => a - b); return Math.round(s[Math.min(s.length - 1, Math.max(0, Math.ceil(p * s.length) - 1))] * 10) / 10 }
const browser = await chromium.launch()
async function page(s: (typeof sets)[0], face: string) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const p = await ctx.newPage()
  await p.addInitScript('window.__name = (f) => f')
  await p.addInitScript((e: string) => { localStorage.clear(); localStorage.setItem('vault:doc', e); localStorage.setItem('vault:test', '1') }, env)
  await p.goto(urls[s.build])
  await p.waitForFunction(() => !!(window as any).__vault)
  if (s.css) await p.addStyleTag({ content: s.css })
  await p.evaluate((f: string) => (window as any).__vault.send({ type: 'face', face: f }), face)
  await p.waitForTimeout(900)
  return { p, ctx }
}
const send = (p: any, e: any) => p.evaluate((x: any) => (window as any).__vault.send(x), e)
async function press(p: any, key: string): Promise<number> {
  await p.evaluate(() => { const w = window as any; w.__p = new Promise((res) => addEventListener('keydown', (e) => { performance.mark('key0'); const t0 = e.timeStamp; requestAnimationFrame(() => requestAnimationFrame(() => { performance.mark('key1'); res(performance.now() - t0) })) }, { once: true, capture: true })) })
  await p.keyboard.press(key)
  return p.evaluate(() => (window as any).__p)
}
async function swap(p: any): Promise<number[]> {
  await p.evaluate(() => { const w = window as any; w.__f = new Promise((res) => addEventListener('keydown', (e) => { performance.mark('key0'); const t0 = e.timeStamp; const out: number[] = []; let last = performance.now(); const tick = (now: number) => { out.push(now - last); last = now; if (now - t0 < 900) requestAnimationFrame(tick); else { performance.mark('key1'); res(out) } }; requestAnimationFrame(tick) }, { once: true, capture: true })) })
  await p.keyboard.press('v')
  const f = await p.evaluate(() => (window as any).__f)
  await p.waitForTimeout(200)
  return f
}
/** Runs key `k` as the gate does; calls `out` with each time (or a swap's frames). */
async function run(p: any, k: string, n: number, out: (ms: number, frames?: number[]) => void) {
  const rows: number[] = await p.evaluate(() => [...document.querySelectorAll('[data-testid="dir"] [data-testid^="row-"]')].slice(0, 204).filter((e) => e.getAttribute('data-kind') !== 'folder').map((e) => Number(e.getAttribute('data-testid')!.slice(4))))
  if (k === 'v') { await p.locator('body').click({ position: { x: 700, y: 5 } }); for (let i = 0; i < n; i++) out(0, await swap(p)); return }
  if (k === 'j') { await send(p, { type: 'cursor', id: 1, zone: 'tree' }); for (let i = 0; i < 3; i++) await press(p, 'j'); for (let i = 0; i < n * 6; i++) out(await press(p, 'j')); return }
  if (k === '3') { await send(p, { type: 'cursor', id: rows[0], zone: 'tree' }); for (let i = 0; i < 2; i++) { await press(p, '3'); await press(p, 'Control+z') } for (let i = 0; i < n * 2; i++) { out(await press(p, '3')); await press(p, 'Control+z') } return }
  if (k === 'f') { await p.keyboard.press('/'); await p.waitForTimeout(200); for (let i = 0; i < n * 5; i++) { out(await press(p, 'desig'[i % 5])); if (i % 5 === 4) await p.getByTestId('prompt-input').fill('') } return }
  for (let i = 0; i < n; i++) {
    await p.evaluate((ids: number[]) => { (window as any).__vault.send({ type: 'marks', ids }); (window as any).__vault.send({ type: 'cursor', id: ids[0], zone: 'tree' }) }, rows)
    await p.waitForTimeout(300)
    let key = k === 'D' ? 'Shift+D' : k
    if (k === 'm') { await p.keyboard.press('m'); await p.getByTestId('picker').locator('input').fill('side-quests'); await p.waitForTimeout(300); key = 'Enter' }
    if (k === '!') { await p.keyboard.press('!'); await p.getByTestId('field').fill('fri'); await p.waitForTimeout(300); key = 'Enter' }
    if (k === 'u') { await p.keyboard.press('x'); await p.waitForTimeout(600); key = 'Control+z' }
    out(await press(p, key))
    await p.waitForTimeout(300)
    if (k !== 'u') await p.keyboard.press('Control+z')
    await p.waitForTimeout(300)
  }
}
const urls = Object.fromEntries(await Promise.all([...new Set(sets.map((s) => s.build))].map(async (b) => [b, await serve(`${ROOT}/${b}`)])))
console.log(`${os.cpus().length}x ${os.cpus()[0]?.model}`)
if (mode === 'time') {
  const T: any = {}, F: any = {}
  for (let r = 0; r < rounds; r++) for (const s of r % 2 ? [...sets].reverse() : sets) for (const k of keys) {
    const { p, ctx } = await page(s, k === 'v' || k === 'f' ? 'board' : 'tree')
    await run(p, k, reps, (ms, f) => { if (f) ((F[s.name] ??= {})[r] ??= []).push(...f); else ((T[k] ??= {})[s.name] ??= []).push(ms) })
    await ctx.close()
  }
  for (const k of keys) if (T[k]) for (const s of sets) { const x = T[k][s.name]; console.log('TIME', k.padEnd(2), s.name.padEnd(12), 'median', String(q(x, .5)).padStart(6), 'p95', String(q(x, .95)).padStart(6), 'min', String(q(x, 0)).padStart(6), 'n', x.length) }
  if (keys.includes('v')) for (const s of sets) console.log('SWAP', s.name.padEnd(12), Object.values(F[s.name]).map((f: any) => `med ${q(f, .5)} long ${f.filter((x: number) => x > 33.4).length}/${f.length} max ${q(f, 1)}`).join(' | '))
}
if (mode === 'trace') for (const k of keys) for (const s of sets) {
  const { p, ctx } = await page(s, k === 'v' || k === 'f' ? 'board' : 'tree')
  const cdp = await browser.newBrowserCDPSession(); const evs: any[] = []
  cdp.on('Tracing.dataCollected', (d: any) => { for (const e of d.value) evs.push(e) })
  const done = new Promise((r) => cdp.once('Tracing.tracingComplete', r))
  await cdp.send('Tracing.start', { transferMode: 'ReportEvents', traceConfig: { includedCategories: ['devtools.timeline', 'blink.user_timing', 'toplevel', 'cc', 'gpu', 'viz', 'skia'] } } as any)
  const ms: number[] = []; let long = 0
  await run(p, k, k === 'j' ? 2 : 4, (m, f) => { ms.push(m); if (f) long += f.filter((x) => x > 33.4).length })
  await cdp.send('Tracing.end'); await done
  const th: any = {}, pr: any = {}; for (const e of evs) { if (e.name === 'thread_name') th[e.pid + ':' + e.tid] = e.args.name; if (e.name === 'process_name') pr[e.pid] = e.args.name }
  const k0 = evs.filter((e) => e.name === 'key0'), k1 = evs.filter((e) => e.name === 'key1'), agg: any = {}
  k0.forEach((a, i) => { const z = k1[i]; if (!z) return; for (const e of evs) if (e.ph === 'X' && e.ts >= a.ts - 1000 && e.ts <= z.ts) { const id = `${pr[e.pid] ?? '?'}/${th[e.pid + ':' + e.tid] ?? '?'} ${e.name}`; const x = (agg[id] ??= { n: 0, ms: 0, cpu: 0, el: 0 }); x.n++; x.ms += (e.dur ?? 0) / 1000; x.cpu += (e.tdur ?? 0) / 1000; x.el += e.args?.elementCount ?? e.args?.beginData?.dirtyObjects ?? 0 } })
  console.log(`TRACE ${k} ${s.name}: ${k === 'v' ? 'long ' + long : 'median ' + q(ms, .5)}, per press over ${k0.length}`)
  for (const [id, x] of (Object.entries(agg) as any).filter(([id]: any) => !/ThreadControllerImpl|SequenceManager|Receive mojo|SimpleWatcher|v8\.callFunction/.test(id)).sort((a: any, z: any) => z[1].ms - a[1].ms).slice(0, 34)) console.log(`${(x.ms / k0.length).toFixed(1).padStart(8)}ms cpu ${(x.cpu / k0.length).toFixed(1).padStart(6)} ${(x.n / k0.length).toFixed(1).padStart(7)}x ${x.el ? 'el ' + Math.round(x.el / k0.length) : ''} ${id.slice(0, 110)}`)
  await cdp.detach(); await ctx.close()
}
await browser.close(); process.exit(0)
