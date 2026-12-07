// SPDX-License-Identifier: GPL-3.0-only
// Copyright 2026 Guilherme Vasques Ltda. Part of the Mexerica WhatsApp bridge (see ../LICENSE).

import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { describe, expect, test } from 'bun:test'

import { Accounts, toIncoming, type SocketLike } from './accounts'
import { parseListen, whatsappEnabled } from './index'
import { Peer } from './peer'
import { encodeFrame, FrameReader, MAX_FRAME_BYTES, type Frame } from './protocol'
import { Bridge, handshakeProof, type Connection } from './server'
import { SessionKeys } from './session'
import { silenceConsole } from './quiet'
import { codec } from './whatsapp'

const TOKEN = 'x'.repeat(40)
const bytes = (text: string) => new TextEncoder().encode(text)
const tick = () => new Promise((resolve) => setTimeout(resolve, 5))

class FakeSocket implements SocketLike {
  listeners = new Map<string, Array<(payload: any) => void>>()
  sent: Array<{ jid: string; text: string; quoted?: unknown }> = []
  loggedOut = false
  ended = false
  creds: any
  ev = {
    on: (event: string, listener: (payload: any) => void) => {
      this.listeners.set(event, [...(this.listeners.get(event) ?? []), listener])
    },
  }
  fire(event: string, payload: unknown) {
    for (const listener of this.listeners.get(event) ?? []) listener(payload)
  }
  async requestPairingCode() {
    return 'ABCD1234'
  }
  profilePicture = async (jid: string) => {
    if (jid.startsWith('5511777')) throw new Error('privacy')

    return jid.startsWith('5511888') ? new Uint8Array([1, 2, 3]) : null
  }
  logout = async () => {
    this.loggedOut = true
  }
  end() {
    this.ended = true
  }
  async sendMessage(jid: string, content: { text: string }, options?: { quoted?: unknown }) {
    this.sent.push({ jid, text: content.text, quoted: options?.quoted })

    return { key: { id: 'SENT1' } }
  }
}

function memoryRpc() {
  const store = new Map<string, string>()
  const calls: string[] = []
  const state = { fail: false }
  const rpc = async (method: string, params: any) => {
    calls.push(method)
    if (state.fail) throw new Error('vault down')
    if (method === 'auth.read') {
      return {
        values: Object.fromEntries(params.keys.map((k: string) => [k, store.get(k) ?? null])),
      }
    }
    if (method === 'auth.write') {
      for (const [k, v] of Object.entries(params.values)) {
        if (v === null) store.delete(k)
        else store.set(k, v as string)
      }

      return {}
    }
    if (method === 'auth.clear') store.clear()

    return {}
  }

  return {
    store,
    calls,
    rpc,
    get fail() {
      return state.fail
    },
    set fail(value: boolean) {
      state.fail = value
    },
  }
}

function harness() {
  const sockets: FakeSocket[] = []
  const events: Array<[string, any]> = []
  const memory = memoryRpc()
  const accounts = new Accounts(
    async (_account, keys) => {
      const socket = new FakeSocket()

      socket.creds = await keys.loadCreds()

      sockets.push(socket)

      return socket
    },
    (account) => new SessionKeys(account, memory.rpc, codec),
    (event, payload) => events.push([event, payload]),
  )

  return { accounts, sockets, events, memory }
}

describe('quiet', () => {
  test('library console output is dropped', () => {
    const saved = { ...console }
    const written: string[] = []
    const write = process.stdout.write.bind(process.stdout)

    silenceConsole()
    process.stdout.write = ((chunk: string) => {
      written.push(String(chunk))

      return true
    }) as typeof process.stdout.write
    try {
      console.info('Closing session:', { privKey: 'SECRET' })
      console.log('x')
      console.error('y')
    } finally {
      process.stdout.write = write
      Object.assign(console, saved)
    }
    expect(written).toEqual([])
  })
})

describe('frames', () => {
  test('splits lines across chunks and rejects junk', () => {
    const reader = new FrameReader()
    const line = encodeFrame({ t: 'evt', e: 'x', p: { a: 1 } })

    expect(reader.push(bytes(line.slice(0, 5)))).toEqual([])
    expect(reader.push(bytes(line.slice(5) + line))).toHaveLength(2)
    expect(() => new FrameReader().push(bytes('nope\n'))).toThrow()
    expect(() => new FrameReader().push(bytes('{"t":"zzz"}\n'))).toThrow()
  })

  test('the limit counts bytes, not characters', () => {
    const wide = 'é'.repeat(MAX_FRAME_BYTES / 2 + 1)

    expect(() => new FrameReader().push(bytes(`${wide}\n`))).toThrow('size limit')
  })

  test('an endless line is refused before it fills memory', () => {
    expect(() => new FrameReader().push(bytes('a'.repeat(MAX_FRAME_BYTES + 1)))).toThrow()
  })
})

describe('peer', () => {
  test('answers requests, routes replies and fails unknown methods', async () => {
    const outA: string[] = []
    const outB: string[] = []
    const a = new Peer((d) => outA.push(d), {})
    const b = new Peer((d) => outB.push(d), { echo: (p) => p })
    const pending = a.request('echo', { v: 1 })

    await b.receive(JSON.parse(outA.shift()!) as Frame)
    await a.receive(JSON.parse(outB.shift()!) as Frame)
    expect(await pending).toEqual({ v: 1 })

    const missing = a.request('nope')

    await b.receive(JSON.parse(outA.shift()!) as Frame)
    await a.receive(JSON.parse(outB.shift()!) as Frame)
    await expect(missing).rejects.toThrow('unknown method')
  })

  test('a prototype name is not a method', async () => {
    const out: string[] = []
    const peer = new Peer((d) => out.push(d), {})

    await peer.receive({ t: 'req', id: 1, m: 'constructor' })
    expect(JSON.parse(out[0]!).e.code).toBe('unknown_method')
  })

  test('internal errors do not leak their message', async () => {
    const out: string[] = []
    const peer = new Peer((d) => out.push(d), {
      boom: () => {
        throw new Error('secret detail')
      },
    })

    await peer.receive({ t: 'req', id: 1, m: 'boom' })
    expect(out[0]).not.toContain('secret detail')
  })
})

describe('hello', () => {
  function connect(bridge: Bridge) {
    const out: string[] = []
    const state = { closed: false }
    const connection: Connection = {
      write: (d) => out.push(d),
      close: () => {
        state.closed = true
      },
    }

    return { feed: bridge.open(connection), out, state, connection }
  }

  const CLIENT = 'c'.repeat(64)
  const helloFrame = (protocol = 2) =>
    bytes(encodeFrame({ t: 'req', id: 1, m: 'hello', p: { client: CLIENT, protocol } }))
  const authFrame = (proof: string) =>
    bytes(encodeFrame({ t: 'req', id: 2, m: 'auth', p: { proof } }))
  const join = (bridge: Bridge) => {
    const client = connect(bridge)

    client.feed(helloFrame())
    const { server } = JSON.parse(client.out[0]!).r

    client.feed(authFrame(handshakeProof(TOKEN, 'server', server, CLIENT)))

    return client
  }

  test('the bridge proves the token on hello without sending it', () => {
    const client = connect(new Bridge(TOKEN, async () => new FakeSocket(), codec))

    client.feed(helloFrame())
    const r = JSON.parse(client.out[0]!).r

    expect(r).toMatchObject({ protocol: 2, bridge: '0.1.0' })
    expect(r.server).toMatch(/^[0-9a-f]{64}$/)
    expect(r.proof).toBe(handshakeProof(TOKEN, 'bridge', CLIENT, r.server))
    expect(client.out[0]).not.toContain(TOKEN)
    expect(client.state.closed).toBe(false)
  })

  test('a server proof made with another token is refused and the socket closed', () => {
    const client = connect(new Bridge(TOKEN, async () => new FakeSocket(), codec))

    client.feed(helloFrame())
    const { server } = JSON.parse(client.out[0]!).r

    client.feed(authFrame(handshakeProof('y'.repeat(40), 'server', server, CLIENT)))
    expect(JSON.parse(client.out[1]!).e.code).toBe('unauthorized')
    expect(client.state.closed).toBe(true)
  })

  test('a malformed proof is refused as unauthorized, not thrown', () => {
    for (const proof of ['é'.repeat(64), 'ab', 42]) {
      const client = connect(new Bridge(TOKEN, async () => new FakeSocket(), codec))

      client.feed(helloFrame())
      client.feed(bytes(encodeFrame({ t: 'req', id: 2, m: 'auth', p: { proof } })))
      expect(JSON.parse(client.out[1]!).e.code).toBe('unauthorized')
      expect(client.state.closed).toBe(true)
    }
  })

  test('a server of protocol 1, which ignores attempts, is refused before any command', () => {
    const client = connect(new Bridge(TOKEN, async () => new FakeSocket(), codec))

    client.feed(helloFrame(1))
    expect(JSON.parse(client.out[0]!).e.code).toBe('protocol_mismatch')
    expect(client.state.closed).toBe(true)
  })

  test('anything before hello, or a command before auth, closes the socket', () => {
    const early = connect(new Bridge(TOKEN, async () => new FakeSocket(), codec))

    early.feed(bytes(encodeFrame({ t: 'req', id: 1, m: 'stats' })))
    expect(early.out).toEqual([])
    expect(early.state.closed).toBe(true)

    const unproven = connect(new Bridge(TOKEN, async () => new FakeSocket(), codec))

    unproven.feed(helloFrame())
    unproven.feed(bytes(encodeFrame({ t: 'req', id: 2, m: 'account.start', p: { account: 'b' } })))
    expect(unproven.out).toHaveLength(1)
    expect(unproven.state.closed).toBe(true)
  })

  test('a server that proved the token is served, and every server copy side by side', async () => {
    const sockets: FakeSocket[] = []
    const bridge = new Bridge(
      TOKEN,
      async () => {
        sockets.push(new FakeSocket())

        return sockets.at(-1)!
      },
      codec,
    )
    const first = join(bridge)

    expect(JSON.parse(first.out[1]!).ok).toBe(true)
    first.feed(bytes(encodeFrame({ t: 'req', id: 3, m: 'stats' })))
    await tick()
    expect(JSON.parse(first.out[2]!).r.accounts).toEqual([])

    const second = join(bridge)

    expect(first.state.closed).toBe(false)
    expect(second.state.closed).toBe(false)
    first.feed(bytes(encodeFrame({ t: 'req', id: 4, m: 'account.start', p: { account: 'bot_1' } })))
    await tick()
    const states = (out: string[]) =>
      out.map((line) => JSON.parse(line)).filter((frame) => frame.e === 'account.state')

    expect(bridge.accounts.list()).toHaveLength(1)
    sockets[0]!.fire('connection.update', { connection: 'open' })
    bridge.closed(first.connection)
    expect(bridge.accounts.list()).toHaveLength(1)
    bridge.closed(second.connection)
    await tick()
    expect(bridge.accounts.list()).toEqual([])
    expect(states(first.out)).toHaveLength(1)
    expect(states(second.out)).toEqual(states(first.out))
  })
})

describe('accounts', () => {
  test('start, QR, pairing code, open and a text message', async () => {
    const { accounts, sockets, events } = harness()

    await accounts.start('bot_1')
    const socket = sockets[0]!
    const code = accounts.pairingCode('bot_1', '5511999990000')

    socket.fire('connection.update', { qr: 'QR-DATA' })
    expect(await code).toEqual({ code: 'ABCD1234' })
    socket.fire('connection.update', { connection: 'open' })
    socket.fire('messages.upsert', {
      type: 'notify',
      messages: [
        {
          key: { remoteJid: '5511888880000@s.whatsapp.net', id: 'M1', fromMe: false },
          pushName: 'Maria',
          messageTimestamp: 1764936000,
          message: { conversation: 'oi' },
        },
        { key: { remoteJid: 'status@broadcast', id: 'S1' }, message: { conversation: 'x' } },
      ],
    })
    expect(events).toEqual([
      ['account.qr', { account: 'bot_1', generation: 0, qr: 'QR-DATA' }],
      ['account.state', { account: 'bot_1', generation: 0, state: 'open' }],
      [
        'message.received',
        {
          account: 'bot_1',
          generation: 0,
          id: 'M1',
          chat: '5511888880000@s.whatsapp.net',
          sender: '5511888880000@s.whatsapp.net',
          fromMe: false,
          group: false,
          pushName: 'Maria',
          kind: 'text',
          text: 'oi',
          timestamp: 1764936000,
        },
      ],
    ])
  })

  test('history and appended messages go out as message.history, recent ones only', async () => {
    const { accounts, sockets, events } = harness()

    await accounts.start('bot_1', 2)
    const socket = sockets[0]!
    const now = Math.floor(Date.now() / 1000)
    const old = now - 91 * 86_400
    const text = (id: string, at: number) => ({
      key: { remoteJid: '5511888880000@s.whatsapp.net', id, fromMe: false },
      messageTimestamp: at,
      message: { conversation: id },
    })

    socket.fire('connection.update', { connection: 'open' })
    socket.fire('messaging-history.set', {
      messages: [
        text('H1', now - 86_400),
        text('OLD', old),
        { ...text('UNDATED', now), messageTimestamp: undefined },
        { ...text('ZERO', now), messageTimestamp: 0 },
      ],
      isLatest: true,
    })
    socket.fire('messages.upsert', { type: 'append', messages: [text('A1', now)] })
    socket.fire('messages.upsert', {
      type: 'notify',
      messages: [{ key: { remoteJid: '5511888880000@s.whatsapp.net', id: 'X' } }],
    })

    expect(
      events.filter(([name]) => name === 'message.history').map(([, p]) => [p.id, p.generation]),
    ).toEqual([
      ['H1', 2],
      ['A1', 2],
    ])
    expect(events.some(([name]) => name === 'message.received')).toBe(false)
    expect(accounts.tally.take()).toBe('dropped_no_content=1 dropped_no_date=2 history=2 opened=1')
    expect(accounts.tally.take()).toBeUndefined()
  })

  test('a picture leaves as bytes only, for this attempt, null when hidden or missing', async () => {
    const { accounts, sockets } = harness()

    await accounts.start('bot_1', 2)
    await expect(accounts.picture('bot_1', 2, '5511888880000@s.whatsapp.net')).rejects.toThrow(
      'not connected',
    )
    sockets[0]!.fire('connection.update', { connection: 'open' })
    expect(await accounts.picture('bot_1', 2, '5511888880000@s.whatsapp.net')).toEqual({
      image: 'AQID',
    })
    expect(await accounts.picture('bot_1', 2, '5511777770000@s.whatsapp.net')).toEqual({
      image: null,
    })
    expect(await accounts.picture('bot_1', 2, '1203630@g.us')).toEqual({ image: null })
    await expect(accounts.picture('bot_1', 1, '5511888880000@s.whatsapp.net')).rejects.toThrow()
    await expect(accounts.picture('bot_1', 2, 'everyone')).rejects.toThrow('invalid chat')
  })

  test('sending checks the recipient and the size, and quotes the message', async () => {
    const { accounts, sockets } = harness()

    await accounts.start('bot_1')
    await expect(
      accounts.send({ account: 'bot_1', to: '5511888880000@s.whatsapp.net', text: 'oi' }),
    ).rejects.toThrow('not connected')
    sockets[0]!.fire('connection.update', { connection: 'open' })
    await expect(accounts.send({ account: 'bot_1', to: 'everyone', text: 'oi' })).rejects.toThrow()
    await expect(
      accounts.send({
        account: 'bot_1',
        to: '5511888880000@s.whatsapp.net',
        text: 'a'.repeat(4097),
      }),
    ).rejects.toThrow()
    expect(
      await accounts.send({
        account: 'bot_1',
        to: '5511888880000@s.whatsapp.net',
        text: 'resposta',
        quote: { id: 'M1', text: 'oi' },
      }),
    ).toEqual({ id: 'SENT1' })
    await expect(
      accounts.send({
        account: 'bot_1',
        to: '5511888880000@s.whatsapp.net',
        text: 'resposta',
        generation: 999,
      }),
    ).rejects.toThrow('another pairing attempt')
    await expect(
      accounts.reply({ account: 'bot_1', to: '5511888880000@s.whatsapp.net', text: 'resposta' }),
    ).rejects.toThrow('generation required')
    await expect(
      accounts.reply({
        account: 'bot_1',
        to: '5511888880000@s.whatsapp.net',
        text: 'resposta',
        generation: 999,
      }),
    ).rejects.toThrow('another pairing attempt')
    expect(sockets[0]!.sent).toHaveLength(1)
    expect(sockets[0]!.sent[0]).toMatchObject({
      text: 'resposta',
      quoted: { key: { id: 'M1', fromMe: false, remoteJid: '5511888880000@s.whatsapp.net' } },
    })
  })

  test('a dropped connection reconnects with the saved session', async () => {
    const { accounts, sockets, memory } = harness()

    await accounts.start('bot_1')
    memory.store.set(
      'creds',
      codec.encode({ ...codec.initCreds(), registered: true, marker: 'saved' }),
    )
    sockets[0]!.fire('connection.update', {
      connection: 'close',
      lastDisconnect: { error: { output: { statusCode: 515 } } },
    })
    await tick()
    expect(sockets).toHaveLength(2)
    expect(sockets[1]!.creds.marker).toBe('saved')
    expect(accounts.list()).toEqual([{ account: 'bot_1', state: 'connecting' }])
  })

  test('unlinked from the phone: the session is wiped and nothing reconnects', async () => {
    const { accounts, sockets, events, memory } = harness()

    await accounts.start('bot_1')
    memory.store.set('creds', 'x')
    sockets[0]!.fire('connection.update', {
      connection: 'close',
      lastDisconnect: { error: { output: { statusCode: 401 } } },
    })
    await tick()
    expect(sockets).toHaveLength(1)
    expect(memory.store.size).toBe(0)
    expect(events.at(-1)).toEqual([
      'account.state',
      { account: 'bot_1', generation: 0, state: 'logged-out', reason: 401 },
    ])
  })

  test('a revoked session the server could not delete is never reused', async () => {
    const { accounts, sockets, memory } = harness()

    await accounts.start('bot_1')
    memory.store.set('creds', 'revoked')
    memory.fail = true
    sockets[0]!.fire('connection.update', {
      connection: 'close',
      lastDisconnect: { error: { output: { statusCode: 401 } } },
    })
    await tick()
    await expect(accounts.start('bot_1')).rejects.toThrow('vault down')
    expect(memory.store.get('creds')).toBe('revoked')
    memory.fail = false
    await accounts.start('bot_1')
    expect(memory.store.has('creds')).toBe(false)
    expect(sockets).toHaveLength(2)
    await accounts.stopAll()
  })

  test('two starts after a revoked session open a single connection', async () => {
    const { accounts, sockets, memory } = harness()

    await accounts.start('bot_1')
    memory.fail = true
    sockets[0]!.fire('connection.update', {
      connection: 'close',
      lastDisconnect: { error: { output: { statusCode: 401 } } },
    })
    await tick()
    memory.fail = false
    await Promise.all([accounts.start('bot_1'), accounts.start('bot_1')])
    expect(sockets).toHaveLength(2)
    expect(accounts.list()).toHaveLength(1)
    await accounts.stopAll()
  })

  test('after an unlink whose clear failed, a start clears before reusing anything', async () => {
    const { accounts, sockets, memory } = harness()

    await accounts.start('bot_1')
    sockets[0]!.fire('connection.update', { connection: 'open' })
    memory.store.set('creds', 'unlinked')
    sockets[0]!.logout = async () => {
      sockets[0]!.loggedOut = true
      memory.fail = true
    }
    expect(await accounts.logout('bot_1')).toEqual({ cleared: false })
    expect(sockets[0]!.loggedOut).toBe(true)
    expect(memory.store.get('creds')).toBe('unlinked')
    await expect(accounts.start('bot_1')).rejects.toThrow('vault down')
    memory.fail = false
    await accounts.start('bot_1')
    expect(memory.store.has('creds')).toBe(false)
    await accounts.stopAll()
  })

  test('an unlink whose clear failed keeps retrying until the server confirms', async () => {
    const { accounts, sockets, memory } = harness()

    await accounts.start('bot_1')
    sockets[0]!.fire('connection.update', { connection: 'open' })
    memory.store.set('creds', 'unlinked')
    sockets[0]!.logout = async () => {
      memory.fail = true
    }
    expect(await accounts.logout('bot_1')).toEqual({ cleared: false })
    memory.fail = false
    await new Promise((resolve) => setTimeout(resolve, 1100))
    expect(memory.store.has('creds')).toBe(false)
    expect(sockets).toHaveLength(1)
  })

  test('a stopped attempt never starts again; a newer one replaces an older socket', async () => {
    const { accounts, sockets, events } = harness()

    await accounts.start('bot_1', 3)
    await accounts.stop('bot_1', 4)
    await expect(accounts.start('bot_1', 3)).rejects.toThrow('already stopped')
    await expect(accounts.start('bot_1', 4)).rejects.toThrow('already stopped')
    await accounts.start('bot_1', 5)
    await accounts.start('bot_1', 6)
    expect(sockets).toHaveLength(3)
    expect(sockets[1]!.ended).toBe(true)
    await accounts.start('bot_1', 6)
    expect(sockets).toHaveLength(3)
    sockets[2]!.fire('connection.update', { connection: 'open' })
    expect(events.at(-1)).toEqual([
      'account.state',
      { account: 'bot_1', generation: 6, state: 'open' },
    ])
    await expect(accounts.start('bot_1', -1)).rejects.toThrow('invalid generation')
    await accounts.stopAll()
  })

  test('a stop that arrives while a start replaces a socket still wins', async () => {
    const { accounts, sockets } = harness()

    await accounts.start('bot_1', 1)
    let release: () => void = () => {}

    ;(sockets[0] as any).end = () =>
      new Promise<void>((resolve) => {
        release = resolve
      })
    const starting = accounts.start('bot_1', 2)
    const stopping = accounts.stop('bot_1', 2)

    await tick()
    release()
    await starting
    await stopping
    expect(accounts.list()).toEqual([])
    await expect(accounts.start('bot_1', 2)).rejects.toThrow('already stopped')
  })

  test('stop, logout and the pairing code only act on their own generation', async () => {
    const { accounts, sockets } = harness()

    await accounts.start('bot_1', 7)
    sockets[0]!.fire('connection.update', { connection: 'open' })
    await accounts.stop('bot_1', 6)
    expect(accounts.list()).toHaveLength(1)
    await expect(accounts.logout('bot_1', 6)).rejects.toThrow('another attempt')
    await expect(accounts.pairingCode('bot_1', '5511999990000', 6)).rejects.toThrow(
      'another attempt',
    )
    expect(sockets[0]!.loggedOut).toBe(false)
    await accounts.logout('bot_1', 7)
    expect(sockets[0]!.loggedOut).toBe(true)
    await expect(accounts.start('bot_1', 7)).rejects.toThrow('already stopped')
  })

  test('each generation reads and clears its own session on the server', async () => {
    const seen: any[] = []
    const keys = new SessionKeys(
      'bot_1',
      async (method, params) => {
        seen.push({ method, ...(params as object) })

        return { values: {} }
      },
      codec,
      4,
    )

    await keys.loadCreds()
    await keys.clear()
    expect(seen.map((call) => call.generation)).toEqual([4, 4])
  })

  test('writes and clears carry growing sequence numbers', async () => {
    const seen: any[] = []
    const keys = new SessionKeys(
      'bot_1',
      async (method, params) => {
        seen.push({ method, ...(params as object) })

        return { values: {} }
      },
      codec,
    )

    await keys.loadCreds()
    await keys.saveCreds()
    await keys.clear()
    expect(seen.map((call) => call.method)).toEqual(['auth.read', 'auth.write', 'auth.clear'])
    expect(seen[2].seq).toBeGreaterThan(seen[1].seq)
  })

  test('logout without an open connection keeps the session and can be retried', async () => {
    const { accounts, sockets, memory } = harness()

    await accounts.start('bot_1')
    memory.store.set('creds', 'x')
    await expect(accounts.logout('bot_1')).rejects.toThrow('not connected')
    expect(sockets[0]!.loggedOut).toBe(false)
    expect(memory.store.get('creds')).toBe('x')
    expect(accounts.list()).toHaveLength(1)
  })

  test('a failed unlink request keeps the session', async () => {
    const { accounts, sockets, memory } = harness()

    await accounts.start('bot_1')
    sockets[0]!.fire('connection.update', { connection: 'open' })
    memory.store.set('creds', 'x')
    sockets[0]!.logout = async () => {
      throw new Error('network')
    }
    await expect(accounts.logout('bot_1')).rejects.toThrow('network')
    expect(memory.store.get('creds')).toBe('x')
  })

  test('logout unlinks the device and clears the session', async () => {
    const { accounts, sockets, memory } = harness()

    await accounts.start('bot_1')
    sockets[0]!.fire('connection.update', { connection: 'open' })
    memory.store.set('creds', 'x')
    expect(await accounts.logout('bot_1')).toEqual({ cleared: true })
    expect(sockets[0]!.loggedOut).toBe(true)
    expect(memory.store.size).toBe(0)
    expect(accounts.list()).toEqual([])
  })

  test('stopAll ends sockets without unlinking', async () => {
    const { accounts, sockets } = harness()

    await accounts.start('bot_1')
    await accounts.stopAll()
    expect(sockets[0]!.ended).toBe(true)
    expect(sockets[0]!.loggedOut).toBe(false)
  })

  test('a start whose session read fails leaves nothing behind', async () => {
    const { accounts, memory } = harness()
    const read = memory.rpc

    memory.fail = true
    await expect(accounts.start('bot_1')).rejects.toThrow('vault down')
    expect(accounts.list()).toEqual([])
    memory.fail = false
    expect(await accounts.start('bot_1')).toEqual({ state: 'connecting' })
    expect(read).toBe(memory.rpc)
  })

  test('a reopen that fails is retried, not abandoned', async () => {
    const { accounts, sockets, memory } = harness()

    await accounts.start('bot_1')
    memory.fail = true
    sockets[0]!.fire('connection.update', {
      connection: 'close',
      lastDisconnect: { error: { output: { statusCode: 515 } } },
    })
    await tick()
    expect(sockets).toHaveLength(1)
    memory.fail = false
    await new Promise((resolve) => setTimeout(resolve, 2100))
    expect(sockets).toHaveLength(2)
    await accounts.stopAll()
  })

  test('invalid account ids are refused', async () => {
    const { accounts } = harness()

    await expect(accounts.start('../x')).rejects.toThrow('invalid account')
  })

  test('group messages carry the sender; media is marked as other', () => {
    expect(
      toIncoming('a', {
        key: { remoteJid: '1203@g.us', id: 'G1', participant: '5511@s.whatsapp.net' },
        message: { imageMessage: {} },
      }),
    ).toMatchObject({ group: true, sender: '5511@s.whatsapp.net', kind: 'other' })
  })
})

describe('session', () => {
  test('creds and keys round-trip through the server with their bytes intact', async () => {
    const memory = memoryRpc()
    const keys = new SessionKeys('bot_1', memory.rpc, codec)
    const creds = await keys.loadCreds()

    expect(keys.registered()).toBe(false)
    await keys.saveCreds()
    await keys.set({ 'pre-key': { '1': { public: Buffer.from([1, 2, 3]) }, '2': null } })

    const again = new SessionKeys('bot_1', memory.rpc, codec)
    const loaded = await again.loadCreds()

    expect(Buffer.from(loaded.noiseKey.private).equals(Buffer.from(creds.noiseKey.private))).toBe(
      true,
    )
    const got = await again.get('pre-key', ['1', '2'])

    expect(Buffer.from(got['1'].public)).toEqual(Buffer.from([1, 2, 3]))
    expect(got['2']).toBeUndefined()
    expect([...memory.store.keys()].sort()).toEqual(['creds', 'pre-key:1'])
  })
})

describe('listen address', () => {
  test('only an absolute unix socket path; never tcp', () => {
    expect(parseListen('unix:/run/x.sock')).toEqual({ unix: '/run/x.sock' })
    expect(() => parseListen('unix:x.sock')).toThrow()
    expect(() => parseListen('tcp://127.0.0.1:7471')).toThrow()
  })

  test('starts only with MEXERICA_WHATSAPP=true', () => {
    expect(whatsappEnabled({ MEXERICA_WHATSAPP: 'true' })).toBe(true)
    expect(whatsappEnabled({ MEXERICA_WHATSAPP: 'false' })).toBe(false)
    expect(whatsappEnabled({})).toBe(false)
  })
})

describe('switched off', () => {
  test('with MEXERICA_WHATSAPP not true the bridge exits at once without listening', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'wa-off-'))
    const socket = `${dir}/run/bridge.sock`
    const run = Bun.spawn(['bun', 'run', `${import.meta.dir}/index.ts`], {
      env: {
        PATH: process.env.PATH ?? '',
        MEXERICA_WHATSAPP: 'false',
        MEXERICA_WHATSAPP_BRIDGE_TOKEN: TOKEN,
        MEXERICA_WHATSAPP_BRIDGE_LISTEN: `unix:${socket}`,
      },
      stdout: 'ignore',
      stderr: 'ignore',
    })

    expect(await run.exited).toBe(0)
    expect(await Bun.file(socket).exists()).toBe(false)
  })

  test('the compose overlay passes the switch to the bridge and restarts it only on failure', async () => {
    const compose = await Bun.file(
      `${import.meta.dir}/../../../deploy/mexerica/whatsapp.compose.yml`,
    ).text()
    const bridge = compose.slice(compose.indexOf('whatsapp-bridge:'), compose.indexOf('  backend:'))

    expect(bridge).toContain('restart: on-failure')
    expect(bridge).toContain('MEXERICA_WHATSAPP: ${MEXERICA_WHATSAPP:-false}')
    expect(compose).not.toMatch(/ports:/)
  })
})
