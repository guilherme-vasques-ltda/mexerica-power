// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { agentMemories, searchMemoryRecords } from '@/lib/agent/memory-native/store'
import { getMemoryProvider } from '@/lib/agent/memory-slots'
import { closeDb, connectDb, db } from '@/lib/db'
import { teams, users } from '@/lib/identity/shared'
import { settings, updatePreferences } from '@/mexerica/memory-control/settings'
import { preparePreviewTurn, persistPreviewTurnContext } from '@/routes/agent/chat-preview-prepare'
import { agentRuns, createAgentRun } from '@/routes/agent/run-registry'

import { NOTES_RUN } from '../personal-areas-tools/run-notes'
import { PEOPLE_RUN } from '../personal-areas-tools/run-people'
import { services } from '../personal-areas-tools/run-shared'

import { captureOwnerTurn } from '@/lib/agent/memory-slots/controls'
import { AUTO_TAG } from './capture-guard'

import type { PreviewChatTurnArgs } from '@/routes/agent/chat-preview-run'

const user = new ObjectId()
const other = new ObjectId()
const team = new ObjectId()
const secondTeam = new ObjectId()
const userId = user.toHexString()
const teamId = team.toHexString()
const owner = { userId, teamId }
const sessionId = crypto.randomUUID()
const messageId = crypto.randomUUID()

const now = new Date()
const turnKey = crypto.randomUUID()
const source = { ...owner, sessionId, messageId, turnKey }
const areaOwner = { ...owner, server: config.auth.publicBaseUrl }
const saved = () => agentMemories().find({ teamId }).toArray()
const enable = () => updatePreferences(owner, { revision: 0, captureEnabled: true })

async function send(text: string) {
  await agentMessages().updateOne(
    { sessionId, messageId },
    { $set: { parts: [{ type: 'text', text }] } },
  )

  return captureOwnerTurn(source)
}
const oldNotes = { ...config.mexericaPersonalNotes }
const oldPeople = { ...config.mexericaPersonalPeople }
const oldSecret = config.auth.jwtSecret

describe.skipIf(!process.env.TEST_MONGODB_URI)(
  'Opt-in capture in the active signed-in turn',
  () => {
    beforeAll(async () => {
      if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/i.test(config.mongoDb))
        throw new Error('Use an isolated Mongo test database')
      await connectDb()
      await getMemoryProvider('native')!.setup()
      for (const _id of [user, other]) {
        const id = _id.toHexString()

        await users().insertOne({
          _id,
          name: id,
          username: id,
          email: `${id}@example.invalid`,
          language: 'en',
          avatarURL: '',
          createdAt: now,
          updatedAt: now,
        })
      }
      for (const _id of [team, secondTeam])
        await teams().insertOne({
          _id,
          name: 'Test',
          avatarUrl: '',
          ownerID: user,
          contactEmails: [],
          createdAt: now,
          updatedAt: now,
          members: [user, other].map((userId) => ({
            userId,
            role: 'ADMINISTRATOR',
            joinedAt: now,
          })),
        })
      Object.assign(config.mexericaPersonalNotes, { enabled: true, pilot: new Set() })
      Object.assign(config.mexericaPersonalPeople, { enabled: true, pilot: new Set() })
      Object.assign(config.auth, { jwtSecret: crypto.randomUUID() })
    })

    async function clear() {
      await agentMemories().deleteMany({ teamId })
      await agentMessages().deleteMany({ sessionId })
      await agentConversations().deleteMany({ sessionId })
      await settings().deleteMany(owner)
      for (const name of [
        'mexerica_personal_notes_v1',
        'mexerica_personal_people_v1',
        'mexerica_alone_actions',
      ])
        await db()
          .collection(name)
          .deleteMany({ teamId: { $in: [team, teamId] } })
      await db().collection('mexerica_memory_writes').deleteMany({ teamId })
      await teams().updateOne({ _id: team }, { $unset: { memoryOff: '' } })
    }

    beforeEach(async () => {
      await clear()
      await agentConversations().insertOne({
        ...owner,
        sessionId,
        title: 'App task',
        firstMessage: 'A Marina',
        messageCount: 1,
        createdAt: now,
        lastActiveAt: now,
        metadata: { source: 'app' },
        generalAccess: 'none',
      })
      const text = 'Prefiro respostas curtas.'
      const run = createAgentRun(userId, sessionId, crypto.randomUUID())

      const args = {
        run,
        ...owner,
        sessionId,
        actorUserId: userId,
        origin: 'user',
        humanTurn: true,
        signedIn: true,
        messages: [{ id: messageId, role: 'user', parts: [{ type: 'text', text }] }],
        firstMessage: text,
        locale: 'pt-BR',
        endpoint: { url: 'wss://runtime.invalid/acp', authKey: 'test', provider: 'claude-code' },
      } as unknown as PreviewChatTurnArgs

      await persistPreviewTurnContext(args, turnKey, crypto.randomUUID())
      await agentMessages().insertOne({
        userId,
        sessionId,
        messageId,
        index: 0,
        role: 'user',
        parts: [{ type: 'text', text: 'Prefiro respostas curtas.' }],
        metadata: {
          version: 1,
          sender: { type: 'user', id: userId, displayName: 'Owner' },
          source: 'nuphos',
          sentAt: now.toISOString(),
        },
        createdAt: now,
        updatedAt: now,
      })
    })

    afterAll(async () => {
      Object.assign(config.mexericaPersonalNotes, oldNotes)
      Object.assign(config.mexericaPersonalPeople, oldPeople)
      Object.assign(config.auth, { jwtSecret: oldSecret })
      await clear()
      await teams().deleteMany({ _id: { $in: [team, secondTeam] } })
      await users().deleteMany({ _id: { $in: [user, other] } })
      await closeDb()
    })

    test('regular turn preparation captures an opted-in statement before the first reply', async () => {
      await enable()
      const text = 'Prefiro respostas curtas.'
      const run = createAgentRun(userId, sessionId, crypto.randomUUID())

      const args = {
        run,
        ...owner,
        sessionId,
        actorUserId: userId,
        origin: 'user',
        humanTurn: true,
        signedIn: true,
        messages: [{ id: messageId, role: 'user', parts: [{ type: 'text', text }] }],
        firstMessage: text,
        locale: 'pt-BR',
        endpoint: { url: 'wss://runtime.invalid/acp', authKey: 'test', provider: 'claude-code' },
      } as unknown as PreviewChatTurnArgs

      agentRuns.set(run.key, run)
      try {
        const prepared = await preparePreviewTurn(args, turnKey)

        expect((await saved())[0]?.text).toBe(text)
        await prepared.clearActiveTurn()
      } finally {
        agentRuns.delete(run.key)
        run.releaseOwnership()
      }
    })

    test('default off, replay, pause and private ownership', async () => {
      await captureOwnerTurn(source)
      expect(await saved()).toHaveLength(0)
      await enable()
      await captureOwnerTurn({ ...source, turnKey: 'wrong' })
      await captureOwnerTurn({ ...source, userId: other.toHexString() })
      expect(await saved()).toHaveLength(0)
      await captureOwnerTurn(source)
      await captureOwnerTurn(source)
      expect(await saved()).toHaveLength(1)
      expect(
        await searchMemoryRecords(userId, teamId, 'respostas curtas', 8, { sessionId }),
      ).toHaveLength(1)
      expect(
        await searchMemoryRecords(other.toHexString(), teamId, 'respostas curtas', 8, {
          sessionId,
        }),
      ).toHaveLength(0)
      expect((await saved())[0]).toMatchObject({
        scope: 'personal',
        ownerUserId: userId,
        conversationId: sessionId,
        source: 'auto_ingest',
        categories: [AUTO_TAG, 'Mexerica'],
      })
      await expect(send('Prefiro respostas detalhadas.')).rejects.toThrow('Capture unavailable')
      expect(await saved()).toHaveLength(1)
      await updatePreferences(owner, { revision: 1, paused: true })
      await send('Prefiro respostas detalhadas')
      expect(await saved()).toHaveLength(1)
    })

    test('private note and append-only history with undo and provenance', async () => {
      await enable()
      await send('Decidimos usar Figma para o design.')
      await send('Decidimos usar Figma para o design.')
      const from = { sessionId, autosave: true }

      await NOTES_RUN.personal_note_create(
        areaOwner,
        { title: 'Design', body: 'Decidimos usar Figma para o design.' },
        services(),
        from,
      )
      const notes = await services().notes.list(areaOwner)

      expect(notes).toHaveLength(1)
      expect(notes[0]?.category).toBe(AUTO_TAG)
      await send('Ana Lima (ana@example.org) aprova os contratos.')
      await send('Ana Lima (ana@example.org) prefere e-mail.')
      await send('Ana Lima (outra@example.org) prefere telefone.')
      const { people } = await services().people.snapshot(areaOwner)

      expect(people).toHaveLength(1)
      await PEOPLE_RUN.personal_person_update(
        areaOwner,
        { id: people[0]!.id, addNote: 'prefere e-mail.' },
        services(),
        from,
      )
      expect((await services().people.snapshot(areaOwner)).people[0]?.log).toHaveLength(2)
      expect(people[0]?.log).toHaveLength(2)
      expect(people[0]?.log?.[1]).toMatchObject({
        sessionId,
        text: expect.stringContaining('Mexerica'),
      })
      expect(
        await db()
          .collection('mexerica_alone_actions')
          .countDocuments({ ...owner, state: 'done' }),
      ).toBe(3)
      expect(await saved()).toHaveLength(0)
    })

    test('manual note with matching body remains single; a hidden area does not save', async () => {
      await enable()
      const text = 'Decidimos usar Figma para o design.'
      const store = services()
      const op = String(Date.now()) + '-' + crypto.randomUUID()

      await store.notes.apply(areaOwner, {
        kind: 'note.create',
        id: crypto.randomUUID(),
        opId: op,
        fields: { title: 'Design', body: text, category: '' },
      })
      await send(text)
      expect(await store.notes.list(areaOwner)).toHaveLength(1)
      Object.assign(config.mexericaPersonalPeople, { enabled: false })
      try {
        await send('Ana Lima (ana@example.org) prefere e-mail.')
        expect((await store.people.snapshot(areaOwner)).people).toHaveLength(0)
      } finally {
        Object.assign(config.mexericaPersonalPeople, { enabled: true })
      }
    })

    test('the live signed owner DM restricts recall to the one named Bot', async () => {
      await enable()
      const direct = crypto.randomUUID()
      const run = createAgentRun(userId, sessionId, 'live', undefined, { channelIds: [direct] })
      const text = 'Prefiro respostas curtas.'
      const row = await agentConversations().findOne({ sessionId })
      const post = await agentMessages().findOne({ messageId })

      if (!row || !post) throw new Error('Missing source')
      const { _id: _bot, claudeCodePreviewContext: _context, ...base } = row

      await agentConversations().insertOne({
        ...base,
        sessionId: direct,
        kind: 'channel',
        agentSessionIds: [sessionId],
      })
      await agentConversations().updateOne(
        { sessionId },
        { $set: { avatar: 'test', title: 'Lima' } },
      )
      await agentMessages().updateOne({ messageId }, { $set: { sessionId: direct } })
      const metadata = {
        version: 1,
        sender: { type: 'system', id: 'channel:' + direct, displayName: 'Chat' },
        source: 'agent.resource',
        sentAt: now.toISOString(),
        channelPost: { id: messageId, sender: post.metadata?.sender, text, more: 0 },
      }

      await persistPreviewTurnContext(
        {
          run,
          ...owner,
          sessionId,
          actorUserId: userId,
          origin: 'trigger',
          humanTurn: false,
          messages: [{ id: messageId, role: 'user', parts: [{ type: 'text', text }], metadata }],
        } as unknown as PreviewChatTurnArgs,
        turnKey,
      )
      const dm = { ...source, bot: true }

      agentRuns.set(run.key, run)
      try {
        await captureOwnerTurn(dm)
        expect(await saved()).toHaveLength(0)
        await agentMessages().updateOne({ messageId }, { $set: { signedInPostId: messageId } })
        await agentConversations().updateOne(
          { sessionId },
          { $set: { reservedMemberId: 'someone' } },
        )
        await captureOwnerTurn(dm)
        expect(await saved()).toHaveLength(0)
        await agentConversations().updateOne({ sessionId }, { $unset: { reservedMemberId: '' } })
        await captureOwnerTurn(dm)
        expect((await saved())[0]).toMatchObject({
          restrictedToSessionId: sessionId,
          categories: [AUTO_TAG, 'Lima'],
        })
        expect(
          await searchMemoryRecords(userId, teamId, 'respostas curtas', 8, { sessionId: direct }),
        ).toHaveLength(0)
        run.done = true
        await agentMessages().updateOne(
          { messageId },
          { $set: { parts: [{ type: 'text', text: 'Prefiro modo escuro.' }] } },
        )
        await captureOwnerTurn(dm)
        expect(await saved()).toHaveLength(1)
      } finally {
        agentRuns.delete(run.key)
        run.releaseOwnership()
        await agentConversations().deleteMany({ sessionId: direct })
        await agentMessages().deleteMany({ sessionId: direct })
      }
    })

    test('shared, unsigned or stale messages have no authority', async () => {
      await enable()
      await agentConversations().updateOne(
        { sessionId },
        { $set: { participantIds: [other.toHexString()] } },
      )
      await captureOwnerTurn(source)
      await agentConversations().updateOne({ sessionId }, { $set: { participantIds: [] } })
      await agentMessages().updateOne({ sessionId }, { $set: { 'metadata.unattested': true } })
      await captureOwnerTurn(source)
      expect(await saved()).toHaveLength(0)
    })
  },
)
