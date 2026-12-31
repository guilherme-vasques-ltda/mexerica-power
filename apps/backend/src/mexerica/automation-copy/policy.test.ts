import { expect, test } from 'bun:test'

import { canCopyAutomation, pausedCopy } from './policy'

import type { AgentTrigger } from '@/lib/agent/trigger-db'

const now = new Date('2026-10-01T00:00:00Z')
const expiresAt = new Date('2027-01-01T00:00:00Z')
const source: AgentTrigger = {
  name: 'Original',
  userId: 'owner',
  teamId: 'team',
  triggerType: 'cron',
  cronExpression: '0 9 * * 1',
  timeZone: 'America/Sao_Paulo',
  targetSessionId: 'first',
  messageTemplate: 'Read the first report',
  enabled: true,
  configRevision: 5,
  expiresAt,
  timeoutSeconds: 360,
  stopPoints: ['Ask before sharing'],
  notifyMode: 'news',
  reserve: { hours: 3, percent: 10 },
  createdAt: now,
  updatedAt: now,
  lastRunAt: now,
  executionAuthorizationStatus: 'valid',
  dedupeKey: 'source-key',
}
const input = {
  name: 'Second report',
  messageTemplate: 'Read the second report',
  targetSessionId: 'second',
  configRevision: 5,
  dedupeKey: 'copy-key',
}

test('preserves the schedule and limits, discards history, approvals and the original destination', () => {
  expect(pausedCopy(source, input, now)).toEqual({
    name: 'Second report',
    messageTemplate: 'Read the second report',
    targetSessionId: 'second',
    enabled: false,
    triggerType: 'cron',
    cronExpression: '0 9 * * 1',
    timeZone: 'America/Sao_Paulo',
    expiresAt,
    timeoutSeconds: 360,
    stopPoints: ['Ask before sharing'],
    notifyMode: 'news',
    reserve: { hours: 3, percent: 10 },
  })
  expect(source.enabled).toBe(true)
  expect(source.targetSessionId).toBe('first')
})

test('uses the original calendar time on rows created before per-automation time zones', () => {
  expect(pausedCopy({ ...source, timeZone: undefined }, input, now).timeZone).toBe('UTC')
})

test('refuses copying a stale revision', () => {
  expect(() => pausedCopy(source, { ...input, configRevision: 4 }, now)).toThrow(
    'Reopen the automation',
  )
})

test.each<Partial<AgentTrigger>>([
  { triggerType: 'webhook' },
  { cronExpression: '' },
  { credentialMode: 'selected' },
  { credentialMode: 'all', packageConnections: [] },
  { credentialMode: 'all', packageConnections: ['gmail'] },
  { personalReads: true },
  { itemJobs: true },
  { expiresAt: now },
  { precheck: { kind: 'http', url: 'https://example.com' } },
])('rejects an ineligible source (%o)', (patch) => {
  expect(canCopyAutomation({ ...source, ...patch }, now)).toBe(false)
  expect(() => pausedCopy({ ...source, ...patch }, input, now)).toThrow(
    'This automation cannot be copied',
  )
})
