// Passes everything to the server and writes one line per request.
import { appendFileSync } from 'node:fs'
const [to, port, log] = [process.argv[2]!, Number(process.argv[3]), process.argv[4]!]
Bun.serve({ port, hostname: '127.0.0.1', idleTimeout: 255, async fetch(req) {
  const u = new URL(req.url), h = new Headers(req.headers); h.delete('host'); h.set('accept-encoding', 'identity')
  let status = 599
  try {
    const r = await fetch(to + u.pathname + u.search, { method: req.method, headers: h, body: req.body, redirect: 'manual', duplex: 'half', timeout: false } as any)
    status = r.status
    if (status >= 400) { const t = await r.text(); appendFileSync(log, `${req.method} ${u.pathname} ${status} ${t.slice(0, 160).replaceAll('\n', ' ')}\n`); return new Response(t, { status, headers: r.headers }) }
    appendFileSync(log, `${req.method} ${u.pathname} ${status}\n`)
    return new Response(r.body, { status, headers: r.headers })
  } catch (e) { appendFileSync(log, `${req.method} ${u.pathname} 599 ${e}\n`); return new Response('{}', { status: 502 }) }
} })
