import { beforeEach, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useIdentity } from '@/lib/test/doubles/identity'

import { claimPrWatch, setPrWatchEnabled } from './store'

import type { PrWatch } from './policy'
import type { AgentConversation } from '@/lib/agent/db'
import type { SessionResource } from '@/lib/agent/session-resources'

const teamId = new ObjectId().toHexString()
const conversationId = new ObjectId()
let conversation: AgentConversation
let membership = true
let arrayUpdates: unknown[] = []
let rowUpdates: unknown[] = []
let arrayModified = 1
let rowModified = 0

const resource = (overrides: Partial<SessionResource> = {}): SessionResource => ({
  id: 'binding-id',
  key: 'github/12/34/56',
  provider: 'github',
  integrationId: '12',
  resourceId: '34/56',
  title: 'PR',
  state: 'open',
  url: 'https://github.com/org/repo/pull/56',
  linkedAt: new Date().toISOString(),
  ...overrides,
})

useIdentity({ getTeamMembership: async () => (membership ? { role: 'MEMBER' } : null) })
useAgentDb({
  getConversationBySessionId: async () => conversation,
  agentConversations: () => ({
    updateOne: async (filter: unknown, update: unknown) => {
      arrayUpdates.push([filter, update])

      return { matchedCount: arrayModified ? 1 : 0, modifiedCount: arrayModified }
    },
  }),
  resourceLinks: () => ({
    updateOne: async (filter: unknown, update: unknown) => {
      rowUpdates.push([filter, update])

      return { matchedCount: rowModified ? 1 : 0, modifiedCount: rowModified }
    },
  }),
})

beforeEach(() => {
  membership = true
  arrayUpdates = []
  rowUpdates = []
  arrayModified = 1
  rowModified = 0
  conversation = {
    _id: conversationId,
    sessionId: 'session',
    userId: 'owner',
    teamId,
    generalAccess: 'none',
    linkedResources: [resource()],
    credentialAccess: { githubInstallationIds: ['12'] },
  } as AgentConversation
})
const actor = { userId: 'owner', teamId, sessionId: 'session' }
const next: PrWatch = {
  enabled: true,
  status: 'fixing',
  attempts: 1,
  lastCiId: 'ci-1',
  updatedAt: new Date().toISOString(),
}

test('claim updates the legacy array only when the CI id is new', async () => {
  expect(await claimPrWatch(conversation, resource(), 'ci-1', next)).toBe(true)
  expect(arrayUpdates).toEqual([
    [
      {
        _id: conversationId,
        linkedResources: {
          $elemMatch: {
            id: 'binding-id',
            state: 'open',
            'pullReview.ciId': 'ci-1',
            'watch.lastCiId': { $ne: 'ci-1' },
            'watch.enabled': { $ne: false },
          },
        },
      },
      { $set: { 'linkedResources.$.watch': next } },
    ],
  ])
  expect(rowUpdates).toEqual([])
})

test('claim falls back to the separated links table only after migration', async () => {
  arrayModified = 0
  rowModified = 1
  expect(await claimPrWatch(conversation, resource(), 'ci-1', next)).toBe(false)

  conversation.resourceLinkRevision = 2
  expect(await claimPrWatch(conversation, resource(), 'ci-1', next)).toBe(true)
  expect(rowUpdates).toEqual([
    [
      {
        conversationId,
        'resource.id': 'binding-id',
        'resource.state': 'open',
        'resource.pullReview.ciId': 'ci-1',
        'resource.watch.lastCiId': { $ne: 'ci-1' },
        'resource.watch.enabled': { $ne: false },
      },
      { $set: { 'resource.watch': next } },
    ],
  ])
})

test('claim loses when another replica already wrote the same CI id', async () => {
  arrayModified = 0
  rowModified = 0
  conversation.resourceLinkRevision = 1

  expect(await claimPrWatch(conversation, resource(), 'ci-1', next)).toBe(false)
})

test('the owner turns the watch off and on for a linked GitHub pull request', async () => {
  const current = resource({
    watch: {
      enabled: true,
      status: 'fixing',
      attempts: 2,
      lastCiId: 'ci-2',
    },
  })

  conversation.linkedResources = [current]
  const disabled = await setPrWatchEnabled(actor, current.id, false)

  expect(disabled.watch).toMatchObject({
    enabled: false,
    status: 'paused',
    attempts: 2,
    lastCiId: 'ci-2',
  })
  expect(disabled.watch?.updatedAt).toBeString()
  expect(arrayUpdates).toHaveLength(1)
  const enabled = await setPrWatchEnabled(actor, current.key, true)

  expect(enabled.watch).toMatchObject({
    enabled: true,
    status: 'watching',
    attempts: 0,
    lastCiId: 'ci-2',
  })
})

test('a migrated conversation writes the watch to its separated link row', async () => {
  arrayModified = 0
  rowModified = 1
  conversation.resourceLinkRevision = 1

  const updated = await setPrWatchEnabled(actor, 'binding-id', false)

  expect(updated.watch?.enabled).toBe(false)
  expect(rowUpdates).toHaveLength(1)
  expect(rowUpdates[0]).toMatchObject([
    { sessionId: 'session', 'resource.id': 'binding-id' },
    { $set: { 'resource.watch': expect.objectContaining({ enabled: false }) } },
  ])
})

test('non-owners cannot change the watch', async () => {
  conversation.participantIds = ['participant']
  await expect(
    setPrWatchEnabled({ ...actor, userId: 'participant' }, 'binding-id', false),
  ).rejects.toThrow('owner')
  expect(arrayUpdates).toEqual([])
  expect(rowUpdates).toEqual([])
})

test('only GitHub pull requests accept a watch switch', async () => {
  const rejected = [
    resource({ kind: 'issue', url: 'https://github.com/org/repo/issues/56' }),
    resource({ provider: 'gitlab', key: 'gitlab/1/2', integrationId: '1' }),
    resource({ provider: 'linear', key: 'linear/1/2', integrationId: '1' }),
  ]

  for (const candidate of rejected) {
    conversation.linkedResources = [candidate]
    await expect(setPrWatchEnabled(actor, candidate.id, false)).rejects.toMatchObject({
      status: 400,
      code: 'invalid_resource',
    })
  }
  expect(arrayUpdates).toEqual([])
  expect(rowUpdates).toEqual([])
})

test('a missing resource is not found', async () => {
  await expect(setPrWatchEnabled(actor, 'missing', false)).rejects.toMatchObject({
    status: 404,
    code: 'not_found',
  })
})
