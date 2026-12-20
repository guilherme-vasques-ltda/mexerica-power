import { expect, test } from 'bun:test'

import { dispatchPrivatePacket, PrivateHostOffline } from './dispatch'

import type { PrivateTunnelSocket } from './dispatch'

type Listener = (event: { data?: unknown }) => void

/** A computer at the end of the tunnel: it opens (or not) and answers what it is sent. */
function computer(answer: (frame: { room: string; packet: string }) => unknown[], online = true) {
  const sent: string[] = []
  const listeners = new Map<string, Set<Listener>>()
  let closed = false
  const emit = (type: string, data?: unknown) => {
    for (const listener of listeners.get(type) ?? []) listener({ data })
  }
  const socket: PrivateTunnelSocket = {
    addEventListener(type, listener) {
      listeners.set(type, (listeners.get(type) ?? new Set()).add(listener))
    },
    send(data) {
      if (!online) throw new Error('Local runtime stream is not open')
      sent.push(data)
      const frame = JSON.parse(data) as { room: string; packet: string }

      queueMicrotask(() => {
        for (const reply of answer(frame)) emit('message', JSON.stringify(reply))
      })
    },
    close() {
      if (closed) return
      closed = true
      emit('close')
    },
    async connect() {
      queueMicrotask(() => emit(online ? 'open' : 'close'))
    },
  }

  return { socket, sent, isClosed: () => closed }
}

test('the packet waits for the open stream, and only the same room answers', async () => {
  const host = computer((frame) => [
    { t: 'private', room: 'outra-sala', packet: 'nao-e-esta' },
    { t: 'private', room: frame.room, packet: 'resposta-selada' },
  ])

  const answer = await dispatchPrivatePacket('ana', 't', 'mac', 'sala-1', 'pergunta', {
    open: () => host.socket,
  })

  expect(answer).toBe('resposta-selada')
  expect(host.sent.map((data) => JSON.parse(data) as unknown)).toEqual([
    { t: 'private', room: 'sala-1', packet: 'pergunta' },
  ])
  expect(host.isClosed()).toBe(true)
})

test('a computer that is off, or that never answers, is an offline error', async () => {
  const off = computer(() => [], false)

  await expect(
    dispatchPrivatePacket('ana', 't', 'mac', 'sala-1', 'p', { open: () => off.socket }),
  ).rejects.toBeInstanceOf(PrivateHostOffline)

  const silent = computer(() => [])

  await expect(
    dispatchPrivatePacket('ana', 't', 'mac', 'sala-1', 'p', {
      open: () => silent.socket,
      timeoutMs: 10,
    }),
  ).rejects.toBeInstanceOf(PrivateHostOffline)
})
