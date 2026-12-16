import { describe, expect, test } from 'bun:test'

import { prepareChatPayload } from '../context-budget'
import { clientTimeBlock } from '../language-prompt'

import { stabilizeGatewayPayload } from './gateway-normalize'

function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object') {
    for (const child of Object.values(value)) deepFreeze(child)
    Object.freeze(value)
  }

  return value
}

describe('cache-prefix gateway normalization', () => {
  test('returns the exact payload reference when disabled or hosted', () => {
    const payload = deepFreeze({
      model: 'dynamic/mexerica',
      max_tokens: 100,
      messages: [
        {
          role: 'system',
          content: `Static\n\n${clientTimeBlock('UTC', new Date('2026-12-14T12:00:00Z'))}`,
        },
        { role: 'user', content: 'Hello' },
      ],
    })

    const off = stabilizeGatewayPayload(payload, { enabled: false, hosted: false })

    expect(off.payload).toBe(payload)
    expect(off.stats).toMatchObject({ enabled: false, changed: false, reason: 'disabled' })

    const hosted = stabilizeGatewayPayload(payload, { enabled: true, hosted: true })

    expect(hosted.payload).toBe(payload)
    expect(hosted.stats).toMatchObject({ enabled: false, changed: false, reason: 'hosted' })
  })

  test('extracts volatile client time from system and keeps system bytes identical across dates', () => {
    const day1 = deepFreeze({
      model: 'dynamic/mexerica',
      max_tokens: 200,
      tools: [{ type: 'function', function: { name: 'read' } }],
      messages: [
        {
          role: 'system',
          content: `Core instructions.\n\n${clientTimeBlock('America/Sao_Paulo', new Date('2026-12-14T15:00:00Z'))}`,
        },
        { role: 'user', content: 'First question' },
        { role: 'assistant', content: 'First answer' },
        { role: 'user', content: 'Second question' },
      ],
    })

    const day2 = deepFreeze({
      ...day1,
      messages: [
        {
          role: 'system',
          content: `Core instructions.\n\n${clientTimeBlock('America/Sao_Paulo', new Date('2026-12-15T15:00:00Z'))}`,
        },
        ...day1.messages.slice(1),
      ],
    })

    const res1 = stabilizeGatewayPayload(day1, { enabled: true, hosted: false })
    const res2 = stabilizeGatewayPayload(day2, { enabled: true, hosted: false })

    expect(res1.stats.changed).toBe(true)
    expect(res1.stats.reason).toBe('stabilized')
    expect(res1.stats.volatile_blocks_moved).toBe(1)
    expect(res1.stats.system_hash).toBe(res2.stats.system_hash)
    expect(res1.stats.prefix_hash).toBe(res2.stats.prefix_hash)
    expect(res1.payload.tools).toBe(day1.tools)
    expect((res1.payload.messages as { content: string }[])[0]?.content).toBe('Core instructions.')
    expect((res2.payload.messages as { content: string }[])[0]?.content).toBe('Core instructions.')
    expect((res1.payload.messages as { content: string }[])[3]?.content).toContain(
      'date=2026-12-14',
    )
    expect((res2.payload.messages as { content: string }[])[3]?.content).toContain(
      'date=2026-12-15',
    )
  })

  test('supports TextContentPart[] user messages without mutating inputs', () => {
    const payload = deepFreeze({
      model: 'dynamic/mexerica',
      max_tokens: 100,
      messages: [
        {
          role: 'system',
          content: `Rules\n\n${clientTimeBlock('UTC', new Date('2026-12-16T00:00:00Z'))}`,
        },
        {
          role: 'user',
          content: [{ type: 'text', text: 'Multipart prompt' }],
        },
      ],
    })

    const { payload: out, stats } = stabilizeGatewayPayload(payload, {
      enabled: true,
      hosted: false,
    })

    expect(stats.changed).toBe(true)
    expect((out.messages as { content: unknown }[])[1]?.content).toEqual([
      { type: 'text', text: 'Multipart prompt' },
      { type: 'text', text: expect.stringContaining('<mexerica_turn_state>') },
    ])
  })

  test('composes cleanly before L2 prepareChatPayload on large tool-call payloads', () => {
    const large = 'resultado '.repeat(12_000)
    const payload = deepFreeze({
      model: 'dynamic/mexerica',
      max_tokens: 100,
      messages: [
        {
          role: 'system',
          content: `Static rules\n\n${clientTimeBlock('UTC', new Date('2026-12-16T10:00:00Z'))}`,
        },
        { role: 'user', content: 'Run tools' },
        {
          role: 'assistant',
          content: null,
          tool_calls: [{ id: 'a', type: 'function', function: { name: 'read', arguments: '{}' } }],
        },
        { role: 'tool', tool_call_id: 'a', name: 'read', content: large },
        {
          role: 'assistant',
          content: null,
          tool_calls: [{ id: 'b', type: 'function', function: { name: 'read', arguments: '{}' } }],
        },
        { role: 'tool', tool_call_id: 'b', name: 'read', content: 'short' },
        {
          role: 'assistant',
          content: null,
          tool_calls: [{ id: 'c', type: 'function', function: { name: 'read', arguments: '{}' } }],
        },
        { role: 'tool', tool_call_id: 'c', name: 'read', content: 'short' },
      ],
    })

    const stabilized = stabilizeGatewayPayload(payload, { enabled: true, hosted: false })
    const prepared = prepareChatPayload(stabilized.payload, { enabled: true, hosted: false })

    expect(stabilized.stats.reason).toBe('stabilized')
    expect(prepared.stats.reason).toBe('pruned')
    expect(prepared.stats.saved_bytes).toBe(
      prepared.stats.before_bytes - prepared.stats.after_bytes,
    )
    expect((prepared.payload.messages as { content: string }[])[0]?.content).toBe('Static rules')
    expect((prepared.payload.messages as { role: string; content: string }[]).at(-1)).toMatchObject(
      {
        role: 'user',
        content: expect.stringContaining('date=2026-12-16'),
      },
    )
  })

  test('fails open preserving original reference for ambiguous history or > MAX_MESSAGES', () => {
    const orphan = deepFreeze({
      model: 'dynamic/mexerica',
      max_tokens: 100,
      messages: [
        { role: 'system', content: clientTimeBlock('UTC', new Date('2026-12-16T00:00:00Z')) },
        { role: 'tool', tool_call_id: 'orphan', content: 'x' },
      ],
    })
    const unknownRole = deepFreeze({
      model: 'dynamic/mexerica',
      max_tokens: 100,
      messages: [{ role: 'model', content: 'hi' }],
    })
    const oversized = {
      model: 'dynamic/mexerica',
      max_tokens: 100,
      messages: Array.from({ length: 8_193 }, () => ({ role: 'user', content: 'x' })),
    }

    const r1 = stabilizeGatewayPayload(orphan, { enabled: true, hosted: false })
    const r2 = stabilizeGatewayPayload(unknownRole, { enabled: true, hosted: false })
    const r3 = stabilizeGatewayPayload(oversized, { enabled: true, hosted: false })

    expect(r1.payload).toBe(orphan)
    expect(r1.stats.reason).toBe('ambiguous_history')
    expect(r2.payload).toBe(unknownRole)
    expect(r2.stats.reason).toBe('ambiguous_history')
    expect(r3.payload).toBe(oversized)
    expect(r3.stats.reason).toBe('analysis_limit')
  })
})
