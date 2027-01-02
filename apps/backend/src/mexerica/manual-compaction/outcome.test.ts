import { expect, test } from 'bun:test'

import { AGENT_CAPABILITIES } from '../../../../../packages/agent-capabilities/src/agent-capabilities.ts'

import type { CapabilityRow } from '../../../../../packages/agent-capabilities/src/agent-capabilities.ts'
import { compactionResult, compactionStep, nativeCompactCommand } from './outcome'

const usage = (usedTokens: number, model = 'm') => ({ usedTokens, limitTokens: 200_000, model })
const command = (name: string) => ({ name, description: '' })

test('the command is the one the agent lists, or its adapter has while it sleeps', () => {
  expect(nativeCompactCommand('codex', [command('compact')])).toBe('/compact')
  expect(nativeCompactCommand('grok', [command('compact')])).toBe('/compact')
  expect(nativeCompactCommand('hermes', [command('compress')])).toBe('/compress')
  expect(nativeCompactCommand('hermes')).toBe('/compress')
  expect(nativeCompactCommand('pi')).toBe('/compact')
  expect(nativeCompactCommand('cursor')).toBeUndefined()
  expect(nativeCompactCommand('grok', [command('compress')])).toBeUndefined()
  expect(nativeCompactCommand('custom', [command('compact')])).toBe('/compact')
  // A list that came empty, or without it, does not make a known agent one that cannot.
  expect(nativeCompactCommand('codex', [])).toBe('/compact')
  expect(nativeCompactCommand('claude-code', [command('review')])).toBe('/compact')
})

test('each AI has a command of its own only while its cell says native', () => {
  const table = AGENT_CAPABILITIES as unknown as Record<string, CapabilityRow>

  for (const [provider, row] of Object.entries(table)) {
    const before = row.compaction
    const has = () =>
      nativeCompactCommand(provider as keyof typeof AGENT_CAPABILITIES) !== undefined

    expect({ provider, has: has() }).toEqual({ provider, has: before === 'native' })
    try {
      row.compaction = before === 'native' ? 'mexerica' : 'native'
      expect({ provider, has: has() }).toEqual({ provider, has: before !== 'native' })
    } finally {
      row.compaction = before
    }
  }
})

test('only the compaction step of the adapters counts', () => {
  expect(compactionStep({ kind: 'tool', title: 'Context compacted', status: 'completed' })).toEqual(
    { status: 'completed', detail: '' },
  )
  expect(compactionStep({ kind: 'tool', title: 'Read file', status: 'completed' })).toBeUndefined()
  expect(compactionStep({ kind: 'thought' })).toBeUndefined()
})

test('success needs the agent to say so, or less context in use', () => {
  expect(compactionResult({ text: '', step: { status: 'completed', detail: '' } })).toBe(
    'compacted',
  )
  expect(compactionResult({ text: 'Context compressed: 40 -> 6 messages' })).toBe('compacted')
  expect(compactionResult({ text: 'Compaction completed.\nTokens before: 9' })).toBe('compacted')
  expect(compactionResult({ text: '', usage: usage(10) }, usage(100))).toBe('compacted')
})

test('an ending without proof is never a success', () => {
  expect(compactionResult({ text: '' })).toBe('unconfirmed')
  expect(compactionResult({ text: 'Sure, I compacted it.' })).toBe('unconfirmed')
  expect(compactionResult({ text: '', usage: usage(100) }, usage(100))).toBe('unconfirmed')
  expect(compactionResult({ text: '', usage: usage(10, 'other') }, usage(100))).toBe('unconfirmed')
  expect(compactionResult({ text: 'Compression failed: x' })).toBe('unconfirmed')
  expect(compactionResult({ text: '', step: { status: 'failed', detail: 'overloaded' } })).toBe(
    'failed',
  )
  expect(
    compactionResult({
      text: '',
      step: { status: 'failed', detail: 'Not enough messages to compact.' },
    }),
  ).toBe('nothing')
  expect(compactionResult({ text: 'Nothing to compress — conversation is empty.' })).toBe('nothing')
})
