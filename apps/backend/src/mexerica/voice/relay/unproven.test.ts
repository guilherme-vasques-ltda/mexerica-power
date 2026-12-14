import { describe, expect, test } from 'bun:test'

import { UNPROVEN_TTL_MS, holdUnproven, unprovenVoiceTurn, whileUnproven } from './unproven'

import type { Sent } from './chat'

let conversations = 0
const conversation = () => `conv-unproven-${String(++conversations)}`

describe('a conversation with a request whose speaker is not proven', () => {
  test('is held from the send until the turn that took the request is over, and only it', async () => {
    const held = conversation()
    const other = conversation()
    let over: (runId: string | null) => void = () => undefined
    const done = new Promise<string | null>((resolve) => {
      over = resolve
    })
    const seen: boolean[] = []
    const send = whileUnproven(held, async () => {
      seen.push(await unprovenVoiceTurn(held))

      return { id: 'msg-1', done }
    })

    expect(await unprovenVoiceTurn(held)).toBe(false)
    await send('roda os testes')
    expect(seen).toEqual([true])
    expect(await unprovenVoiceTurn(held)).toBe(true)
    expect(await unprovenVoiceTurn(other)).toBe(false)
    over('run-1')
    await Bun.sleep(0)
    expect(await unprovenVoiceTurn(held)).toBe(false)
  })

  test('a request the chat did not take, or a send that failed, holds nothing', async () => {
    const dropped = conversation()
    const failed = conversation()

    await whileUnproven(dropped, () => Promise.resolve(null))('x')
    expect(await unprovenVoiceTurn(dropped)).toBe(false)
    const thrown = await whileUnproven(failed, () => Promise.reject(new Error('down')))('x').catch(
      (error: unknown) => error,
    )

    expect(thrown).toBeInstanceOf(Error)
    expect(await unprovenVoiceTurn(failed)).toBe(false)
  })

  test('a queued request whose turn is not known, as when the call ended first, stays held until it lapses', async () => {
    const held = conversation()
    const queued: Sent = { id: 'msg-1', queued: true, done: Promise.resolve(null) }

    await whileUnproven(held, () => Promise.resolve(queued))('x')
    await Bun.sleep(0)
    expect(await unprovenVoiceTurn(held)).toBe(true)
    expect(await unprovenVoiceTurn(held, Date.now() + UNPROVEN_TTL_MS + 1_000)).toBe(false)
  })

  test('a queued request is released once the turn that took it is over', async () => {
    const held = conversation()
    const queued: Sent = { id: 'msg-1', queued: true, done: Promise.resolve('run-queued') }

    await whileUnproven(held, () => Promise.resolve(queued))('x')
    await Bun.sleep(0)
    expect(await unprovenVoiceTurn(held)).toBe(false)
  })

  test('two requests hold on their own: the conversation is free only when both are over', async () => {
    const held = conversation()
    const first = await holdUnproven(held, 'a')
    const second = await holdUnproven(held, 'b')

    await first()
    expect(await unprovenVoiceTurn(held)).toBe(true)
    await second()
    expect(await unprovenVoiceTurn(held)).toBe(false)
  })
})
