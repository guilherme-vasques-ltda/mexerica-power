// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { beforeEach, expect, test } from 'bun:test'

import { usePushNotify } from '@/lib/test/doubles/push-notify'
import { useDb } from '@/lib/test/doubles/db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { portabilityDb } from '@/lib/test/runtime-portability-db'

import { agentConversations, agentMessages } from './db'
import { listChannelMentions } from './db/channels'
import { localRuntimeId } from './devices/local-runtime/address'
import { attributeAppMessages } from './message-attribution'
import { resolveMentions, noteMentions, notePost } from './mentions'

import type * as dbActual from '@/lib/db'
import type { UIMessage } from 'ai'

const TEAM = 'team'
let memory = portabilityDb()

useDb({ db: (() => memory) as unknown as typeof dbActual.db })
const notices: { users: string[]; kind: string }[] = []

usePushNotify({
  notifyNudge: (users, { kind }) => {
    notices.push({ users, kind })
  },
})
useIdentity({
  getTeamMembership: async (id) => (id === 'outsider' ? null : ({ role: 'MEMBER' } as never)),
  getTeamMembers: async () =>
    [
      { id: 'owner', name: 'Owner' },
      { id: 'daniel', name: '', email: 'daniel@example.com' },
      { id: 'outsider', name: 'Outsider' },
      { id: 'a', name: 'Ana' },
      { id: 'b', name: 'Ana Maria' },
      { id: 'c', name: 'João' },
      { id: 'd', name: 'João' },
    ] as never,
})

beforeEach(async () => {
  memory = portabilityDb()
  await agentConversations().insertOne({
    sessionId: 'session',
    userId: 'owner',
    teamId: TEAM,
    title: 'Plan',
    firstMessage: '',
    participantIds: ['daniel'],
  } as never)
})

function said(text: string, mentions?: unknown): UIMessage[] {
  return [
    {
      id: 'm1',
      role: 'user',
      parts: [{ type: 'text', text }],
      ...(mentions ? { metadata: { mentions } } : {}),
    },
  ] as UIMessage[]
}

/** The Inbox entry is written after the send returns, so wait for it. */
async function inboxOf(userId: string) {
  for (let attempt = 0; attempt < 50; attempt++) {
    const found = await listChannelMentions(TEAM, userId)

    if (found.length > 0) return found
    await new Promise((resolve) => setTimeout(resolve, 10))
  }

  return []
}

test('a mention chip in an agent conversation becomes trusted metadata and an Inbox entry', async () => {
  const messages = said('@daniel@example.com have you seen this?', [
    { id: 'daniel', displayName: 'Daniel (spoofed)' },
    'nobody',
  ])

  await attributeAppMessages(
    messages,
    'session',
    'owner',
    'owner',
    false,
    undefined,
    undefined,
    TEAM,
  )

  expect(messages[0]?.metadata).toMatchObject({
    sender: { id: 'owner' },
    mentions: [{ id: 'daniel', displayName: 'daniel@example.com' }],
  })
  // The client's claim never survives as is: not its names, not ids outside the team.
  expect(JSON.stringify(messages[0]?.metadata)).not.toMatch(/nobody|spoofed/)
  await agentMessages().insertOne({
    sessionId: 'session',
    userId: 'owner',
    index: 0,
    messageId: 'm1',
    role: 'user',
    parts: messages[0]?.parts,
    metadata: messages[0]?.metadata,
  } as never)
  expect(await inboxOf('daniel')).toMatchObject([
    { channelId: 'session', kind: 'agent', messageId: 'm1', sender: { id: 'owner' } },
  ])
})

test('someone outside the conversation gets the chip but no Inbox entry', async () => {
  const messages = said('@Outsider look', ['outsider'])

  await attributeAppMessages(
    messages,
    'session',
    'owner',
    'owner',
    false,
    undefined,
    undefined,
    TEAM,
  )

  expect(messages[0]?.metadata).toMatchObject({
    mentions: [{ id: 'outsider', displayName: 'Outsider' }],
  })
  await new Promise((resolve) => setTimeout(resolve, 50))
  expect((await agentConversations().findOne({ sessionId: 'session' }))?.mentions).toBeUndefined()
})

test('someone who cannot use the computer it runs on gets no Inbox entry', async () => {
  // The owner's own computer, which the mentioned teammate has no use of.
  await agentConversations().updateOne(
    { sessionId: 'session' },
    {
      $set: { runtimeId: localRuntimeId({ userId: 'owner', deviceId: 'mac', provider: 'codex' }) },
    },
  )
  const messages = said('@daniel@example.com fyi', ['daniel'])

  await attributeAppMessages(
    messages,
    'session',
    'owner',
    'owner',
    false,
    undefined,
    undefined,
    TEAM,
  )
  await new Promise((resolve) => setTimeout(resolve, 50))

  expect(messages[0]?.metadata).toMatchObject({ mentions: [{ id: 'daniel' }] })
  expect((await agentConversations().findOne({ sessionId: 'session' }))?.mentions).toBeUndefined()
  // Nor does an entry recorded before they lost it list.
  await agentConversations().updateOne(
    { sessionId: 'session' },
    { $set: { mentions: { daniel: { messageId: 'm1', at: new Date() } } } },
  )
  await agentMessages().insertOne({
    sessionId: 'session',
    userId: 'owner',
    index: 0,
    messageId: 'm1',
    role: 'user',
    parts: [{ type: 'text', text: 'hi' }],
  } as never)
  expect(await listChannelMentions(TEAM, 'daniel')).toEqual([])
})

/** A Task the owner shares with Daniel and Amy, archived by Daniel and Amy for themselves. */
async function archivedByMembers() {
  await agentConversations().updateOne(
    { sessionId: 'session' },
    {
      $set: {
        participantIds: ['daniel', 'amy'],
        memberArchivedAt: { daniel: new Date(), amy: new Date() },
      },
    },
  )
}

/** The members it is archived for, once the send's bookkeeping has landed. */
async function archivedFor() {
  await new Promise((resolve) => setTimeout(resolve, 50))
  const task = await agentConversations().findOne({ sessionId: 'session' })

  return Object.keys((task as { memberArchivedAt?: object } | null)?.memberArchivedAt ?? {}).sort(
    (a, b) => a.localeCompare(b),
  )
}

const send = (messages: UIMessage[], actorId: string) =>
  attributeAppMessages(messages, 'session', 'owner', actorId, false, undefined, undefined, TEAM)

test("the owner's message leaves a Task archived for those who archived it", async () => {
  await archivedByMembers()
  await send(said('Status update'), 'owner')

  expect(await archivedFor()).toEqual(['amy', 'daniel'])
})

test('a member who posts, or is mentioned, has the Task back; the others keep it archived', async () => {
  await archivedByMembers()
  await send(said('@daniel@example.com take a look', ['daniel']), 'owner')

  expect(await archivedFor()).toEqual(['amy'])
  await send(said('I am back'), 'amy')

  expect(await archivedFor()).toEqual([])
})

test('resolveMentions preserves occurrence order, duplicates, and valid offsets with canonical names', async () => {
  const ordered = await resolveMentions(
    TEAM,
    [
      { id: 'outsider', displayName: 'Fake', offset: 6 },
      { id: 'daniel', displayName: 'Other', offset: 17 },
      { id: 'outsider', displayName: 'Fake', offset: 37 },
      'unknown',
      'owner',
    ],
    'owner',
  )

  expect(ordered).toEqual([
    { id: 'outsider', displayName: 'Outsider', offset: 6 },
    { id: 'daniel', displayName: 'daniel@example.com', offset: 17 },
    { id: 'outsider', displayName: 'Outsider', offset: 37 },
  ])
})

test('a valid model hint reaches trusted metadata and an invalid one is dropped', async () => {
  const valid = [
    {
      id: 'm-hint',
      role: 'user',
      parts: [{ type: 'text', text: 'Use @Claude Sonnet 5' }],
      metadata: { modelHint: { model: 'anthropic/claude-sonnet-5', label: 'Claude Sonnet 5' } },
    },
  ] as unknown as UIMessage[]
  const invalid = [
    {
      id: 'm-bad-hint',
      role: 'user',
      parts: [{ type: 'text', text: 'Use @Other' }],
      metadata: { modelHint: { model: '' } },
    },
  ] as unknown as UIMessage[]

  await send(valid, 'owner')
  await send(invalid, 'owner')

  expect(valid[0]?.metadata).toMatchObject({
    modelHint: { model: 'anthropic/claude-sonnet-5', label: 'Claude Sonnet 5' },
  })
  expect(invalid[0]?.metadata).not.toHaveProperty('modelHint')
})

test('text-only mentions prefer full names and unambiguous words; explicit ids resolve namesakes', async () => {
  const members = ['a', 'b', 'c', 'd']
  const channel = {
    ...(await agentConversations().findOne({ sessionId: 'session' }))!,
    teamId: TEAM,
    participantIds: members,
  }

  async function mentioned(text: string, id?: string) {
    await agentConversations().updateOne({ sessionId: 'session' }, { $unset: { mentions: '' } })
    await noteMentions(channel, {
      id: 'm1',
      text,
      metadata: {
        version: 1,
        source: 'agent.thread',
        sender: { type: 'agent', id: 'bot', displayName: 'Bot' },
        sentAt: new Date().toISOString(),
        ...(id ? { mentions: [{ id, displayName: 'João' }] } : {}),
      },
    })
    const result = await agentConversations().findOne({ sessionId: 'session' })

    return Object.keys(result?.mentions ?? {}).sort((a, b) => a.localeCompare(b))
  }
  expect(await mentioned('@Ana Maria, olá')).toEqual(['b'])
  expect(await mentioned('@Ana e @Ana Maria')).toEqual(['a', 'b'])
  expect(await mentioned('@Ana!')).toEqual(['a'])
  expect(await mentioned('@Anabel pessoa@Ana')).toEqual([])
  expect(await mentioned('@João')).toEqual([])
  expect(await mentioned('@João', 'd')).toEqual(['d'])
})

test('an Agent mentioning a watcher sends one mention and a regular alert to the other reader', async () => {
  notices.length = 0
  const channel = await agentConversations().findOne({ sessionId: 'session' })

  await notePost(
    { ...channel!, teamId: TEAM, kind: 'channel', watcherIds: ['owner', 'daniel', 'outsider'] },
    {
      id: 'm2',
      text: '@Owner',
      metadata: {
        version: 1,
        source: 'agent.thread',
        sender: { type: 'agent', id: 'bot', displayName: 'Bot' },
        sentAt: new Date().toISOString(),
        mentions: [{ id: 'owner', displayName: 'Owner' }],
      },
    },
    true,
  )
  expect(notices).toEqual([
    { users: ['owner'], kind: 'mention' },
    { users: ['daniel'], kind: 'other' },
  ])
})
