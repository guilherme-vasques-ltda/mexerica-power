import { afterAll, beforeEach, expect, spyOn, test } from 'bun:test'

import { config } from '@/config'
import * as memorySlots from '@/lib/agent/memory-slots'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useDbChannels } from '@/lib/test/doubles/db-channels'
import { useTriggerService } from '@/lib/test/doubles/trigger-service'

import { newImportBatch } from '../lib/agent/bot-import/batch'
import { botBundleSchema } from '../lib/agent/bot-import/manifest'

// Email and calendar Triggers stay off on Mexerica until the Composio webhook secret is set
// (MEP-50). A bot template that brings such a routine must not create one, nor keep it for later.
const { importOperations } = await import('../lib/agent/bot-import/operations')

const TEAM = '0123456789abcdef01234567'
const owner = { userId: 'alice', teamId: TEAM, runtimeId: 'runtime', agentRuntime: 'codex' }
let created: Record<string, unknown>[] = []
let facts: string[] = []
const memory = spyOn(memorySlots, 'getMemoryProvider').mockImplementation(
  () =>
    ({
      records: {
        importFacts: async (input: { facts: string[] }) => {
          facts.push(...input.facts)
        },
      },
    }) as never,
)

useAgentDb({
  getConversationBySessionId: (sessionId) =>
    Promise.resolve({ sessionId, userId: 'alice', teamId: TEAM, kind: 'channel' }),
  updateBotSelf: () => Promise.resolve(true),
  upsertConversationShell: () => Promise.resolve(),
  agentConversations: () => ({ updateOne: () => Promise.resolve({ matchedCount: 1 }) }),
})
useDbChannels({ addChannelAgent: () => Promise.resolve() })
useTriggerService({
  createTrigger: (input) => {
    created.push(input as never)

    return Promise.resolve({ id: `trigger-${String(created.length)}`, name: input.name })
  },
})

const previous = { ...config.byos.composio }

afterAll(() => {
  Object.assign(config.byos.composio, previous)
  memory.mockRestore()
})
beforeEach(() => {
  created = []
  facts = []
})

const routine = (key: string, event: string) => ({
  key,
  name: key,
  prompt: 'Look at it',
  requestedEnabled: true,
  timeZone: 'UTC',
  schedule: { kind: 'event', event },
})
const daily = {
  key: 'daily',
  name: 'daily',
  prompt: 'Good morning',
  requestedEnabled: true,
  timeZone: 'UTC',
  schedule: { kind: 'cron', expression: '0 8 * * *' },
}

function importTemplate(schedules: unknown[]) {
  const manifest = botBundleSchema.parse({
    format: 'nuphos-bot-bundle',
    version: 1,
    source: { application: 'nuphos-template', templateId: 'assistant', version: '1.0.0' },
    bots: [{ key: 'assistant', name: 'Assistant', schedules }],
  })
  const batch = newImportBatch(owner, 'digest', manifest)
  const archive = { digest: 'digest', manifest, files: new Map(), expandedBytes: 0 }

  return importOperations(batch, archive, async () => {}).bot(
    manifest.bots[0]!,
    batch.items[0]!,
    true,
  )
}

for (const composio of [
  { apiKey: 'key', webhookSecret: undefined },
  { apiKey: 'key', webhookSecret: '' },
  { apiKey: undefined, webhookSecret: undefined },
]) {
  test(`a template's email and calendar routines stay blocked: ${JSON.stringify(composio)}`, async () => {
    Object.assign(config.byos.composio, composio)

    const warnings = await importTemplate([
      routine('mail', 'gmail.new_message'),
      routine('meeting', 'google-calendar.event_starting_soon'),
      daily,
    ])

    expect(warnings).toEqual([
      'mail: this schedule requires manual setup',
      'meeting: this schedule requires manual setup',
    ])
    // Only the cron routine became a Trigger; nothing was kept to set the blocked ones up later.
    expect(created).toHaveLength(1)
    expect(created[0]).toMatchObject({ triggerType: 'cron', enabled: false })
    expect(created.some((input) => input.triggerType === 'composio')).toBe(false)
    expect(facts).toEqual([])
  })
}

test('with the secret set, the same template would create both event Triggers', async () => {
  Object.assign(config.byos.composio, { apiKey: 'key', webhookSecret: 'secret' })

  await importTemplate([
    routine('mail', 'gmail.new_message'),
    routine('meeting', 'google-calendar.event_starting_soon'),
  ])

  expect(created.map((input) => input.triggerType)).toEqual(['composio', 'composio'])
})
