import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { strToU8, zipSync } from 'fflate'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { applyImportBatch } from '@/lib/agent/bot-import/batch'
import { importOperations } from '@/lib/agent/bot-import/operations'
import { agentConversations } from '@/lib/agent/db'
import { agentTriggers } from '@/lib/agent/trigger-db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { useRuntimeCatalog } from '@/lib/test/doubles/runtime-catalog'
import { botPackages } from '@/mexerica/bot-packages/store'
import { cleanupExpiredBotImports } from '@/lib/agent/bot-import/cleanup'
import {
  claimBotImport,
  discardBotImport,
  getBotImport,
  readStagedBotBundle,
  stageBotBundle,
} from '@/lib/agent/bot-import/store'
import { closeDb, connectDb, db } from '@/lib/db'

import { checkMigrationModels } from './admission'

useIdentity({ getTeamMembership: async () => ({ role: 'ADMINISTRATOR' }) })
useRuntimeCatalog({
  requireRuntimeInstance: async () => ({
    status: 'active',
    provider: 'codex',
    id: 'test-box',
    kind: 'external',
    label: 'Fixture',
  }),
})

const owner = {
  teamId: new ObjectId().toHexString(),
  userId: new ObjectId().toHexString(),
  runtimeId: 'test-box',
  agentRuntime: 'codex',
}
const zip = (instructions = 'Draft a note.') =>
  zipSync({
    'manifest.json': strToU8(
      JSON.stringify({
        format: 'nuphos-bot-bundle',
        version: 1,
        source: { application: 'mexerica-migration', origin: 'openbot' },
        bots: [
          { key: 'draft', name: 'Draft', instructions, memories: ['I prefer a short summary.'] },
        ],
      }),
    ),
  })

describe.skipIf(!process.env.TEST_MONGODB_URI)('migration receipts', () => {
  const records = () =>
    db().collection<{ _id: string; teamId: string; expiresAt: Date }>('agent_bot_imports')

  beforeAll(async () => {
    if (
      config.mongoUri !== process.env.TEST_MONGODB_URI ||
      !/^nuphos_test(?:_|$)/u.test(config.mongoDb)
    )
      throw new Error('Disposable Mongo required')
    await connectDb()
  })
  afterAll(async () => {
    const filter = { teamId: owner.teamId }

    await records().deleteMany(filter)
    await agentTriggers().deleteMany(filter)
    await botPackages().deleteMany(filter)
    await agentConversations().deleteMany(filter)
    await db().collection('agent_memories').deleteMany({ ownerUserId: owner.userId })
    await closeDb()
  })

  test('no file upload for an unsigned caller, disabled feature or dangling file reference', async () => {
    await expect(stageBotBundle(owner, zip())).rejects.toThrow()
    await expect(stageBotBundle(owner, zip('Read {{file:missing}}'), '', true)).rejects.toThrow()
    const enabled = config.agent.botMigration

    try {
      config.agent.botMigration = false
      await expect(stageBotBundle(owner, zip(), '', true)).rejects.toThrow()
    } finally {
      config.agent.botMigration = enabled
    }
    expect(await records().countDocuments({ teamId: owner.teamId })).toBe(0)
  })

  // Recovery exercises the same owner and database as the preview.
  test.each(['none', 'instructions', 'package', 'skill failure'])(
    'recovery after interrupted import (%s)',
    async (scenario) => {
      const edited = scenario === 'instructions' || scenario === 'package'
      const bytes = zipSync({
        'manifest.json': strToU8(
          JSON.stringify({
            format: 'nuphos-bot-bundle',
            version: 1,
            source: { application: 'mexerica-migration', origin: 'grok-bot' },
            bots: [
              {
                key: 'brief',
                name: 'Brief',
                instructions: 'Write a summary.',
                skills: [{ key: 'notes', directory: 'notes' }],
              },
            ],
          }),
        ),
        'notes/SKILL.md': strToU8('---\nname: notes\ndescription: Prepare notes\n---\nBe brief.'),
      })
      const staged = await stageBotBundle(owner, bytes, randomUUID(), true)
      const claim = await claimBotImport(staged.id, owner)
      const item = claim.batch.items[0]!
      const { sessionId } = item
      const filter = { sessionId, teamId: owner.teamId }

      try {
        const archive = await readStagedBotBundle(staged)
        const source = claim.batch.manifest.bots[0]!
        const operations = importOperations(
          claim.batch,
          scenario === 'skill failure' ? { ...archive, files: new Map() } : archive,
          async () => {
            if (scenario === 'package')
              await botPackages().updateOne({ _id: sessionId }, { $inc: { revision: 1 } })
            if (scenario === 'instructions')
              await agentConversations().updateOne(filter, {
                $set: { instructions: 'My revision.' },
              })
            throw new Error('File staging failed')
          },
        )

        if (scenario === 'skill failure') {
          await expect(operations.bot(source, item, false)).rejects.toThrow()
        } else
          await expect(
            operations.bot(
              { ...source, files: [{ path: 'missing', destination: 'missing' }] },
              item,
              false,
            ),
          ).rejects.toThrow('File staging failed')
        const bot = await agentConversations().findOne(filter)

        if (edited)
          expect(bot?.instructions).toBe(
            scenario === 'instructions' ? 'My revision.' : source.instructions,
          )
        else expect(bot).toBeNull()
        expect(await botPackages().countDocuments({ _id: sessionId })).toBe(Number(edited))
        expect(
          await db()
            .collection('auto_mode_authorizations')
            .countDocuments({ conversationId: sessionId }),
        ).toBe(Number(edited))
        await importOperations(claim.batch, archive, claim.save).bot(source, item, false)
        expect((await agentConversations().findOne(filter))?.instructions).toBe(
          scenario === 'instructions' ? 'My revision.' : source.instructions,
        )
        expect(await botPackages().countDocuments({ _id: sessionId })).toBe(1)
      } finally {
        await claim.release()
        await discardBotImport(staged.id, owner)
      }
    },
  )
  test('expiry drops preview contents, and restaging recalls completed work', async () => {
    const bytes = zip()
    const original = await stageBotBundle(owner, bytes, '', true)
    const { id } = original

    expect((await readStagedBotBundle(original)).digest).toBe(original.digest)
    await expect(getBotImport(id, { ...owner, userId: randomUUID() })).rejects.toThrow()
    const claim = await claimBotImport(id, owner)

    await claim.select({ botKeys: ['draft'], chatKeys: [], enableSchedules: false })
    await claim.save({ ...claim.batch.items[0]!, state: 'applied' })
    await claim.release()
    await records().updateOne({ _id: id }, { $set: { expiresAt: new Date(0) } })
    await cleanupExpiredBotImports()
    const receipt = await records().findOne({ _id: id })

    expect(receipt).not.toHaveProperty('manifest')
    expect(receipt).not.toHaveProperty('avatars')
    await expect(getBotImport(id, owner)).rejects.toThrow()
    const again = await stageBotBundle(owner, bytes, '', true)

    expect(again.items[0]?.sessionId).toBe(original.items[0]?.sessionId)
    expect(again.items[0]?.state).toBe('applied')
    expect(again.manifest.bots[0]?.memories).toHaveLength(1)
    const copy = await stageBotBundle(owner, bytes, randomUUID(), true)

    expect(copy.items[0]?.sessionId).not.toBe(original.items[0]?.sessionId)
    await discardBotImport(copy.id, owner)
    await discardBotImport(id, owner)
    expect(await records().findOne({ _id: id })).not.toHaveProperty('manifest')
  })

  test('a real migration preserves private skills, facts, paused routines and edits on retry', async () => {
    const bytes = zipSync({
      'manifest.json': strToU8(
        JSON.stringify({
          format: 'nuphos-bot-bundle',
          version: 1,
          source: { application: 'mexerica-migration', origin: 'grok-bot' },
          bots: [
            {
              key: 'brief',
              name: 'Brief',
              avatar: 'portrait.png',
              instructions: 'Write a summary.',
              memories: ['Prefer short summaries.'],
              skills: [{ key: 'notes', directory: 'notes' }],
              schedules: [
                {
                  key: 'weekday',
                  name: 'Brief',
                  prompt: 'Draft a note',
                  requestedEnabled: false,
                  timeZone: 'UTC',
                  schedule: { kind: 'cron', expression: '0 9 * * 1-5' },
                },
              ],
            },
          ],
        }),
      ),
      'portrait.png': Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aQ1sAAAAASUVORK5CYII=',
        'base64',
      ),
      'notes/SKILL.md': strToU8('---\nname: notes\ndescription: Prepare notes\n---\nBe brief.'),
    })
    const staged = await stageBotBundle(owner, bytes, '', true)
    const claim = await claimBotImport(staged.id, owner)
    const choice = {
      botKeys: ['brief'],
      chatKeys: [],
      enableSchedules: false,
      models: [{ key: 'brief', model: 'model-a' }],
    }
    const item = claim.batch.items[0]!
    const { sessionId } = item
    const facts = () =>
      db()
        .collection('agent_memories')
        .countDocuments({ ownerUserId: owner.userId, restrictedToSessionId: sessionId })

    try {
      await claim.select(choice)
      const operations = importOperations(
        claim.batch,
        await readStagedBotBundle(staged),
        claim.save,
      )

      await applyImportBatch(claim.batch, owner, choice, operations)
      expect(item.state).toBe('applied')
      expect(await facts()).toBe(1)
      expect(await botPackages().findOne({ _id: sessionId })).toMatchObject({
        ownerId: owner.userId,
        packageId: 'migration:brief',
      })
      const bot = await agentConversations().findOne({ sessionId })

      expect(bot).toMatchObject({
        migratedBot: true,
        instructions: 'Write a summary.',
        initialSessionConfig: { model: 'model-a' },
      })
      expect(bot?.madeByOwner).toBeUndefined()
      // Simulate a lost completion receipt after the side effects, then a local edit.
      item.state = 'failed'
      await claim.save(item)
      await checkMigrationModels(claim.batch, choice, async () => {
        throw new Error('A resumed Bot already has its model')
      })
      await agentConversations().updateOne(
        { sessionId },
        { $set: { instructions: 'My revision.', avatar: 'My portrait' } },
      )
      await applyImportBatch(claim.batch, owner, choice, operations)
      expect((await getBotImport(staged.id, owner)).items[0]?.state).toBe('applied')
      expect(await facts()).toBe(1)
      expect(await agentConversations().findOne({ sessionId })).toMatchObject({
        instructions: 'My revision.',
        avatar: 'My portrait',
      })
      const triggers = await agentTriggers().find({ targetSessionId: sessionId }).toArray()

      expect(triggers.map((t) => t.enabled)).toEqual([false])
    } finally {
      await claim.release()
      await discardBotImport(staged.id, owner)
    }
  })

  test('the same receipt can drop an unavailable model before its Bot is created', async () => {
    const staged = await stageBotBundle(owner, zip(), randomUUID(), true)
    const claim = await claimBotImport(staged.id, owner)
    const original = {
      botKeys: ['draft'],
      chatKeys: [],
      enableSchedules: false,
      models: [{ key: 'draft', model: 'old-model' }],
    }
    const fallback = { ...original, models: [] }
    const unavailable = async () => ({ models: [] })

    try {
      await claim.select(original)
      await expect(checkMigrationModels(claim.batch, original, unavailable)).rejects.toThrow(
        'That model can no longer be used here',
      )
      await expect(
        claim.select({ ...original, models: [{ key: 'draft', model: 'not-approved' }] }),
      ).rejects.toThrow('Retry with the original selection')
      await checkMigrationModels(claim.batch, fallback, unavailable)
      await claim.select(fallback)
      const operations = importOperations(
        claim.batch,
        await readStagedBotBundle(staged),
        claim.save,
      )

      await applyImportBatch(claim.batch, owner, fallback, operations)
      const sessionId = staged.items[0]?.sessionId

      expect((await getBotImport(staged.id, owner)).items[0]?.sessionId).toBe(sessionId)
      expect((await getBotImport(staged.id, owner)).items[0]?.state).toBe('applied')
      expect(
        (await agentConversations().findOne({ sessionId }))?.initialSessionConfig?.model,
      ).toBeUndefined()
    } finally {
      await claim.release()
      await discardBotImport(staged.id, owner)
    }
  })

  test('resuming a group preserves edits and does not restore a removed member', async () => {
    const bytes = zipSync({
      'manifest.json': strToU8(
        JSON.stringify({
          format: 'nuphos-bot-bundle',
          version: 1,
          source: { application: 'mexerica-migration', origin: 'grok-bot' },
          bots: [
            { key: 'lead', name: 'Lead' },
            { key: 'writer', name: 'Writer' },
          ],
          chats: [
            {
              key: 'desk',
              name: 'Desk',
              instructions: 'Write notes.',
              members: ['lead', 'writer'],
              lead: 'lead',
            },
          ],
        }),
      ),
    })
    const staged = await stageBotBundle(owner, bytes, '', true)
    const claim = await claimBotImport(staged.id, owner)
    const choice = { botKeys: ['lead', 'writer'], chatKeys: ['desk'], enableSchedules: false }
    const item = claim.batch.items.find(({ kind }) => kind === 'chat')!
    const member = claim.batch.items.find(({ key }) => key === 'writer')!.sessionId
    const filter = { sessionId: item.sessionId, teamId: owner.teamId }

    try {
      await claim.select(choice)
      const operations = importOperations(
        claim.batch,
        await readStagedBotBundle(staged),
        claim.save,
      )

      await applyImportBatch(claim.batch, owner, choice, operations)
      expect(item.state).toBe('applied')
      expect(item.groupReady).toBe(true)
      item.state = 'failed'
      await claim.save(item)
      await agentConversations().updateOne(filter, {
        $set: {
          title: 'My desk',
          instructions: 'My revision.',
          leadAgentSessionId: member,
          agentSessionIds: [member],
        },
      })
      await applyImportBatch(claim.batch, owner, choice, operations)
      expect(
        (await getBotImport(staged.id, owner)).items.find(({ key }) => key === 'desk')?.state,
      ).toBe('applied')
      expect(await agentConversations().findOne(filter)).toMatchObject({
        title: 'My desk',
        instructions: 'My revision.',
        leadAgentSessionId: member,
        agentSessionIds: [member],
      })
      item.state = 'failed'
      await claim.save(item)
      await agentConversations().deleteOne(filter)
      await applyImportBatch(claim.batch, owner, choice, operations)
      expect(await agentConversations().findOne(filter)).toBeNull()
    } finally {
      await claim.release()
      await discardBotImport(staged.id, owner)
    }
  })
})
