import { boxConfinementFile } from './box-confinement.ts'

const preload = `
import { Agent, request } from 'node:http'
import { createRequire } from 'node:module'
import { Socket } from 'node:net'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'

const path = ${JSON.stringify(boxConfinementFile)}
const guard = createRequire(path)(path)
const pair = new Socket({ fd: 4 })
if (guard.confinePi() !== true) throw new Error('Box Pi confinement failed.')

const agent = new Agent({ keepAlive: true, maxSockets: 1, maxFreeSockets: 1 })
let used = false
agent.createConnection = (_, ready) => {
  if (used || pair.destroyed) {
    ready(new Error('Box bridge connection closed.'))
    return
  }
  used = true
  return pair
}

let origin
process.once('message', (config) => { origin = config.origin })

globalThis.fetch = async (input, init) => {
  const outgoing = new Request(input, init)
  const url = new URL(outgoing.url)
  if (
    !origin || url.origin !== origin || outgoing.method !== 'POST' ||
    !['/chat/completions', '/messages'].includes(url.pathname)
  ) throw new Error('Invalid Box provider destination.')

  const headers = new Headers(outgoing.headers)
  headers.set('host', url.host)
  for (const name of ['connection', 'content-length', 'transfer-encoding', 'expect', 'upgrade']) headers.delete(name)

  return new Promise((resolve, reject) => {
    const client = request({
      path: url.pathname + url.search,
      method: 'POST',
      headers: Object.fromEntries(headers),
      signal: outgoing.signal,
      agent,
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
