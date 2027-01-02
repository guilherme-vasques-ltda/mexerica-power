import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'

export const CREDENTIAL_SOCKET_ENV = 'MEXERICA_CREDENTIAL_SOCKET'
export const CREDENTIAL_KEY_ENV = 'MEXERICA_CREDENTIAL_KEY'

const MAX_REQUEST = 400_000
const IDLE_MS = 25_000

const digest = (text: string) => createHash('sha256').update(text).digest()

/**
 * A socket for one agent process, in a directory only this user opens (on Windows a pipe with a
 * random name), answering only to the key in that process's environment until `close` or
 * `expires`. The key is compared in constant time.
 */
export function serveAgent(
  answer: (request: unknown) => Promise<unknown>,
  expires: number,
  now: () => number,
) {
  const key = randomBytes(32).toString('hex')
  const keyDigest = digest(key)
  const connections = new Set<net.Socket>()
  const dir =
    process.platform === 'win32' ? null : mkdtempSync(path.join(os.tmpdir(), 'mexerica-cred-'))
  const pipe = dir
    ? path.join(dir, 'credential.sock')
    : `\\\\.\\pipe\\mexerica-cred-${randomBytes(16).toString('hex')}`
  let closed = false
  const server = net.createServer((socket) => {
    if (closed) {
      socket.destroy()

      return
    }
    connections.add(socket)
    socket.on('close', () => connections.delete(socket))
    socket.on('error', () => socket.destroy())
    socket.setTimeout(IDLE_MS, () => socket.destroy())
    let data = ''

    socket.on('data', (chunk: Buffer) => {
      data += chunk.toString('utf8')
      const end = data.indexOf('\n')

      if (data.length > MAX_REQUEST) {
        socket.destroy()

        return
      }
      if (end < 0) return
      socket.removeAllListeners('data')
      let request: { key?: unknown } | null

      try {
        request = JSON.parse(data.slice(0, end)) as { key?: unknown }
      } catch {
        request = null
      }
      if (
        closed ||
        now() > expires ||
        typeof request?.key !== 'string' ||
        !timingSafeEqual(digest(request.key), keyDigest)
      ) {
        socket.destroy()

        return
      }
      answer(request).then(
        (reply) => socket.end(`${JSON.stringify(reply)}\n`),
        () => socket.destroy(),
      )
    })
  })
  const remove = () => {
    if (dir) rmSync(dir, { recursive: true, force: true })
  }

  server.on('error', () => {})
  server.listen(pipe)
  server.unref()
  process.once('exit', remove)

  return {
    env: { [CREDENTIAL_SOCKET_ENV]: pipe, [CREDENTIAL_KEY_ENV]: key },
    close: () => {
      closed = true
      server.close()
      for (const socket of connections) socket.destroy()
      connections.clear()
      process.off('exit', remove)
      remove()
    },
  }
}
