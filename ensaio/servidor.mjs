// Atende o canal novo só nesta máquina: os dois anúncios reais e os instaladores do envio.
//   node ensaio/servidor.mjs <pasta> <porta> <key.pem> <cert.pem> <registro>
import { appendFileSync, createReadStream, existsSync, readFileSync, statSync } from 'node:fs'
import { createServer } from 'node:https'
import { join } from 'node:path'

const [pasta, porta, key, cert, registro] = process.argv.slice(2)
const FIXOS = { '/desktop/releases/current.json': 'current.json', '/desktop/recovery/current.json': 'recovery.json' }
createServer({ key: readFileSync(key), cert: readFileSync(cert) }, (q, r) => {
  const { pathname } = new URL(q.url, 'https://localhost')
  const nome = FIXOS[pathname] ?? /^\/desktop\/releases\/(Mexerica-[\w.-]+)$/.exec(pathname)?.[1]
  const achou = q.method === 'GET' && nome && existsSync(join(pasta, nome))
  appendFileSync(registro, `${achou ? 200 : 404} ${q.method} ${pathname}\n`)
  if (!achou) return void r.writeHead(404).end()
  const size = statSync(join(pasta, nome)).size
  const g = /^bytes=(\d+)-(\d*)$/.exec(q.headers.range ?? '')
  const start = g ? +g[1] : 0, end = g?.[2] ? Math.min(+g[2], size - 1) : size - 1
  r.writeHead(g ? 206 : 200, { 'accept-ranges': 'bytes', 'content-length': end - start + 1, ...(g && { 'content-range': `bytes ${start}-${end}/${size}` }) })
  createReadStream(join(pasta, nome), { start, end }).pipe(r)
}).listen(+porta, '127.0.0.1', () => appendFileSync(registro, 'pronto\n'))
