// SPDX-License-Identifier: GPL-3.0-only
// Copyright 2026 Guilherme Vasques Ltda. Part of the Mexerica WhatsApp bridge (see ../LICENSE).

import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'

import { Accounts, type Connect } from './accounts'
import { Peer } from './peer'
import { FrameReader, PROTOCOL_VERSION, ProtocolError, encodeFrame, type Frame } from './protocol'
import { SessionKeys, type Codec } from './session'

export const BRIDGE_VERSION = '0.1.0'
const HELLO_TIMEOUT_MS = 5_000

export type Connection = { write(data: string): void; close(): void }

const NONCE = /^[0-9a-f]{64}$/

/**
 * Proof that one side holds the shared token, bound to both nonces and to the side's role; the
 * token itself never crosses the socket.
 */
export function handshakeProof(token: string, role: 'bridge' | 'server', a: string, b: string) {
  return createHmac('sha256', token).update(`mexerica-whatsapp\n${role}\n${a}\n${b}`).digest('hex')
}

function sameProof(expected: string, given: unknown): boolean {
  return (
    typeof given === 'string' &&
    /^[0-9a-f]{64}$/.test(given) &&
    timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(given, 'hex'))
  )
}

/**
 * Accepts the server's connection. Both sides prove the shared token before anything else:
 * `hello` carries the server's nonce and is answered with the bridge's nonce and proof; `auth`
 * carries the server's proof. Only then is the server served; a newer authenticated client
 * replaces the older one. When the server goes away the bridge drops every WhatsApp socket, so
 * nothing runs without the server watching.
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

    let challenge: { client: string; server: string } | undefined
    const refuse = (id: number, code: string) => {
      connection.write(encodeFrame({ t: 'res', id, ok: false, e: { code, message: code } }))
      close()
    }
    const hello = (frame: Frame) => {
      if (frame.t !== 'req' || frame.m !== 'hello') return close()
      const params = (frame.p ?? {}) as { client?: unknown; protocol?: unknown }

      if (params.protocol !== PROTOCOL_VERSION) return refuse(frame.id, 'protocol_mismatch')
      if (typeof params.client !== 'string' || !NONCE.test(params.client)) {
        return refuse(frame.id, 'unauthorized')
      }
      challenge = { client: params.client, server: randomBytes(32).toString('hex') }
      connection.write(
        encodeFrame({
          t: 'res',
          id: frame.id,
          ok: true,
          r: {
            protocol: PROTOCOL_VERSION,
            bridge: BRIDGE_VERSION,
            server: challenge.server,
            proof: handshakeProof(this.token, 'bridge', challenge.client, challenge.server),
          },
        }),
      )
    }
    const auth = (frame: Frame, { client, server }: { client: string; server: string }) => {
      if (frame.t !== 'req' || frame.m !== 'auth') return close()
      const proof = (frame.p as { proof?: unknown } | undefined)?.proof

      if (!sameProof(handshakeProof(this.token, 'server', server, client), proof)) {
        return refuse(frame.id, 'unauthorized')
      }
      clearTimeout(helloTimer)
      peer = new Peer((data) => connection.write(data), this.handlers())
      const previous = this.active

      this.active = { connection, peer }
      if (previous) {
        previous.peer.close()
        previous.connection.close()
      }
      connection.write(encodeFrame({ t: 'res', id: frame.id, ok: true, r: {} }))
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
        if (peer) void peer.receive(frame)
        else if (challenge) auth(frame, challenge)
        else hello(frame)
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
