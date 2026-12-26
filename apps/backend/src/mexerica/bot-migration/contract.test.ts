import { expect, test } from 'bun:test'

import {
  applyImportBatch,
  assertImportSelection,
  newImportBatch,
} from '@/lib/agent/bot-import/batch'
import { botBundleSchema, shipsRoutinesOff } from '@/lib/agent/bot-import/manifest'

import { checkMigrationModels } from './admission'

import type { ImportOperations } from '@/lib/agent/bot-import/batch'

const daily = {
  key: 'summary',
  name: 'Morning summary',
  prompt: 'Draft a note.',
  requestedEnabled: false,
  timeZone: 'America/Sao_Paulo',
  schedule: { kind: 'cron', expression: '30 8 * * 1-5' },
}
const research = { key: 'research', name: 'Research', schedules: [daily] }
const group = { key: 'brief', name: 'Brief', members: ['research', 'editor'], lead: 'editor' }
const manifest = {
  format: 'nuphos-bot-bundle',
  version: 1,
  source: { application: 'mexerica-migration', origin: 'openbot' },
  bots: [research, { key: 'editor', name: 'Editor' }],
  chats: [group],
}
const pick = { botKeys: group.members, chatKeys: ['brief'], enableSchedules: false }
const owner = { teamId: 'team', userId: 'owner', runtimeId: 'machine', agentRuntime: 'codex' }
const batch = () => newImportBatch(owner, 'digest', botBundleSchema.parse(manifest))

test.each(['openbot', 'grok-bot'])('keeps %s off at the server', (origin) => {
  const parsed = botBundleSchema.parse({ ...manifest, source: { ...manifest.source, origin } })

  expect(shipsRoutinesOff(parsed)).toBe(true)
  expect(() => assertImportSelection(batch(), { ...pick, enableSchedules: true })).toThrow()
  expect(() => assertImportSelection(batch(), { ...pick, botKeys: ['research'] })).toThrow()
})

test('rejects unreviewable capabilities even in a hand-crafted request', () => {
  const schedule = (fields: object) => ({ schedules: [{ ...daily, ...fields }] })

  for (const extra of [
    { greeting: 'Start' },
    { modelHint: 'unrequested' },
    { credentialAccess: 'all' },
    schedule({ requestedEnabled: true }),
    schedule({ schedule: { kind: 'interval', seconds: 3600 } }),
    schedule({ schedule: { kind: 'cron', expression: 'invalid' } }),
    schedule({ schedule: { kind: 'event', event: 'gmail.new_message' } }),
  ])
    expect(
      botBundleSchema.safeParse({ ...manifest, bots: [{ ...research, ...extra }], chats: [] })
        .success,
    ).toBe(false)
  expect(
    botBundleSchema.safeParse({
      ...manifest,
      chats: [{ ...group, memories: ['Only in this group'] }],
    }).success,
  ).toBe(false)
  expect(botBundleSchema.safeParse({ ...manifest, connections: ['Account'] }).success).toBe(false)
})

test('a failed member holds the group until retry and successful members are not duplicated', async () => {
  const plan = batch()
  const applied: string[] = []
  let fail = true
  const ops: ImportOperations = {
    checkAccess: async () => {},
    save: async () => {},
    bot: async (bot) => {
      if (fail && bot.key === 'editor') throw new Error('Hold')
      applied.push(bot.key)

      return []
    },
    chat: async (chat, _item, members, lead) => {
      expect(members).toHaveLength(2)
      expect(lead).toBe(plan.items[1]!.sessionId)
      applied.push(chat.key)

      return []
    },
  }

  await applyImportBatch(plan, owner, pick, ops)
  expect(applied).toEqual(['research'])
  expect(plan.items[2]?.state).toBe('failed')
  fail = false
  await applyImportBatch(plan, owner, pick, ops)
  await applyImportBatch(plan, owner, pick, ops)
  expect(applied).toEqual(['research', 'editor', 'brief'])
})

test('the app can pick an exact destination model only for a selected migrated Bot', async () => {
  const receipt = batch()
  const choice = { key: 'research', model: 'model-a' }
  const read = async (teamId: string, runtime: string, model?: string, user?: string) => {
    expect([teamId, runtime, model, user]).toEqual(['team', 'machine', undefined, 'owner'])

    return { models: [{ id: 'model-a', name: 'A' }] }
  }
  const verify = (models: (typeof choice)[]) =>
    checkMigrationModels(receipt, { ...pick, models }, read)

  await verify([choice])
  await expect(verify([choice, choice])).rejects.toThrow()
  await expect(verify([{ ...choice, model: 'unavailable' }])).rejects.toThrow()
  await expect(verify([{ ...choice, key: 'other' }])).rejects.toThrow()
  const legacy = botBundleSchema.parse({
    ...manifest,
    source: { application: 'grok-bot', exportedAt: '2026-10-01T00:00:00Z' },
  })

  await expect(
    checkMigrationModels({ ...receipt, manifest: legacy }, { ...pick, models: [choice] }, read),
  ).rejects.toThrow()
})
