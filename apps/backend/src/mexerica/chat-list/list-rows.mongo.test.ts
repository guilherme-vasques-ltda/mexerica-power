// A polled list reads less than a chat opened alone and must show the same, against a real MongoDB.
// Runs when TEST_MONGODB_URI is set, with MONGODB_URI pointing at the same server.
import { afterAll, beforeAll, describe, expect, spyOn, test } from 'bun:test'
import { Collection, ObjectId } from 'mongodb'

import { channelFacesField, channelFacesFields } from '@/lib/agent/channel-faces'
import { agentConversations, agentMessages } from '@/lib/agent/db'
import { getConversations } from '@/lib/agent/db/conversations-list'
import { liveAttachment } from '@/lib/agent/db/shared'
import { lastMessagesOf } from '@/lib/agent/last-message'
import { storedPick } from '@/lib/claude-code-preview/session-config-options'
import { closeDb, connectDb } from '@/lib/db'
import { serializeConversationList } from '@/routes/agent/conversations-list-view'

import { NOT_IN_A_ROW } from './row-fields'

import type { AgentConversation } from '@/lib/agent/db'

const TEAM = new ObjectId().toHexString()
const ME = new ObjectId().toHexString()
const ANN = new ObjectId().toHexString()
const GONE = new ObjectId().toHexString()
const at = new Date()
const id = (name: string) => `${TEAM}-${name}`

const row = (name: string, fields: object = {}) => ({
  sessionId: id(name),
  userId: ME,
  teamId: TEAM,
  title: name,
  firstMessage: name,
  messageCount: 2,
  createdAt: at,
  lastActiveAt: at,
  ...fields,
})

/** What a stored chat can hold that no row shows, and beside it what a row is made of. */
const FULL = {
  participantIds: [ANN],
  activitySeq: 3,
  readSeq: 1,
  watcherIds: [ME],
  runtimeLabel: 'Claude Code in Mac',
  memberSettledAt: { [ME]: at },
  tokenUsage: { recordCount: 1, costUsd: 0.4, providers: [] },
  timelineEvents: [{ kind: 'participant_invited', at, actorId: ME, targetId: ANN }],
  compactionSummary: 'Earlier turns',
  claudeCodePreviewContext: { activeTurnKey: 'turn', runStopPoints: ['private'] },
  composerCardReceipts: [{ done: true, acceptedAt: at }],
  initialSessionConfig: { model: 'opus' },
  modelFallback: { active: true, fromModelId: 'a', toModelId: 'b' },
  runtimeMigration: { toRuntimeId: 'managed', movedAt: at, movedBy: ME },
  archiveLog: [{ at, archived: true }],
  claudeCodePreview: {
    openabSessionId: 'openab',
    runtimeUrl: 'ws://runtime',
    sessionConfig: [
      { id: 'model', kind: 'model', currentValue: 'opus', options: [{ value: 'opus' }] },
    ],
  },
  inputRequests: [{ id: 'open', question: 'Ship it?', status: 'open', askedAt: at }],
  closedInputRequests: [
    {
      id: 'closed',
      question: 'Which one?',
      outcome: 'answered_in_chat',
      messageId: 'm1',
      resolution: { source: 'mexerica', kind: 'answered' },
      stated: { text: 'This one' },
      slackMessages: [{ workspaceId: 'w', channel: 'c', ts: '1' }],
    },
  ],
}

const CHANNELS = [
  row('two bots', {
    kind: 'channel',
    group: true,
    title: '',
    agentSessionIds: [id('bot'), id('b2')],
  }),
  row('one bot', { kind: 'channel', agentSessionIds: [id('bot')], participantIds: [ANN] }),
  row('left', { kind: 'channel', group: true, title: '', participantIds: [ANN, GONE] }),
  row('gone bots', {
    kind: 'channel',
    title: '',
    agentSessionIds: [id('deleted'), id('foreign'), id('b2')],
  }),
  row('no posts', { kind: 'channel', title: '', agentSessionIds: [id('b2'), id('bot')] }),
  row('alone', { kind: 'channel', title: '', groupPhoto: 'https://a/p.png' }),
]

/** Whether a document has something at a path, which goes through arrays as in Mongo. */
const has = (value: unknown, path: string[]): boolean => {
  const [head, ...rest] = path

  if (head === undefined) return true
  if (Array.isArray(value)) return value.some((entry) => has(entry, path))

  return (
    value instanceof Object && head in value && has((value as Record<string, unknown>)[head], rest)
  )
}

const listing = { teamId: TEAM, limit: 100, withParents: true, rowsOnly: true } as const

describe.skipIf(!process.env.TEST_MONGODB_URI)('a polled chat list', () => {
  beforeAll(async () => {
    await connectDb()
    await agentConversations().insertMany([
      row('bot', { ...FULL, avatar: '07-ada', title: 'Writer' }),
      row('b2', { avatar: '05-rembrandt', title: 'Reviewer' }),
      row('foreign', { teamId: new ObjectId().toHexString(), title: 'Another team' }),
      row('full', { ...FULL, parentSessionId: id('bot') }),
      ...CHANNELS,
    ] as never)
    // Who spoke, oldest first; the last post is stored under another user and is no one's here.
    const posts: Record<string, string[]> = {
      'two bots': [ANN, id('bot'), id('b2'), ANN],
      'one bot': [id('bot'), ANN],
      // Ann spoke before the newest twenty, so she counts by when she joined.
      left: [ANN, ...Array.from({ length: 20 }, () => GONE)],
      'gone bots': [id('b2'), id('foreign')],
    }

    await agentMessages().insertMany(
      Object.entries(posts).flatMap(([name, senders]) =>
        [...senders, id('b2')].map((sender, index, all) => ({
          sessionId: id(name),
          userId: index === all.length - 1 ? 'another-user' : ME,
          messageId: `${id(name)}-${index}`,
          index,
          role: 'user',
          parts: [{ type: 'text', text: 'hi' }],
          metadata: {
            version: 1,
            sender: {
              type: sender.startsWith(TEAM) ? 'agent' : 'user',
              id: sender,
              displayName: 'Old',
            },
            source: sender.startsWith(TEAM) ? 'agent.thread' : 'nuphos',
            sentAt: at.toISOString(),
          },
          createdAt: at,
          updatedAt: at,
        })),
      ) as never,
    )
  })

  afterAll(async () => {
    await agentMessages().deleteMany({ sessionId: { $regex: `^${TEAM}-` } })
    await agentConversations().deleteMany({ sessionId: { $regex: `^${TEAM}-` } })
    await closeDb()
  })

  test('shows of each chat what its whole document would', async () => {
    const { conversations } = await getConversations(ME, listing)
    const whole = await agentConversations()
      .find({ sessionId: { $in: conversations.map(({ sessionId }) => sessionId) } })
      .toArray()
    const stored = conversations.map(({ sessionId }) =>
      whole.find((doc) => doc.sessionId === sessionId)!,
    )
    const shown = (rows: AgentConversation[]) =>
      serializeConversationList(rows as never, { id: ME } as never, TEAM, false, true)

    // A field left out must be in the document compared, or this test says nothing about it.
    const full = stored.find(({ sessionId }) => sessionId === id('full'))
    const listed = conversations.find(({ sessionId }) => sessionId === id('full'))

    for (const path of Object.keys(NOT_IN_A_ROW)) {
      expect([path, has(full, path.split('.'))]).toEqual([path, true])
      expect([path, has(listed, path.split('.'))]).toEqual([path, false])
    }
    expect(JSON.stringify(await shown(conversations))).toBe(JSON.stringify(await shown(stored)))
    // Read on the way to a Bot's presence, not shown in the row itself.
    expect(storedPick(liveAttachment(listed) ?? undefined)).toEqual({ model: 'opus' })
  })

  test('gives each group the faces it has alone, in as many reads for ten as for one', async () => {
    const people = new Map([
      [ME, { id: ME, name: 'Me' }],
      [ANN, { id: ANN, name: 'Ann' }],
      [GONE, { id: GONE, name: 'Gone' }],
    ])
    const rows = [row('task'), ...CHANNELS] as unknown as AgentConversation[]

    for (const viewer of [ME, ANN]) {
      const alone = await Promise.all(rows.map((chat) => channelFacesField(chat, viewer, people)))
      const finds = spyOn(Collection.prototype, 'find')
      const aggregates = spyOn(Collection.prototype, 'aggregate')
      const together = await channelFacesFields(rows, viewer, people)
      const reads = finds.mock.calls.length + aggregates.mock.calls.length

      finds.mockRestore()
      aggregates.mockRestore()
      expect(together).toEqual(alone)
      expect(reads).toBe(2)
    }

    const [, , , left, gone] = await channelFacesFields(rows, ME, people)

    expect(left?.faces?.map(({ name }) => name)).toEqual(['Gone', 'Ann'])
    expect(gone?.title).toBe('Reviewer')
  })

  test('unchanged transcripts skip both lookups and keep viewer-specific faces and previews', async () => {
    const people = new Map([
      [ME, { id: ME, name: 'Me' }],
      [ANN, { id: ANN, name: 'Ann' }],
    ])
    const rows = CHANNELS.map((chat) => ({
      ...chat,
      transcriptUpdatedAt: at,
    })) as AgentConversation[]
    const poll = async (viewer: string) => {
      const spy = spyOn(Collection.prototype, 'aggregate')

      try {
        const [faces, previews] = await Promise.all([
          channelFacesFields(rows, viewer, people),
          lastMessagesOf(rows, viewer),
        ])

        return { faces, previews, reads: spy.mock.calls.length }
      } finally {
        spy.mockRestore()
      }
    }
    const cold = await poll(ME)
    const warm = await poll(ANN)

    expect(cold.reads).toBe(2)
    expect(cold.previews[0]).toEqual({ text: 'hi', from: 'Old' })
    expect(warm.previews[0]).toEqual({ text: 'hi', mine: true })
    expect(warm.faces[0]?.faces).not.toEqual(cold.faces[0]?.faces)
    expect(warm.reads).toBe(0)

    await agentMessages().updateOne(
      { sessionId: rows[0]!.sessionId, userId: ME, index: 3 },
      { $set: { parts: [{ type: 'text', text: 'changed' }] } },
    )
    rows[0]!.transcriptUpdatedAt = new Date(at.getTime() + 1)
    const updated = await poll(ME)

    expect(updated.reads).toBe(2)
    expect(updated.previews[0]?.text).toBe('changed')
    expect((await poll(ME)).reads).toBe(0)
  })
})
