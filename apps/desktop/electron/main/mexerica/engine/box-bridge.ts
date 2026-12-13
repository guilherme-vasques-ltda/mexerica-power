import { spawn } from 'node:child_process'
import { accessSync, chmodSync, constants, lstatSync, mkdtempSync, rmSync, statSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'
import { Duplex } from 'node:stream'

import { startCompatibleProviderBridge } from '../compatible-provider-bridge.ts'

import { boxProviderFetch } from './box-provider.ts'

import type { Server } from 'node:http'

export type BoxTransport = { cli: string; socketDir: string }

const failed = () => new Error('Box provider bridge could not start.')

export function relayBoxWorker(
  pair: unknown,
  { cli, socket, pid, uid }: { cli: string; socket: string; pid: number; uid: number },
) {
  if (!(pair instanceof Duplex)) throw failed()
  const relay = spawn(cli, ['engine-box-bridge', socket, String(pid), String(uid)], {
    stdio: ['pipe', 'pipe', 'ignore'],
    env: {},
  })
  const close = () => {
    pair.destroy()
    relay.kill()
  }

  pair.once('error', close)
  pair.once('close', close)
  relay.once('error', close)
  relay.once('exit', close)
  relay.stdin.once('error', close)
  relay.stdout.once('error', close)
  pair.pipe(relay.stdin)
  relay.stdout.pipe(pair)

  return close
}

function listen(server: Server, socket: string) {
  return new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(socket, () => {
      try {
        chmodSync(socket, 0o600)
        server.off('error', reject)
        resolve()
      } catch {
        server.close()
        reject(failed())
      }
    })
  })
}

export async function startBoxBridge(
  connection: Parameters<typeof startCompatibleProviderBridge>[0],
  box: BoxTransport,
) {
  const uid = process.geteuid?.()

  if (
    process.platform !== 'linux' ||
    uid === undefined ||
    !isAbsolute(box.cli) ||
    !isAbsolute(box.socketDir)
  )
    throw failed()

  let folder: string | undefined
  const clear = () => {
    if (folder) rmSync(folder, { force: true, recursive: true })
  }

  try {
    const metadata = lstatSync(box.socketDir)

    if (!metadata.isDirectory() || metadata.uid !== uid || (metadata.mode & 0o7777) !== 0o700)
      throw failed()
    if (!statSync(box.cli).isFile()) throw failed()
    accessSync(box.cli, constants.X_OK)
    folder = mkdtempSync(join(box.socketDir, 'bridge-'))
    chmodSync(folder, 0o700)
    const socket = join(folder, 'provider.sock')

    if (Buffer.byteLength(socket) > 107) throw failed()
    const bridge = await startCompatibleProviderBridge(connection, {
      listen: (server) => listen(server, socket),
      origin: 'https://box-provider.invalid',
      fetch: boxProviderFetch,
    })

    return {
      ...bridge,
      worker: { cli: box.cli, socket, pid: process.pid, uid },
      close: () => {
        try {
          bridge.close()
        } finally {
          clear()
        }
      },
    }
  } catch {
    clear()
    throw failed()
  }
}
