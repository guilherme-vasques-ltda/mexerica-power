// SPDX-License-Identifier: GPL-3.0-only
// Copyright 2026 Guilherme Vasques Ltda. Part of the Mexerica WhatsApp bridge (see ../LICENSE).

import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'

import { Accounts, type Connect } from './accounts'
import { Peer } from './peer'
import {
  FEATURES,
  FrameReader,
  PROTOCOL_VERSION,
  ProtocolError,
  encodeFrame,
  type Frame,
} from './protocol'
import { SessionKeys, type Codec } from './session'

export const BRIDGE_VERSION = '0.1.0'
const HELLO_TIMEOUT_MS = 5_000
const MAX_CLIENTS = 8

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
 * Accepts the servers' connections. Both sides prove the shared token before anything else:
 * `hello` carries the server's nonce and is answered with the bridge's nonce and proof; `auth`
 * carries the server's proof. Every authenticated server copy gets every event; session
 * requests go to the newest copy, and to the next one if it went away mid-request (the server
 * fences late writes by sequence). When the last server goes away the bridge drops every
 * WhatsApp socket, so nothing runs unwatched.
 */
export class Bridge {
  private readonly clients: Array<{ connection: Connection; peer: Peer }> = []
  readonly accounts: Accounts

  constructor(
    private readonly token: string,
    connect: Connect,
    codec: Codec,
  ) {
    this.accounts = new Accounts(
      connect,
      (account, generation) =>
        new SessionKeys(account, (method, params) => this.call(method, params), codec, generation),
      (event, payload) => {
        for (const client of this.clients) client.peer.event(event, payload)
      },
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
            features: FEATURES,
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
      if (this.clients.length >= MAX_CLIENTS) {
        const oldest = this.clients.shift()

        oldest?.peer.close()
        oldest?.connection.close()
      }
      this.clients.push({ connection, peer })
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
    const index = this.clients.findIndex((client) => client.connection === connection)

    if (index === -1) return
    this.clients[index]?.peer.close()
    this.clients.splice(index, 1)
    if (!this.clients.length) void this.accounts.stopAll()
  }

  private async call(method: string, params: unknown): Promise<unknown> {
    for (const client of [...this.clients].reverse()) {
      try {
        return await client.peer.request(method, params)
      } catch (error) {
        if (!(error instanceof ProtocolError && error.code === 'closed')) throw error
      }
    }
    throw new ProtocolError('closed', 'server not connected')
  }

  private handlers() {
    const field = (params: unknown, name: string) =>
      params && typeof params === 'object' ? (params as Record<string, unknown>)[name] : undefined

    return {
      'account.start': (p: unknown) =>
        this.accounts.start(field(p, 'account'), field(p, 'generation')),
      'account.pairingCode': (p: unknown) =>
        this.accounts.pairingCode(field(p, 'account'), field(p, 'phone'), field(p, 'generation')),
      'account.stop': (p: unknown) =>
        this.accounts.stop(field(p, 'account'), field(p, 'generation')),
      'account.logout': (p: unknown) =>
        this.accounts.logout(field(p, 'account'), field(p, 'generation')),
      'message.send': (p: unknown) => this.accounts.send(p),
      'message.reply': (p: unknown) => this.accounts.reply(p),
      'account.media': (p: unknown) =>
        this.accounts.media(
          field(p, 'account'),
          field(p, 'generation'),
          field(p, 'types'),
          field(p, 'rev'),
        ),
      'media.fetch': (p: unknown) => this.accounts.fetchMedia(p),
      'contact.picture': (p: unknown) =>
        this.accounts.picture(field(p, 'account'), field(p, 'generation'), field(p, 'chat')),
      'media.put': (p: unknown) => this.accounts.sendMedia(p),
      'media.drop': (p: unknown) => this.accounts.dropMedia(p),
      stats: () => ({
        rss: process.memoryUsage().rss,
        heapUsed: process.memoryUsage().heapUsed,
        accounts: this.accounts.list(),
      }),
    }
  }
}
