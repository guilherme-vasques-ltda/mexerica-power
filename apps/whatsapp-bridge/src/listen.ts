// SPDX-License-Identifier: GPL-3.0-only
// Copyright 2026 Guilherme Vasques Ltda. Part of the Mexerica WhatsApp bridge (see ../LICENSE).

import { chmodSync, existsSync, mkdirSync, rmSync } from 'node:fs'
import { dirname } from 'node:path'

import type { SocketHandler } from 'bun'

import type { Bridge, Connection } from './server'

export type Listen = { unix: string } | { hostname: string; port: number }

/** Listens for the server. A unix socket is created owner-only, with no window before chmod. */
export function serve(bridge: Bridge, listen: Listen): { stop(): void } {
  const feeds = new WeakMap<object, (chunk: Uint8Array) => void>()
  const connections = new WeakMap<object, Connection>()
  const drains = new WeakMap<object, () => void>()

  if ('unix' in listen) {
    mkdirSync(dirname(listen.unix), { recursive: true, mode: 0o700 })
    if (existsSync(listen.unix)) rmSync(listen.unix)
  }
  const socket = {
    open(socket) {
      let pending = Buffer.alloc(0)
      const flush = () => {
        if (!pending.length) return
        const written = socket.write(pending)

        pending = pending.subarray(Math.max(written, 0))
      }
      const connection: Connection = {
        write: (data) => {
          pending = Buffer.concat([pending, Buffer.from(data)])
          flush()
        },
        close: () => socket.end(),
      }

      drains.set(socket, flush)

      connections.set(socket, connection)
      feeds.set(socket, bridge.open(connection))
    },
    drain(socket) {
      drains.get(socket)?.()
    },
    data(socket, chunk) {
      feeds.get(socket)?.(chunk)
    },
    close(socket) {
      const connection = connections.get(socket)

      if (connection) bridge.closed(connection)
    },
    error(socket) {
      socket.end()
    },
  } satisfies SocketHandler

  if (!('unix' in listen))
    return Bun.listen({ hostname: listen.hostname, port: listen.port, socket })
  const umask = process.umask(0o077)

  try {
    return Bun.listen({ unix: listen.unix, socket })
  } finally {
    process.umask(umask)
    chmodSync(listen.unix, 0o600)
  }
}
