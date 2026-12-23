import { describe, expect, test } from 'bun:test'

import { RelaySlots, TICKET_MS } from './limits'
import { FRAME_MAX_BYTES, parseAppMessage } from './protocol'
import { callRequest } from './requests'

test('OpenAI calls default to 1.2 without overriding an explicit 1.1 choice', () => {
  const body = { provider: 'openai', sessionId: 'test-chat' }
  const silence = { seconds: 60, maxSeconds: 300 }

  expect(callRequest(body, ['openai'], silence).model).toBe('gpt-live-1.2')
  expect(callRequest({ ...body, model: 'gpt-live-1.1' }, ['openai'], silence).model).toBe(
    'gpt-live-1.1',
  )
})

describe('the allowlist from the apps', () => {
  test('takes audio frames and the four controls with their exact fields', () => {
    expect(parseAppMessage(new Uint8Array(1920))).toMatchObject({ type: 'audio' })
    expect(parseAppMessage(new ArrayBuffer(2))).toMatchObject({ type: 'audio' })
    expect(parseAppMessage('{"type":"mute","on":true}')).toEqual({ type: 'mute', on: true })
    expect(parseAppMessage('{"type":"played","seq":3,"ms":40}')).toEqual({
      type: 'played',
      seq: 3,
      ms: 40,
    })
    expect(parseAppMessage('{"type":"hangup"}')).toEqual({ type: 'hangup' })
    expect(parseAppMessage('{"type":"answer","card":"card-2","allow":false}')).toEqual({
      type: 'answer',
      card: 'card-2',
      allow: false,
    })
    expect(parseAppMessage('{"type":"pong","n":1}')).toEqual({ type: 'pong', n: 1 })
  })

  test('refuses everything else', () => {
    for (const message of [
      new Uint8Array(0),
      new Uint8Array(3),
      new Uint8Array(FRAME_MAX_BYTES + 2),
      'not json',
      '[]',
      'null',
      '{"type":"session.update","session":{}}',
      '{"type":"mute"}',
      '{"type":"mute","on":"yes"}',
      '{"type":"mute","on":true,"extra":1}',
      '{"type":"hangup","why":"x"}',
      '{"type":"played","seq":-1,"ms":0}',
      '{"type":"pong","n":1.5}',
      '{"type":"answer","card":"card-1"}',
      '{"type":"answer","card":"card-1","allow":"yes"}',
      '{"type":"answer","card":"question-1","allow":true}',
      JSON.stringify({ type: 'hangup', pad: 'x'.repeat(1100) }),
      42,
      undefined,
    ])
      expect(parseAppMessage(message)).toBeUndefined()
  })
})

describe('the call slots', () => {
  const call = (userId: string) => ({
    userId,
    sessionId: 's',
    provider: 'openai' as const,
    model: 'gpt-live-1.1',
    voice: 'marin',
    language: 'en',
    silenceSeconds: 60,
  })

  test('one call per person and the process total, both from the settings', () => {
    let limits = { maxCalls: 2, maxCallsPerPerson: 1 }
    const slots = new RelaySlots(() => limits)

    slots.open(call('a'))
    expect(() => slots.open(call('a'))).toThrow(
      expect.objectContaining({ code: 'voice_call_active' }),
    )
    slots.open(call('b'))
    expect(() => slots.open(call('c'))).toThrow(
      expect.objectContaining({ code: 'voice_relay_busy' }),
    )
    limits = { maxCalls: 3, maxCallsPerPerson: 2 }
    slots.open(call('a'))
    expect(slots.size).toBe(3)
  })

  test('a ticket is taken once, by its own person, before it lapses', () => {
    let now = 0
    const slots = new RelaySlots(
      () => ({ maxCalls: 20, maxCallsPerPerson: 1 }),
      () => now,
    )
    const ticket = slots.open(call('a'))

    expect(slots.take(ticket.id, 'b')).toBeUndefined()
    expect(slots.take(ticket.id, 'a')).toMatchObject({ id: ticket.id, userId: 'a' })
    expect(slots.take(ticket.id, 'a')).toBeUndefined()
    now = TICKET_MS * 10
    expect(slots.size).toBe(1)
    slots.release(ticket.id)
    const late = slots.open(call('a'))

    now += TICKET_MS
    expect(slots.take(late.id, 'a')).toBeUndefined()
    expect(slots.size).toBe(0)
  })
})
