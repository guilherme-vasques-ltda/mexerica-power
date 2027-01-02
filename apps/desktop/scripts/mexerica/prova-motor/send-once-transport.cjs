const { connect } = require('node:tls')
const { once } = require('node:events')
const { access, open } = require('node:fs/promises')
const { join } = require('node:path')

const visibleHeaders = [
  'origin', 'referer', 'sec-fetch-site', 'sec-fetch-mode', 'sec-fetch-dest', 'sec-fetch-user',
  'user-agent', 'accept-language', 'content-type', 'cookie',
]
const file = (root, ticket, state) => join(root, `${ticket}.${state}`)
const has = async (path) => access(path).then(() => true, () => false)
const deliveryState = async (root, ticket) =>
  await has(file(root, ticket, 'body')) ? 'unknown' : 'not-sent'

async function mark(root, ticket, state) {
  if (!/^[0-9a-f-]{36}$/u.test(ticket)) throw new Error('invalid test ticket')
  const handle = await open(file(root, ticket, state), 'wx', 0o600)

  try { await handle.sync() } finally { await handle.close() }
  const dir = await open(root, 'r')
  try { await dir.sync() } finally { await dir.close() }
}

const write = (socket, part) =>
  new Promise((resolve, reject) => socket.write(part, error => error ? reject(error) : resolve()))

async function attempt({ root, ticket, approved, port, trust, pin, path, body, headers,
  checkpoint = async () => {} }) {
  if (!approved) return 'blocked'
  if (!/^\/send\/[0-9a-f-]{36}\/[a-z-]+$/u.test(path) || !Buffer.isBuffer(body) || !body.length)
    throw new Error('not a recorder fixture')
  try { await mark(root, ticket, 'spent') } catch (error) {
    if (error.code === 'EEXIST') return 'blocked'
    throw error
  }
  await checkpoint('yes')
  const socket = connect({
    host: '127.0.0.1', port, servername: 'localhost', ca: trust, rejectUnauthorized: true,
    ALPNProtocols: ['http/1.1'],
  })
  socket.setTimeout(2500, () => socket.destroy())
  socket.on('data', () => {})
  const closed = once(socket, 'close').catch(() => undefined)

  try {
    await once(socket, 'secureConnect')
    if (!socket.authorized || socket.getPeerCertificate().fingerprint256 !== pin) return 'not-sent'
    const copied = visibleHeaders.flatMap(k => {
      const value = headers[k]

      if (value === undefined) return []
      if (typeof value !== 'string' || /[\r\n]/u.test(value)) throw new Error('invalid fixture header')
      return [`${k}: ${value}`]
    })
    await write(socket, [
      `POST ${path} HTTP/1.1`, `Host: 127.0.0.1:${port}`, 'Connection: close',
      `Content-Length: ${body.length}`, ...copied, '', '',
    ].join('\r\n'))
    await checkpoint('headers', closed)
    if (socket.destroyed) return 'not-sent'
    await mark(root, ticket, 'body')
    const middle = Math.max(1, Math.floor(body.length / 2))

    await write(socket, body.subarray(0, middle))
    await checkpoint('partial', closed)
    if (!socket.destroyed) socket.end(body.subarray(middle))
    await closed
    return 'unknown'
  } catch {
    return deliveryState(root, ticket)
  } finally {
    socket.destroy()
  }
}

module.exports = { attempt, deliveryState, visibleHeaders }
