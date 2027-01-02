import { expect, test } from 'bun:test'

import { attributionHeader, parseMessageMetadata } from '@/lib/agent/message-metadata'
import { systemSender } from '@/lib/agent/message-system-sender'

import { mayEndQuiet } from './wake-mark'

test("the mark survives storage only on Berga's own wake and never reaches the model", () => {
  const wake = { ...systemSender('berga', 'Berga'), bergaWake: 'quiet' as const }

  expect(parseMessageMetadata(wake)?.bergaWake).toBe('quiet')
  expect(parseMessageMetadata({ ...wake, bergaWake: 'tell' })?.bergaWake).toBe('tell')
  expect(parseMessageMetadata({ ...wake, bergaWake: 'other' })?.bergaWake).toBeUndefined()
  expect(
    parseMessageMetadata({ ...systemSender('github', 'GitHub'), bergaWake: 'quiet' })?.bergaWake,
  ).toBeUndefined()
  expect(
    parseMessageMetadata({
      ...wake,
      source: 'nuphos',
      sender: { type: 'user', id: 'berga', displayName: 'Someone' },
    })?.bergaWake,
  ).toBeUndefined()
  expect(attributionHeader('m1', wake)).toContain('Berga')
  expect(attributionHeader('m1', wake)).not.toContain('bergaWake')
})

test('only a late step that ended well may pass unsaid', () => {
  expect(mayEndQuiet({ status: 'done' })).toBe(true)
  for (const status of ['ready', 'blocked', 'failed', 'waiting'] as const)
    expect(mayEndQuiet({ status })).toBe(false)
  expect(mayEndQuiet(undefined)).toBe(false)
  for (const kind of ['blocked', 'incomplete', 'handoff_needed'] as const)
    expect(
      mayEndQuiet({
        status: 'done',
        outcome: { kind, summary: '', evidence: '', remaining: '', reportId: 'r', at: new Date() },
      }),
    ).toBe(false)
})
