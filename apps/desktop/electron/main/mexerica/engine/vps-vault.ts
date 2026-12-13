import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { chmodSync, lstatSync, realpathSync } from 'node:fs'
import { createServer } from 'node:net'
import path from 'node:path'

import { compatibleBaseUrl } from '../compatible-provider-bridge.ts'

import { unavailable } from './bindings.ts'

import type { Identity } from './profile.ts'
import type { Socket } from 'node:net'

type Descriptor = { model: string; revision: string }
export type Offer = Descriptor &
  (
    | { kind: 'managed'; key?: never }
    | {
        kind: 'card'
        protocol: 'openai-chat' | 'anthropic-messages'
        baseUrl: string
        key?: string
      }
  )
export type Access = {
  team: string
  chat: string
  instanceId: string
  token: string
  revision: string
  issue: boolean
}
export type ReadVault = (access?: Access, signal?: AbortSignal) => Promise<Offer>

export function checkedOffer(value: unknown, access?: Access): Offer {
  const offer = value as Offer

  if (
    !offer ||
    typeof offer.model !== 'string' ||
    !offer.model.trim() ||
    offer.model.length > 200 ||
    typeof offer.revision !== 'string' ||
    !/^[0-9a-f]{64}$/u.test(offer.revision) ||
    (access && offer.revision !== access.revision)
  )
    throw unavailable()
  if (offer.kind === 'managed' && offer.key === undefined)
    return { kind: 'managed', model: offer.model, revision: offer.revision }
  if (
    offer.kind !== 'card' ||
    (offer.protocol !== 'openai-chat' && offer.protocol !== 'anthropic-messages') ||
    typeof offer.baseUrl !== 'string' ||
    !offer.baseUrl.startsWith('https://') ||
    (access?.issue
      ? typeof offer.key !== 'string' || !/^[!-~]{1,4096}$/u.test(offer.key)
      : offer.key !== undefined)
  )
    throw unavailable()

  return { ...offer, baseUrl: compatibleBaseUrl(offer.baseUrl) }
}

// Per-call private Linux channel. Rust checks the peer PID. No stdout, command-line
// secrets or inherited worker descriptors. Reject partial replies and failed exits.
export function readVpsVault(
  cli: string,
  root: string,
  identity: Identity,
  boxDir?: string,
): ReadVault {
  return (access, signal) =>
    new Promise<Offer>((resolve, reject) => {
      const socket = randomBytes(32).toString('hex')
      const endpoint = boxDir === undefined ? `\0mexerica-${socket}` : path.join(boxDir, socket)

      if (boxDir !== undefined) {
        const dir = lstatSync(boxDir)

        if (
          !process.getuid?.() ||
          realpathSync(boxDir) !== boxDir ||
          !dir.isDirectory() ||
          dir.uid !== process.getuid() ||
          (dir.mode & 0o777) !== 0o700 ||
          Buffer.byteLength(endpoint) > 107
        )
          throw unavailable()
      }
      const challenge = randomBytes(32).toString('hex')
      const controller = new AbortController()
      const stop = AbortSignal.any([
        controller.signal,
        AbortSignal.timeout(10000),
        ...(signal ? [signal] : []),
      ])
      let reply: Socket | undefined
      let bytes = ''
      let finished = false
      let exited = false
      const server = createServer((client) => {
        if (reply || stop.aborted) return client.destroy()
        reply = client
        client.setEncoding('utf8')
        client.on('data', (part: string) => {
          bytes += part
          if (bytes.length > 16384) fail()
        })
        client.once('error', fail)
        client.once('end', () => {
          finished = true
          complete()
        })
      })

      function fail() {
        reject(unavailable())
        controller.abort()
      }
      function complete() {
        if (!finished || !exited || stop.aborted) return
        try {
          const response = JSON.parse(bytes) as { challenge: unknown; offer: unknown }

          if (response.challenge !== challenge) throw unavailable()
          resolve(checkedOffer(response.offer, access))
          controller.abort()
        } catch {
          fail()
        }
      }
      if (stop.aborted) return fail()
      stop.addEventListener(
        'abort',
        () => {
          reply?.destroy()
          server.close()
          reject(unavailable())
        },
        { once: true },
      )
      server.once('error', fail)
      server.listen(endpoint, () => {
        if (stop.aborted) return
        if (boxDir !== undefined) {
          try {
            chmodSync(endpoint, 0o600)
          } catch {
            return fail()
          }
        }
        const { HOME, XDG_RUNTIME_DIR, DBUS_SESSION_BUS_ADDRESS, XDG_DATA_HOME, XDG_CONFIG_HOME } =
          process.env
        const child = spawn(cli, ['engine-vault'], {
          stdio: ['pipe', 'ignore', 'ignore'],
          signal: stop,
          env: {
            HOME,
            XDG_RUNTIME_DIR,
            DBUS_SESSION_BUS_ADDRESS,
            XDG_DATA_HOME,
            XDG_CONFIG_HOME,
            MEXERICA_AGENT_HOME: root,
            TOKIO_WORKER_THREADS: '1',
          },
        })

        child.once('error', fail)
        child.stdin.once('error', fail)
        child.once('close', (code) => {
          if (code !== 0) return fail()
          exited = true
          complete()
        })
        child.stdin.end(JSON.stringify({ ...identity, socket, challenge, access, box_dir: boxDir }))
      })
    })
}
