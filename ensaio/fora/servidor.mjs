import { existsSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { createServer as seguro } from 'node:https'
import { join, normalize } from 'node:path'
const E = process.argv[2]
seguro({ key: readFileSync(join(E, 's.key')), cert: readFileSync(join(E, 's.crt')) }, (q, s) => {
  const f = join(E, 'bucket', normalize(new URL(q.url, 'https://x').pathname))
  console.log('site', q.method, q.url, existsSync(f) ? 200 : 404)
  if (q.method !== 'GET' || !existsSync(f)) return s.writeHead(404).end()
  s.end(readFileSync(f))
}).listen(443)
createServer((q, s) => {
  const p = new URL(q.url, 'http://x').pathname
  if (p !== '/cli/latest') console.log('api', q.method, p)
  if (p === '/cli/latest') return s.end(readFileSync(join(E, 'ultima')))
  if (p === '/auth/devices/join') { s.setHeader('content-type', 'application/json'); return s.end(JSON.stringify({ credential: 'credencial-de-ensaio', deviceId: 'computador-de-ensaio', userId: '6b3765563e34a10cfe0145f3' })) }
  s.writeHead(404, { 'content-type': 'application/json' }); s.end('{}')
}).listen(8080, '127.0.0.1')
