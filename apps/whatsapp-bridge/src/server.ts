// SPDX-License-Identifier: GPL-3.0-only
// Copyright 2026 Guilherme Vasques Ltda. Part of the Mexerica WhatsApp bridge (see ../LICENSE).

import { createHash, timingSafeEqual } from 'node:crypto'

import { Accounts, type Connect } from './accounts'
import { Peer } from './peer'
import { FrameReader, PROTOCOL_VERSION, ProtocolError, encodeFrame, type Frame } from './protocol'
import { SessionKeys, type Codec } from './session'

export const BRIDGE_VERSION = '0.1.0'
const HELLO_TIMEOUT_MS = 5_000

export type Connection = { write(data: string): void; close(): void }

function sameToken(expected: string, given: unknown): boolean {
  if (typeof given !== 'string') return false
  const digest = (value: string) => createHash('sha256').update(value).digest()

  return timingSafeEqual(digest(expected), digest(given))
}

/**
 * Accepts the server's connection. Only a client that sends `hello` with the shared token first
 * is served; a newer authenticated client replaces the older one. When the server goes away the
 * bridge drops every WhatsApp socket, so nothing runs without the server watching.
 */
export class Bridge {
  private active?: { connection: Connection; peer: Peer }
  readonly accounts: Accounts

  constructor(
    private readonly token: string,
    connect: Connect,
    codec: Codec,
  ) {
    this.accounts = new Accounts(
      connect,
      (account) => new SessionKeys(account, (method, params) => this.call(method, params), codec),
      (event, payload) => this.active?.peer.event(event, payload),
    )
  }

  open(connection: Connection): (chunk: Uint8Array) => void {
    const reader = new FrameReader()
    let peer: Peer | undefined
    let closed = false
    const close = () => {
      if (closed) return
      closed = true
      clearTimeout(helloTimer)
      connection.close()
      this.closed(connection, peer)
    }
    const helloTimer = setTimeout(close, HELLO_TIMEOUT_MS)

    const hello = (frame: Frame) => {
      if (frame.t !== 'req' || frame.m !== 'hello') return close()
      const params = (frame.p ?? {}) as { token?: unknown; protocol?: unknown }

      if (!sameToken(this.token, params.token) || params.protocol !== PROTOCOL_VERSION) {
        connection.write(
          encodeFrame({
            t: 'res',
            id: frame.id,
            ok: false,
            e: { code: 'unauthorized', message: 'unauthorized' },
          }),
        )

        return close()
      }
      clearTimeout(helloTimer)
      peer = new Peer((data) => connection.write(data), this.handlers())
      const previous = this.active

      this.active = { connection, peer }
      if (previous) {
        previous.peer.close()
        previous.connection.close()
      }
      connection.write(
        encodeFrame({
          t: 'res',
          id: frame.id,
          ok: true,
          r: { protocol: PROTOCOL_VERSION, bridge: BRIDGE_VERSION },
        }),
      )
    }

    return (chunk) => {
      if (closed) return
      let frames: Frame[]

      try {
        frames = reader.push(chunk)
      } catch {
        return close()
      }
      for (const frame of frames) {
        if (closed) return
        if (!peer) hello(frame)
        else void peer.receive(frame)
      }
    }
  }

  /** Called by the listener when the socket ends on its own. */
  closed(connection: Connection, peer?: Peer): void {
    peer?.close()
    if (this.active?.connection !== connection) return
    this.active = undefined
    void this.accounts.stopAll()
  }

  private call(method: string, params: unknown): Promise<unknown> {
    if (!this.active) return Promise.reject(new ProtocolError('closed', 'server not connected'))

    return this.active.peer.request(method, params)
  }

  private handlers() {
    const field = (params: unknown, name: string) =>
      params && typeof params === 'object' ? (params as Record<string, unknown>)[name] : undefined

    return {
      'account.start': (p: unknown) => this.accounts.start(field(p, 'account')),
      'account.pairingCode': (p: unknown) =>
        this.accounts.pairingCode(field(p, 'account'), field(p, 'phone')),
      'account.stop': (p: unknown) => this.accounts.stop(field(p, 'account')),
      'account.logout': (p: unknown) => this.accounts.logout(field(p, 'account')),
      'message.send': (p: unknown) => this.accounts.send(p),
      stats: () => ({
        rss: process.memoryUsage().rss,
        heapUsed: process.memoryUsage().heapUsed,
        accounts: this.accounts.list(),
      }),
    }
  }
}
