// The computers' way to the server, cut at a chosen point of a chosen message. Everything passes
// through as it is until then; the cut then closes both ends, or goes silent on both.
import { createConnection, createServer } from 'node:net'

import { freePorts } from './processes.ts'

import type { Socket } from 'node:net'

/** Where a message's connection is cut:
 *  sending  as the person sends it            opening  as its new session is asked for
 *  before   its prompt never leaves            during   half of its prompt leaves
 *  after    its prompt just arrived            accepted its receipt never comes back
 *  working  the agent is at work on it         answer   its answer never comes back
 *  end      its end never comes back           silent   its prompt arrived, then nothing passes */
export const DROPS = [
  'sending',
  'opening',
  'before',
  'during',
  'after',
  'accepted',
  'working',
  'answer',
  'end',
  'silent',
] as const
export type Drop = (typeof DROPS)[number]

type Rpc = {
  id?: number
  method?: string
  params?: { sessionId?: string }
  result?: { stopReason?: string }
}

/** One WebSocket frame at the start of `bytes`, or null until all of it is there. */
function frameAt(bytes: Buffer) {
  if (bytes.length < 2) return null
  const masked = (bytes[1] & 0x80) !== 0
  let size = bytes[1] & 0x7f
  let at = 2

  if (size === 126) {
    if (bytes.length < 4) return null
    size = bytes.readUInt16BE(2)
    at = 4
  } else if (size === 127) {
    if (bytes.length < 10) return null
    size = Number(bytes.readBigUInt64BE(2))
    at = 10
  }
  const mask = masked ? bytes.subarray(at, at + 4) : undefined

  if (masked) at += 4
  if (bytes.length < at + size) return null
  const text = (bytes[0] & 0x0f) === 1

  return {
    raw: bytes.subarray(0, at + size),
    text: () => {
      if (!text) return ''
      const body = Buffer.from(bytes.subarray(at, at + size))

      if (mask) for (let i = 0; i < body.length; i++) body[i] ^= mask[i & 3]

      return body.toString('utf8')
    },
  }
}

export async function startDropRelay(target: string) {
  const [port] = await freePorts(1)
  const upstreamPort = Number(new URL(target).port)
  /** Each message still to be cut, by its marker. */
  const plan = new Map<string, Drop>()
  const cuts: { marker: string; drop: Drop; at: number; downMs: number }[] = []
  const tunnels = new Set<{ cut: () => void }>()
  let downUntil = 0

  const cut = (marker: string, drop: Drop, close: () => void) => {
    const downMs = [0, 1_500, 6_000][Math.floor(Math.random() * 3)]

    plan.delete(marker)
    cuts.push({ marker, drop, at: Date.now(), downMs })
    if (drop !== 'silent') downUntil = Date.now() + downMs
    close()
  }

  const relayTunnel = (client: Socket, upstream: Socket, rest: Buffer) => {
    /** The message each prompt is for, by its stream and call, and by its session. */
    const calls = new Map<string, string>()
    const sessions = new Map<string, string>()
    let silent = false
    const close = () => {
      client.destroy()
      upstream.destroy()
    }
    const tunnel = { cut: close }

    tunnels.add(tunnel)
    client.once('close', () => tunnels.delete(tunnel))

    const read = (from: Socket, to: Socket, first: Buffer, onFrame: typeof fromServer) => {
      let held = first
      const take = () => {
        for (let frame = frameAt(held); frame; frame = frameAt(held)) {
          held = held.subarray(frame.raw.length)
          if (silent) continue
          if (onFrame(frame.raw, frame.text())) to.write(frame.raw)
          if (to.destroyed) return
        }
      }

      from.on('data', (chunk: Buffer) => {
        held = held.length ? Buffer.concat([held, chunk]) : chunk
        take()
      })
      take()
    }
    const rpc = (text: string): { s: string; call: Rpc } | null => {
      try {
        const outer = JSON.parse(text) as { t: string; s: string; d: string }

        return outer.t === 'data' ? { s: outer.s, call: JSON.parse(outer.d) as Rpc } : null
      } catch {
        return null
      }
    }

    /** Whether the frame goes on. */
    function fromServer(raw: Buffer, text: string): boolean {
      if (text.includes('session/new')) {
        const opening = [...plan].find(([, drop]) => drop === 'opening')

        if (opening && rpc(text)?.call.method === 'session/new') {
          cut(...opening, close)

          return false
        }
      }
      if (!text.includes('session/prompt')) return true
      const asked = rpc(text)
      const marker = text.match(/E2E_DELIVERY:[a-z0-9-]+/g)?.at(-1)

      if (asked?.call.method !== 'session/prompt' || !marker) return true
      calls.set(`${asked.s}:${String(asked.call.id)}`, marker)
      sessions.set(asked.call.params?.sessionId ?? '', marker)
      const drop = plan.get(marker)

      if (drop === 'before') cut(marker, drop, close)
      else if (drop === 'during') {
        silent = true
        client.write(raw.subarray(0, raw.length >> 1), () => cut(marker, drop, close))
      } else if (drop === 'after')
        client.write(raw, () => setTimeout(() => cut(marker, drop, close), Math.random() * 50))
      else if (drop === 'silent')
        client.write(raw, () =>
          cut(marker, drop, () => {
            silent = true
          }),
        )
      else {
        if (drop === 'working')
          setTimeout(() => cut(marker, drop, close), 300 + Math.random() * 1_000)

        return true
      }

      return false
    }
    const fromComputer = (_raw: Buffer, text: string): boolean => {
      const lost = (drop: Drop, marker = '') => {
        if (plan.get(marker) !== drop) return false
        cut(marker, drop, close)

        return true
      }

      if (text.includes('prompt_accepted'))
        return !lost('accepted', sessions.get(rpc(text)?.call.params?.sessionId ?? ''))
      if (text.includes('ACK E2E_DELIVERY'))
        return !lost('answer', /ACK (E2E_DELIVERY:[a-z0-9-]+)/.exec(text)?.[1])
      if (!text.includes('stopReason')) return true
      const ended = rpc(text)

      return !lost('end', calls.get(`${ended?.s ?? ''}:${String(ended?.call.id)}`))
    }

    read(client, upstream, rest, fromComputer)
    read(upstream, client, Buffer.alloc(0), fromServer)
  }

  const server = createServer((client) => {
    client.on('error', () => client.destroy())
    if (Date.now() < downUntil) return client.destroy()
    let head = Buffer.alloc(0)
    const onHead = (chunk: Buffer) => {
      head = Buffer.concat([head, chunk])
      const end = head.indexOf('\r\n\r\n')

      if (end < 0) return
      client.off('data', onHead)
      const upstream = createConnection(upstreamPort, '127.0.0.1')
      const lines = head.subarray(0, end).toString('latin1')

      upstream.on('error', () => client.destroy())
      upstream.once('close', () => client.destroy())
      client.once('close', () => upstream.destroy())
      if (!/^upgrade: *websocket/im.test(lines)) {
        // One request per connection: a tunnel would otherwise open on one already passed over.
        upstream.write(
          `${lines.replace(/\r\nconnection:[^\r]*/i, '')}\r\nConnection: close\r\n\r\n`,
          'latin1',
        )
        upstream.write(head.subarray(end + 4))
        client.pipe(upstream)
        // The server may keep the connection open all the same: the client is told not to use it again.
        let reply = Buffer.alloc(0)
        const onReply = (bytes: Buffer) => {
          reply = Buffer.concat([reply, bytes])
          const done = reply.indexOf('\r\n\r\n')

          if (done < 0) return
          upstream.off('data', onReply)
          const said = reply.subarray(0, done).toString('latin1')

          client.write(
            `${said.replace(/\r\n(?:connection|keep-alive):[^\r]*/gi, '')}\r\nConnection: close\r\n\r\n`,
            'latin1',
          )
          client.write(reply.subarray(done + 4))
          upstream.pipe(client)
        }

        upstream.on('data', onReply)

        return
      }
      // Frames are read here, so none may be compressed.
      const plain = lines
        .split('\r\n')
        .filter((line) => !/^sec-websocket-extensions:/i.test(line))
        .join('\r\n')
      let answer = Buffer.alloc(0)
      const onAnswer = (bytes: Buffer) => {
        answer = Buffer.concat([answer, bytes])
        const done = answer.indexOf('\r\n\r\n')

        if (done < 0) return
        upstream.off('data', onAnswer)
        client.write(answer.subarray(0, done + 4))
        relayTunnel(client, upstream, head.subarray(end + 4))
        if (answer.length > done + 4) upstream.emit('data', answer.subarray(done + 4))
      }

      upstream.on('data', onAnswer)
      upstream.write(`${plain}\r\n\r\n`, 'latin1')
    }

    client.on('data', onHead)
  })

  await new Promise<void>((done) => server.listen(port, '127.0.0.1', done))

  return {
    url: `http://127.0.0.1:${String(port)}`,
    plan,
    cuts,
    /** Cuts every computer's connection now, for `marker`. */
    cutNow: (marker: string) =>
      cut(marker, 'sending', () => {
        for (const tunnel of tunnels) tunnel.cut()
      }),
    close: () => server.close(),
  }
}
