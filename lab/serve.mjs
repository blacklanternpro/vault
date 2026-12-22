import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'
const [dir, port] = process.argv.slice(2)
const T = { html: 'text/html', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml', woff2: 'font/woff2', jpg: 'image/jpeg' }
http.createServer((q, r) => { let p = path.join(dir, new URL(q.url, 'http://x').pathname); if (fs.existsSync(p) && fs.statSync(p).isDirectory()) p = path.join(p, 'index.html'); if (!fs.existsSync(p)) { r.writeHead(404); return r.end() } r.writeHead(200, { 'content-type': T[path.extname(p).slice(1)] ?? 'application/octet-stream' }); fs.createReadStream(p).pipe(r) }).listen(Number(port), '127.0.0.1')
