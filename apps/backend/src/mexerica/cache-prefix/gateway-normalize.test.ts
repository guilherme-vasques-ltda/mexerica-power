import { describe, expect, spyOn, test } from 'bun:test'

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

function makeTurnStateBlocks(prefix: string, count: number): string {
  return Array.from(
    { length: count },
    (_, i) => `<mexerica_turn_state><tag>${prefix}${String(i)}</tag></mexerica_turn_state>`,
  ).join('\n')
}

describe('cache-prefix gateway normalization', () => {
  test('returns the exact payload reference early when disabled or hosted without hashing', () => {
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
    const stringify = spyOn(JSON, 'stringify')

    try {
      const off = stabilizeGatewayPayload(payload, { enabled: false, hosted: false })

      expect(off.payload).toBe(payload)
      expect(off.stats).toMatchObject({ enabled: false, changed: false, reason: 'disabled' })

      const hosted = stabilizeGatewayPayload(payload, { enabled: true, hosted: true })

      expect(hosted.payload).toBe(payload)
      expect(hosted.stats).toMatchObject({ enabled: false, changed: false, reason: 'hosted' })
      expect(stringify).not.toHaveBeenCalled()
    } finally {
      stringify.mockRestore()
    }
  })

  test('extracts volatile clientTimeBlock fields while preserving static guidance identically across dates', () => {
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
    const sys1 = (res1.payload.messages as { content: string }[])[0]?.content
    const sys2 = (res2.payload.messages as { content: string }[])[0]?.content

    expect(res1.stats.changed).toBe(true)
    expect(res1.stats.reason).toBe('stabilized')
    expect(res1.stats.volatile_blocks_moved).toBe(1)
    expect(res1.stats.system_hash).toBe(res2.stats.system_hash)
    expect(res1.stats.prefix_hash).toBe(res2.stats.prefix_hash)
    expect(res1.payload.tools).toBe(day1.tools)
    expect(sys1).toBe(sys2)
    expect(sys1).toContain('Core instructions.')
    expect(sys1).toContain('Use this client time context for user-facing dates')
    expect((res1.payload.messages as { content: string }[])[3]?.content).toContain(
      'date=2026-12-14',
    )
    expect((res2.payload.messages as { content: string }[])[3]?.content).toContain(
      'date=2026-12-15',
    )
  })

  test('drops empty system messages and preserves cache_control on system TextContentPart arrays', () => {
    const volatileOnlySystem = deepFreeze({
      model: 'dynamic/mexerica',
      max_tokens: 100,
      messages: [
        {
          role: 'system',
          content:
            '<mexerica_client_time><timezone>UTC</timezone><current_date>2026-12-16</current_date></mexerica_client_time>',
        },
        { role: 'user', content: 'Hello' },
      ],
    })

    const dropped = stabilizeGatewayPayload(volatileOnlySystem, { enabled: true, hosted: false })

    expect(dropped.stats.changed).toBe(true)
    expect(dropped.payload.messages).toHaveLength(1)
    expect((dropped.payload.messages as { role: string; content: string }[])[0]).toMatchObject({
      role: 'user',
      content: expect.stringContaining('Hello\n\n<mexerica_turn_state>'),
    })

    const cachedPartsSystem = deepFreeze({
      model: 'dynamic/mexerica',
      max_tokens: 100,
      messages: [
        {
          role: 'system',
          content: [
            {
              type: 'text',
              text: 'Static cached instructions.',
              cache_control: { type: 'ephemeral' },
            },
            {
              type: 'text',
              text: '<mexerica_client_time><timezone>UTC</timezone><current_date>2026-12-16</current_date></mexerica_client_time>',
            },
          ],
        },
        {
          role: 'user',
          content: [{ type: 'text', text: 'Multipart prompt' }],
        },
      ],
    })

    const { payload: out, stats } = stabilizeGatewayPayload(cachedPartsSystem, {
      enabled: true,
      hosted: false,
    })

    expect(stats.changed).toBe(true)
    expect((out.messages as { content: unknown }[])[0]?.content).toEqual([
      {
        type: 'text',
        text: 'Static cached instructions.',
        cache_control: { type: 'ephemeral' },
      },
    ])
    expect((out.messages as { content: unknown }[])[1]?.content).toEqual([
      { type: 'text', text: 'Multipart prompt' },
      { type: 'text', text: expect.stringContaining('<mexerica_turn_state>') },
    ])

    const volatileCacheBreakpointSystem = deepFreeze({
      model: 'dynamic/mexerica',
      max_tokens: 100,
      messages: [
        {
          role: 'system',
          content: [
            { type: 'text', text: 'Static rules without cache marker.' },
            {
              type: 'text',
              text: '<mexerica_client_time><timezone>UTC</timezone><current_date>2026-12-16</current_date></mexerica_client_time>',
              cache_control: { type: 'ephemeral' },
            },
          ],
        },
        { role: 'user', content: 'hi' },
      ],
    })

    const carried = stabilizeGatewayPayload(volatileCacheBreakpointSystem, {
      enabled: true,
      hosted: false,
    })

    expect(carried.stats.changed).toBe(true)
    expect((carried.payload.messages as { content: unknown }[])[0]?.content).toEqual([
      {
        type: 'text',
        text: 'Static rules without cache marker.',
        cache_control: { type: 'ephemeral' },
      },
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
    expect((prepared.payload.messages as { content: string }[])[0]?.content).toContain(
      'Static rules',
    )
    expect((prepared.payload.messages as { role: string; content: string }[]).at(-1)).toMatchObject(
      {
        role: 'user',
        content: expect.stringContaining('date=2026-12-16'),
      },
    )
  })

  test('fails open preserving original reference for ambiguous history, > MAX_MESSAGES, or oversized system prompt', () => {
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
    const oversizedSystem = {
      model: 'dynamic/mexerica',
      max_tokens: 100,
      messages: [
        {
          role: 'system',
          content: `${'x'.repeat(513 * 1024)}${clientTimeBlock('UTC', new Date('2026-12-16T00:00:00Z'))}`,
        },
        { role: 'user', content: 'hi' },
      ],
    }

    const r1 = stabilizeGatewayPayload(orphan, { enabled: true, hosted: false })
    const r2 = stabilizeGatewayPayload(unknownRole, { enabled: true, hosted: false })
    const r3 = stabilizeGatewayPayload(oversized, { enabled: true, hosted: false })
    const r4 = stabilizeGatewayPayload(oversizedSystem, { enabled: true, hosted: false })

    expect(r1.payload).toBe(orphan)
    expect(r1.stats.reason).toBe('ambiguous_history')
    expect(r2.payload).toBe(unknownRole)
    expect(r2.stats.reason).toBe('ambiguous_history')
    expect(r3.payload).toBe(oversized)
    expect(r3.stats.reason).toBe('analysis_limit')
    expect(r4.payload).toBe(oversizedSystem)
    expect(r4.stats.reason).toBe('analysis_limit')
  })

  test('fails open without dropping content when extracted volatile blocks exceed 16 KiB or 32 blocks across array parts', () => {
    const twentyKbTurnState = deepFreeze({
      model: 'dynamic/mexerica',
      max_tokens: 100,
      messages: [
        {
          role: 'system',
          content: `Static rules.\n\n<mexerica_turn_state>\n${'k'.repeat(20 * 1024)}\n</mexerica_turn_state>`,
        },
        { role: 'user', content: 'hi' },
      ],
    })

    const largeRes = stabilizeGatewayPayload(twentyKbTurnState, { enabled: true, hosted: false })

    expect(largeRes.payload).toBe(twentyKbTurnState)
    expect(largeRes.stats).toMatchObject({ changed: false, reason: 'analysis_limit' })

    const splitArrayOverflow = deepFreeze({
      model: 'dynamic/mexerica',
      max_tokens: 100,
      messages: [
        {
          role: 'system',
          content: [
            { type: 'text', text: `Static\n${makeTurnStateBlocks('a', 20)}` },
            { type: 'text', text: makeTurnStateBlocks('b', 20) },
          ],
        },
        { role: 'user', content: 'hi' },
      ],
    })

    const splitRes = stabilizeGatewayPayload(splitArrayOverflow, { enabled: true, hosted: false })

    expect(splitRes.payload).toBe(splitArrayOverflow)
    expect(splitRes.stats).toMatchObject({ changed: false, reason: 'analysis_limit' })
  })
})
