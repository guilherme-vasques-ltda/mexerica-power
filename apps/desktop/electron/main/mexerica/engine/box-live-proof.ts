import { chmodSync, lstatSync, mkdtempSync, rmSync } from 'node:fs'
import { createConnection, createServer } from 'node:net'
import { join } from 'node:path'

import { requireProtectedBoxHost } from './box-confinement.ts'
import { verifiedProgram } from './profile.ts'
import { runTurn } from './turn.ts'

import type { BoxTransport } from './box-bridge.ts'
import type { Socket } from 'node:net'

const failed = () => new Error('Box confinement proof unavailable.')

function challengeOf(input: string): string {
  const object: unknown = JSON.parse(input)

  if (!object || typeof object !== 'object' || Object.keys(object).length !== 2) throw failed()
  const { version, challenge } = object as Record<string, unknown>

  if (version !== 1 || typeof challenge !== 'string' || !/^[a-f0-9]{64}$/u.test(challenge))
    throw failed()

  return challenge
}

async function clearStaleSocket(endpoint: string, owner: number) {
  const info = lstatSync(endpoint, { throwIfNoEntry: false })

  if (!info) return
  if (!info.isSocket() || info.uid !== owner || (info.mode & 0o7777) !== 0o600) throw failed()
  await new Promise<void>((resolve, reject) => {
    const socket = createConnection(endpoint)

    socket.setTimeout(200, () => {
      socket.destroy()
      reject(failed())
    })
    socket.once('connect', () => {
      socket.destroy()
      reject(failed())
    })
    socket.once('error', (error: NodeJS.ErrnoException) => {
      if (error.code === 'ECONNREFUSED') resolve()
      else reject(failed())
    })
  })
  rmSync(endpoint)
}

async function provePi(file: string, box: BoxTransport, stop: AbortSignal) {
  const home = mkdtempSync(join(box.socketDir, 'proof-'))

  try {
    await runTurn(
      {
        home,
        bytes: verifiedProgram(file),
        box,
        signal: AbortSignal.any([stop, AbortSignal.timeout(2500)]),
        protocol: 'openai-chat',
        model: 'box-proof',
        tools: [],
        check: requireProtectedBoxHost,
        key: () => Promise.resolve(null),
      },
      'https://box-proof.invalid',
    )
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
}

export async function startBoxLiveProof(file: string, box: BoxTransport) {
  requireProtectedBoxHost()
  const directory = lstatSync(box.socketDir)
  const owner = process.geteuid?.()

  if (
    owner === undefined ||
    !directory.isDirectory() ||
    directory.uid !== owner ||
    (directory.mode & 0o7777) !== 0o700
  )
    throw failed()
  const endpoint = join(box.socketDir, 'engine-proof.sock')

  await clearStaleSocket(endpoint, owner)
  const stop = new AbortController()
  const clients = new Set<Socket>()
  let pending: Promise<void> | undefined
  const respond = async (socket: Socket, input: string) => {
    const challenge = challengeOf(input)

    requireProtectedBoxHost()
    pending ??= provePi(file, box, stop.signal).finally(() => {
      pending = undefined
    })
    await pending
    requireProtectedBoxHost()
    socket.end(
      `${JSON.stringify({ version: 1, challenge, hostPid: process.pid, protected: true, pi: true })}\n`,
    )
  }
  const server = createServer({ allowHalfOpen: true }, (socket) => {
    clients.add(socket)
    let input = ''

    socket.setEncoding('utf8')
    socket.setTimeout(3500, () => socket.destroy())
    socket.once('close', () => clients.delete(socket))
    socket.once('error', () => socket.destroy())
    socket.on('data', (part: string) => {
      input += part
      if (input.length > 128) socket.destroy()
    })
    socket.once('end', () => {
      void respond(socket, input).catch(() => socket.destroy())
    })
  })

  server.maxConnections = 8
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(endpoint, () => {
      try {
        chmodSync(endpoint, 0o600)
        resolve()
      } catch {
        server.close()
        reject(failed())
      }
    })
  })
  server.unref()

  return {
    close() {
      stop.abort()
      server.close()
      for (const client of clients) client.destroy()
    },
  }
}
