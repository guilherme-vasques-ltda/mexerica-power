// SPDX-License-Identifier: GPL-3.0-only
// Copyright 2026 Guilherme Vasques Ltda. Part of the Mexerica WhatsApp bridge (see ../LICENSE).

// The server's real client (Apache-2.0, apps/backend) against the real bridge over a unix socket,
// with a scripted WhatsApp socket in place of the network. Importing the server's files here is
// one-way: the server never imports anything from this package.

import { randomBytes } from 'node:crypto'
import { mkdtempSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterAll, describe, expect, test } from 'bun:test'

import {
  BridgeClient,
  dialBridge,
  type BridgeEvents,
} from '../../backend/src/mexerica/whatsapp/bridge-client'
import { sessionSealKeys } from '../../backend/src/mexerica/whatsapp/session-crypto'
import {
  memorySealedRows,
  sealedSessionVault,
} from '../../backend/src/mexerica/whatsapp/session-vault'
import type { SocketLike } from './accounts'
import { serve } from './listen'
import { Bridge } from './server'
import { codec } from './whatsapp'

const dir = mkdtempSync(join(tmpdir(), 'wa-bridge-'))
const path = join(dir, 'run', 'bridge.sock')
const token = randomBytes(32).toString('base64')
const sockets: Array<
  SocketLike & { fire(event: string, payload: unknown): void; sent: unknown[] }
> = []

const bridge = new Bridge(
  token,
  async (_account, keys) => {
    await keys.loadCreds()
    await keys.saveCreds()
    const listeners = new Map<string, Array<(payload: any) => void>>()
    const sent: unknown[] = []
    const socket = {
      sent,
      ev: {
        on: (e: string, l: (p: any) => void) => listeners.set(e, [...(listeners.get(e) ?? []), l]),
      },
      fire: (e: string, p: unknown) => listeners.get(e)?.forEach((l) => l(p)),
      requestPairingCode: async () => 'PAIR1234',
      logout: async () => undefined,
      end: () => undefined,
      sendMessage: async (jid: string, content: { text: string }) => {
        sent.push({ jid, ...content })

        return { key: { id: 'OUT1' } }
      },
    }

    sockets.push(socket)

    return socket
  },
  codec,
)
const server = serve(bridge, { unix: path })

afterAll(() => {
  server.stop()
  rmSync(dir, { recursive: true, force: true })
})

const sealKeys = sessionSealKeys(randomBytes(32).toString('hex'))
const tick = () => new Promise((resolve) => setTimeout(resolve, 20))

describe('server client and bridge', () => {
  test('the socket is owner-only', () => {
    expect(statSync(path).mode & 0o777).toBe(0o600)
  })

  test('a wrong token is refused', async () => {
    const client = new BridgeClient({
      dial: dialBridge(`unix:${path}`),
      token: 'wrong'.repeat(10),
      vault: sealedSessionVault(memorySealedRows(), () => sealKeys),
    })

    await expect(client.connect()).rejects.toThrow('prove')
  })

  test('pairing, a message in, a reply out, and the session sealed on the server', async () => {
    const rows = memorySealedRows()
    const client = new BridgeClient({
      dial: dialBridge(`unix:${path}`),
      token,
      vault: sealedSessionVault(rows, () => sealKeys),
    })
    const events: Array<[string, unknown]> = []

    for (const name of ['account.qr', 'account.state', 'message.received'] as const) {
      client.on(name, (payload: BridgeEvents[typeof name]) => events.push([name, payload]))
    }
    expect(await client.connect()).toEqual({ bridge: '0.1.0' })
    expect(await client.request('account.start', { account: 'bot_1' })).toEqual({
      state: 'connecting',
    })
    const socket = sockets.at(-1)!
    const pairing = client.request('account.pairingCode', {
      account: 'bot_1',
      phone: '5511999990000',
    })

    socket.fire('connection.update', { qr: 'QR' })
    expect(await pairing).toEqual({ code: 'PAIR1234' })
    socket.fire('connection.update', { connection: 'open' })
    socket.fire('messages.upsert', {
      type: 'notify',
      messages: [
        {
          key: { remoteJid: '5511888880000@s.whatsapp.net', id: 'IN1' },
          message: { conversation: 'oi' },
          messageTimestamp: 1,
        },
      ],
    })
    await tick()
    expect(events.map(([name]) => name)).toEqual([
      'account.qr',
      'account.state',
      'message.received',
    ])
    expect(
      await client.request('message.send', {
        account: 'bot_1',
        to: '5511888880000@s.whatsapp.net',
        text: 'olá',
        quote: { id: 'IN1' },
      }),
    ).toEqual({ id: 'OUT1' })
    expect(socket.sent).toEqual([{ jid: '5511888880000@s.whatsapp.net', text: 'olá' }])
    const reply = { account: 'bot_1', to: '5511888880000@s.whatsapp.net', text: 'oi de novo' }

    const refusal = (params: object) =>
      client.request('message.reply', params).then(
        () => 'sent',
        (error: { code?: string }) => error.code,
      )

    expect(await refusal({ ...reply, generation: 1 })).toBe('stale_generation')
    expect(await refusal(reply)).toBe('bad_request')
    expect(await client.request('message.reply', { ...reply, generation: 0 })).toEqual({
      id: 'OUT1',
    })
    expect(socket.sent).toHaveLength(2)

    const stored = [...rows.rows.entries()]

    expect(stored.map(([key]) => key.split('\u0000')[1])).toEqual(['creds'])
    expect(JSON.stringify(stored)).not.toContain('noiseKey')

    client.close()
    await tick()
    expect(bridge.accounts.list()).toEqual([])
  })
})
