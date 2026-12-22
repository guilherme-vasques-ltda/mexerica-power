// Who sees what a check by reads watches: its owner. Everyone else who can read the Trigger sees
// only that a check exists.
import { describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { serializeTrigger } from '@/lib/agent/trigger-service/shared'

import { sanitizeScheduledGateForRead } from '../guards'

import type { AgentTrigger } from '@/lib/agent/trigger-db'
import type { ReadsGate } from './types'

const gate: ReadsGate = {
  kind: 'reads',
  steps: [{ op: 'notes_changed', category: 'Private plans' }],
  ownerConsent: { approvedBy: 'owner', approvedAt: new Date() },
}
const trigger = {
  _id: new ObjectId(),
  userId: 'owner',
  teamId: 'team',
  name: 'Morning',
  triggerType: 'cron',
  messageTemplate: 'Go',
  enabled: true,
  configRevision: 1,
  scheduledGate: gate,
  createdAt: new Date(),
  updatedAt: new Date(),
} as AgentTrigger

describe('what a check by reads shows', () => {
  test('others see only that a check exists', () => {
    expect(sanitizeScheduledGateForRead(gate)).toEqual({ kind: 'reads' })
    expect(serializeTrigger(trigger).scheduledGate).toEqual({ kind: 'reads' })
    expect(serializeTrigger(trigger, { exposePrecheckUrl: true }).scheduledGate).toEqual({
      kind: 'reads',
    })
    expect(JSON.stringify(serializeTrigger(trigger))).not.toContain('Private plans')
  })

  test('the owner’s own view shows the steps', () => {
    expect(serializeTrigger(trigger, { exposeReadsGate: true }).scheduledGate).toEqual(gate)
    expect(serializeTrigger(trigger, true).scheduledGate).toEqual(gate)
  })

  test('the other kinds of check are shown as before', () => {
    const http = { kind: 'http', url: 'https://example.com', headers: { a: 'b' } } as never

    expect(sanitizeScheduledGateForRead(http)).toEqual({
      kind: 'http',
      url: 'https://example.com',
    })
  })
})
