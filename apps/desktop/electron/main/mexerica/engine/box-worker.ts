const preload = `
import { spawn } from 'node:child_process'
import { request } from 'node:http'
import { Duplex, Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'

let bridge
process.once('message', (config) => { bridge = config.box })

function connect({ cli, socket, pid, uid }) {
  const helper = spawn(cli, ['engine-box-bridge', socket, String(pid), String(uid)], {
    stdio: ['pipe', 'pipe', 'ignore'],
    env: {},
  })
  const stream = Duplex.from({ readable: helper.stdout, writable: helper.stdin })
  const failed = () => stream.destroy(new Error('Box bridge connection failed.'))
  helper.once('error', failed)
  helper.once('exit', (code) => { if (code !== 0) failed() })
  stream.once('close', () => helper.kill())
  return stream
}

globalThis.fetch = async (input, init) => {
  const outgoing = new Request(input, init)
  const url = new URL(outgoing.url)
  const target = bridge
  if (
    !target || url.origin !== target.origin || outgoing.method !== 'POST' ||
    !['/chat/completions', '/messages'].includes(url.pathname)
  ) throw new Error('Invalid Box provider destination.')

  const headers = new Headers(outgoing.headers)
  headers.set('host', url.host)
  headers.set('connection', 'close')
  for (const name of ['content-length', 'transfer-encoding', 'expect', 'upgrade']) headers.delete(name)

  return new Promise((resolve, reject) => {
    const client = request({
      path: url.pathname + url.search,
      method: 'POST',
      headers: Object.fromEntries(headers),
      signal: outgoing.signal,
      createConnection: () => connect(target),
    }, (response) => {
      try {
        const headers = new Headers()
        for (const [name, values] of Object.entries(response.headersDistinct))
          for (const value of values) headers.append(name, value)
        resolve(new Response(Readable.toWeb(response), { status: response.statusCode, headers }))
      } catch (error) {
        response.destroy()
        reject(error)
      }
    })
    client.on('error', reject)
    client.once('close', () => reject(new Error('Box bridge connection closed.')))
    if (outgoing.body) void pipeline(Readable.fromWeb(outgoing.body), client).catch(reject)
    else client.end()
  })
}
`

export const boxWorkerPreload = `data:text/javascript;base64,${Buffer.from(preload).toString('base64')}`
