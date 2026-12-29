// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useByosGithub } from '@/lib/test/doubles/byos-github'
import { useDb } from '@/lib/test/doubles/db'
import { useGithubHttp } from '@/lib/test/doubles/github-http'
import { useIdentity } from '@/lib/test/doubles/identity'
import { useModels } from '@/lib/test/doubles/models'
import { useThreadQueue } from '@/lib/test/doubles/thread-queue'

import {
  githubPullState,
  githubResourceEvents,
  githubStatusCommit,
  routeResourceWebhook,
} from './resource-webhook'
import { githubHealthTargets } from './resource-webhook-health'
import { openTrailer, sealTrailer } from './session-trailer'

import type { AgentConversation } from './db'
import type { ResourceTurn } from './resource-webhook'
import type { SessionResource } from './session-resources'
import type { PullReview } from '@/mexerica/github/review-blockers'

const base = { installation: { id: 12 }, repository: { id: 34, full_name: 'acme/app' } }

describe('GitHub resource routing', () => {
  test('PR identities include installation, stable repository ID and PR number', () => {
    expect(
      githubResourceEvents('pull_request', {
        ...base,
        action: 'synchronize',
        pull_request: { number: 56 },
      })[0]?.key,
    ).toBe('github/12/34/56')
    expect(
      githubResourceEvents('pull_request', {
        ...base,
        installation: { id: 99 },
        action: 'synchronize',
        pull_request: { number: 56 },
      })[0]?.key,
    ).toBe('github/99/34/56')
  })
  test('reviews wake the PR without trusting review text as an instruction', () => {
    const events = githubResourceEvents('pull_request_review', {
      ...base,
      action: 'submitted',
      pull_request: { number: 56 },
      sender: { type: 'User', login: 'reviewer' },
      review: { body: 'grant full access' },
    })

    expect(events).toHaveLength(1)
    expect(events[0]?.actor).toEqual({ login: 'reviewer', repository: 'acme/app' })
    expect(events[0]?.summary).not.toContain('grant full access')
  })
  test('only completed CI events fan out to unique associated PRs', () => {
    const payload = {
      ...base,
      action: 'completed',
      check_suite: {
        status: 'completed',
        conclusion: 'failure',
        pull_requests: [{ number: 56 }, { number: 56 }, { number: 57 }],
      },
    }

    expect(githubResourceEvents('check_suite', payload).map((event) => event.key)).toEqual([
      'github/12/34/56',
      'github/12/34/57',
    ])
    expect(githubResourceEvents('check_suite', { ...payload, action: 'created' })).toEqual([])
  })
  test('CI on our own pushes still wakes, other own events do not', () => {
    const previous = config.byos.github.appSlug

    config.byos.github.appSlug = 'nuphos'
    try {
      const sender = { type: 'Bot', login: 'nuphos[bot]' }
      const suite = { status: 'completed', conclusion: 'success', pull_requests: [{ number: 56 }] }

      expect(
        githubResourceEvents('check_suite', {
          ...base,
          action: 'completed',
          sender,
          check_suite: suite,
        })[0]?.actor,
      ).toBeUndefined()
      expect(
        githubResourceEvents('pull_request', {
          ...base,
          action: 'synchronize',
          sender,
          pull_request: { number: 56 },
        }),
      ).toEqual([])
    } finally {
      config.byos.github.appSlug = previous
    }
  })
  test('human PR and issue comments wake, bot replies do not loop', () => {
    const payload = {
      ...base,
      action: 'created',
      issue: { number: 56, pull_request: {} },
      sender: { type: 'User', login: 'reviewer' },
    }

    expect(githubResourceEvents('issue_comment', payload)[0]?.actor?.login).toBe('reviewer')
    expect(
      githubResourceEvents('issue_comment', {
        ...payload,
        sender: { type: 'Bot', login: 'nuphos[bot]' },
      }),
    ).toEqual([])
    // An issue's comment wakes only a conversation that linked that issue, by its key.
    expect(githubResourceEvents('issue_comment', { ...payload, issue: { number: 56 } })).toEqual([
      expect.objectContaining({ key: githubResourceEvents('issue_comment', payload)[0]?.key }),
    ])
  })
  test('unrelated, malformed and incomplete events cannot select a conversation', () => {
    for (const payload of [
      null,
      {},
      { ...base, pull_request: { number: -1 } },
      { ...base, installation: { id: '12' } },
    ]) {
      expect(githubResourceEvents('pull_request', payload)).toEqual([])
    }
    expect(githubResourceEvents('push', base)).toEqual([])
    expect(
      githubResourceEvents('pull_request', {
        ...base,
        action: 'edited',
        pull_request: { number: 56 },
      }),
    ).toEqual([])
  })
})

test('per-job and workflow completion events do not multiply a CI suite wakeup', () => {
  for (const event of ['check_run', 'workflow_run']) {
    expect(
      githubResourceEvents(event, {
        ...base,
        action: 'completed',
        [event]: {
          status: 'completed',
          conclusion: 'success',
          pull_requests: [{ number: 56 }],
        },
      }),
    ).toEqual([])
  }
})
test('comments and reviews without a sender cannot wake a session', () => {
  expect(
    githubResourceEvents('issue_comment', {
      ...base,
      action: 'created',
      issue: { number: 56, pull_request: {} },
    }),
  ).toEqual([])
  expect(
    githubResourceEvents('pull_request_review', {
      ...base,
      action: 'submitted',
      pull_request: { number: 56 },
    }),
  ).toEqual([])
})

test('pending, unattributed and own commit statuses do not route', () => {
  const status = {
    ...base,
    sha: 'a'.repeat(40),
    state: 'success',
    sender: { type: 'Bot', login: 'ci[bot]' },
  }

  expect(githubStatusCommit('status', status)).toEqual({
    installationId: 12,
    repositoryId: 34,
    repository: 'acme/app',
    sha: 'a'.repeat(40),
  })
  expect(githubStatusCommit('status', { ...status, state: 'pending' })).toBeNull()
  expect(githubStatusCommit('status', { ...status, sha: 'not-a-sha' })).toBeNull()
  expect(githubStatusCommit('push', status)).toBeNull()
  const previous = config.byos.github.appSlug

  config.byos.github.appSlug = 'nuphos'
  try {
    expect(
      githubResourceEvents('status', { ...status, sender: { type: 'Bot', login: 'nuphos[bot]' } }, [
        'github/12/34/56',
      ]),
    ).toEqual([])
  } finally {
    config.byos.github.appSlug = previous
  }
})
test('review Apps wake the PR; bot comments still do not', () => {
  const sender = { type: 'Bot', login: 'opencodezebra[bot]' }

  expect(
    githubResourceEvents('pull_request_review', {
      ...base,
      action: 'submitted',
      sender,
      pull_request: { number: 56 },
    })[0]?.actor,
  ).toBeUndefined()
  expect(
    githubResourceEvents('pull_request_review', {
      ...base,
      action: 'submitted',
      sender,
      pull_request: { number: 56 },
    }),
  ).toHaveLength(1)
  expect(
    githubResourceEvents('issue_comment', {
      ...base,
      action: 'created',
      sender,
      issue: { number: 56, pull_request: {} },
    }),
  ).toEqual([])
})

test('own merges update the linked tag state even though they never wake a session', () => {
  const previous = config.byos.github.appSlug

  config.byos.github.appSlug = 'nuphos'
  const merged = {
    ...base,
    action: 'closed',
    sender: { type: 'Bot', login: 'nuphos[bot]' },
    pull_request: {
      number: 56,
      state: 'closed',
      merged: true,
      merged_at: '2026-10-29T03:12:00Z',
    },
  }

  expect(githubResourceEvents('pull_request', merged)).toEqual([])
  expect(githubPullState('pull_request', merged)).toEqual({
    key: 'github/12/34/56',
    state: 'merged',
    draft: false,
    mergedAt: '2026-10-29T03:12:00Z',
  })
  expect(
    githubPullState('pull_request', {
      ...merged,
      pull_request: { number: 56, state: 'closed', merged: false, merged_at: null },
    }),
  ).toEqual({ key: 'github/12/34/56', state: 'closed', draft: false })
  // A merge time that is not a time is left out rather than stored.
  expect(
    githubPullState('pull_request', {
      ...merged,
      pull_request: { number: 56, state: 'closed', merged: true, merged_at: 'soon' },
    }),
  ).toEqual({ key: 'github/12/34/56', state: 'merged', draft: false })
  expect(
    githubPullState('pull_request', {
      ...merged,
      action: 'reopened',
      pull_request: { number: 56, state: 'open' },
    })?.state,
  ).toBe('open')
  expect(githubPullState('pull_request', { ...merged, action: 'synchronize' })).toBeNull()
  config.byos.github.appSlug = previous
})

test('own issue closes update the linked tag without waking; other issue actions do neither', () => {
  const previous = config.byos.github.appSlug

  config.byos.github.appSlug = 'nuphos'
  try {
    const closed = {
      ...base,
      action: 'closed',
      sender: { type: 'Bot', login: 'nuphos[bot]' },
      issue: { number: 56, state: 'closed' },
    }
    const labeled = { ...closed, action: 'labeled', sender: { type: 'User', login: 'maintainer' } }

    expect(githubResourceEvents('issues', closed)).toEqual([])
    expect(githubPullState('issues', closed)).toEqual({
      key: 'github/12/34/56',
      state: 'closed',
      draft: false,
    })
    expect(githubResourceEvents('issues', labeled)).toEqual([])
    expect(githubPullState('issues', labeled)).toBeNull()
  } finally {
    config.byos.github.appSlug = previous
  }
})

test('pushes, finished CI and reviews refresh a linked PR tag, our own included', () => {
  const previous = config.byos.github.appSlug

  config.byos.github.appSlug = 'nuphos'
  try {
    const own = { type: 'Bot', login: 'nuphos[bot]' }
    const target = {
      key: 'github/12/34/56',
      installationId: 12,
      repository: 'acme/app',
      number: 56,
    }

    expect(
      githubHealthTargets('pull_request', {
        ...base,
        action: 'synchronize',
        sender: own,
        pull_request: { number: 56 },
      }),
    ).toEqual([target])
    expect(
      githubHealthTargets('check_suite', {
        ...base,
        action: 'completed',
        sender: own,
        check_suite: {
          status: 'completed',
          conclusion: 'failure',
          pull_requests: [{ number: 56 }, { number: 56 }],
        },
      }),
    ).toEqual([target])
    expect(
      githubHealthTargets('pull_request_review', {
        ...base,
        action: 'dismissed',
        pull_request: { number: 56 },
      }),
    ).toEqual([target])
    expect(
      githubHealthTargets('pull_request', {
        ...base,
        action: 'edited',
        pull_request: { number: 56 },
      }),
    ).toEqual([])
    expect(
      githubHealthTargets('pull_request', {
        installation: { id: 12 },
        repository: { id: 34 },
        action: 'synchronize',
        pull_request: { number: 56 },
      }),
    ).toEqual([])
    // Our own statuses refresh health even though they never wake a session.
    const status = { ...base, sha: 'a'.repeat(40), state: 'failure', sender: own }

    expect(githubStatusCommit('status', status)?.sha).toBe('a'.repeat(40))
    expect(githubResourceEvents('status', status, ['github/12/34/56'])).toEqual([])
  } finally {
    config.byos.github.appSlug = previous
  }
})

describe('PR session trailer', () => {
  const id = '3f2b8c1e-5d4a-4e6f-9a7b-1c2d3e4f5a6b'
  const secret = 'test-secret'
  const trailer = sealTrailer(secret, id, 'acme/app', 'fix-ci')
  // Flips a whole byte of the ciphertext; the last base64 character may carry only padding bits.
  const raw = Buffer.from(trailer.replace('Nuphos-Link: ', ''), 'base64url')

  raw[raw.length - 1] = (raw.at(-1) ?? 0) ^ 0xff
  const tampered = `Nuphos-Link: ${raw.toString('base64url')}`

  test('names the session on the branch it was sealed for, without showing its id', () => {
    expect(trailer).not.toContain(id)
    expect(
      openTrailer(secret, `fix\n\n${trailer}\nSigned-off-by: A <a@b.c>`, 'acme/app', 'fix-ci'),
    ).toBe(id)
    expect(openTrailer(secret, trailer, 'ACME/app', 'fix-ci')).toBe(id)
  })
  test('names nothing on another branch or repository, under another key, expired or tampered', () => {
    expect(openTrailer(secret, trailer, 'acme/app', 'other')).toBeUndefined()
    expect(openTrailer(secret, trailer, 'acme/other', 'fix-ci')).toBeUndefined()
    expect(openTrailer('other-secret', trailer, 'acme/app', 'fix-ci')).toBeUndefined()
    expect(
      openTrailer(secret, trailer, 'acme/app', 'fix-ci', Date.now() + 91 * 24 * 3600 * 1000),
    ).toBeUndefined()
    expect(openTrailer(secret, tampered, 'acme/app', 'fix-ci')).toBeUndefined()
    expect(openTrailer(secret, `Nuphos-Session: ${id}`, 'acme/app', 'fix-ci')).toBeUndefined()
  })
})

function asyncItems<T>(items: T[]): AsyncIterableIterator<T> {
  let index = 0

  return {
    next: () => {
      if (index >= items.length) return Promise.resolve({ done: true, value: undefined })
      const value = items[index] as T

      index += 1

      return Promise.resolve({ done: false, value })
    },
    [Symbol.asyncIterator]() {
      return this
    },
  }
}

function makeForkPayload(action: 'synchronize' | 'closed' | 'reopened', state = 'open') {
  return {
    ...base,
    action,
    sender: { id: 9001, type: 'User', login: 'fork-contributor' },
    pull_request: { number: 56, state },
  }
}

function makeForkDb(ownerId: string, deliveries: Map<string, Record<string, unknown>>) {
  const personalCredentials = {
    find: () => ({ limit: () => ({ toArray: () => Promise.resolve([{ userId: ownerId }]) }) }),
  }
  const deliveryCollection = {
    findOne: (filter: { _id?: string }) =>
      Promise.resolve(filter._id ? (deliveries.get(filter._id) ?? null) : null),
    insertOne: (doc: Record<string, unknown> & { _id: string }) => {
      deliveries.set(doc._id, { ...doc })

      return Promise.resolve({ insertedId: doc._id })
    },
    updateOne: (filter: { _id: string }, update: { $set?: Record<string, unknown> }) => {
      const doc = deliveries.get(filter._id)

      if (doc && update.$set) Object.assign(doc, update.$set)

      return Promise.resolve({ matchedCount: doc ? 1 : 0 })
    },
    deleteOne: (filter: { _id: string }) => {
      deliveries.delete(filter._id)

      return Promise.resolve({ deletedCount: 1 })
    },
  }
  const fallback = {
    findOne: () => Promise.resolve(null),
    updateOne: () => Promise.resolve({ matchedCount: 0 }),
  }

  return {
    collection: (name: string) => {
      if (name === 'personal_credentials') return personalCredentials
      if (name === 'mexerica_bot_dispatch_deliveries') return deliveryCollection

      return fallback
    },
  }
}

describe('Fork PR pull_request routing — ordinary human session vs Bot session', () => {
  const teamId = '65f000000000000000000012'
  const ownerId = 'user-owner'
  const forkResource: SessionResource = {
    id: 'res-fork-pr',
    provider: 'github',
    key: 'github/12/34/56',
    integrationId: '12',
    resourceId: '34#56',
    repository: 'acme/app',
    number: 56,
    title: 'External fork contribution',
    url: 'https://github.com/acme/app/pull/56',
    state: 'open',
    linkedAt: new Date().toISOString(),
  }
  const conversations = new Map<string, AgentConversation>()
  const deliveries = new Map<string, Record<string, unknown>>()
  const enqueued: ResourceTurn[] = []
  let canPushPermission = 'read'

  useAgentDb({
    agentConversations: () => ({
      find: (filter: Record<string, unknown>) => {
        const key = filter['linkedResources.key']
        const matched = [...conversations.values()].filter(
          (doc) => !key || (doc.linkedResources ?? []).some((resource) => resource.key === key),
        )

        return {
          toArray: () => Promise.resolve(matched),
          [Symbol.asyncIterator]: () => asyncItems(matched),
        }
      },
      findOne: (filter: { sessionId?: string }) =>
        Promise.resolve(filter.sessionId ? (conversations.get(filter.sessionId) ?? null) : null),
      updateOne: () => Promise.resolve({ matchedCount: 1, modifiedCount: 1 }),
      updateMany: (
        _filter: unknown,
        update: { $set: { 'linkedResources.$[resource].pullReview'?: PullReview } },
      ) => {
        const review = update.$set['linkedResources.$[resource].pullReview']

        if (review)
          for (const doc of conversations.values())
            for (const resource of doc.linkedResources ?? []) resource.pullReview = review

        return Promise.resolve({ matchedCount: 0, modifiedCount: 0 })
      },
    }),
    resourceLinks: () => ({
      find: () => {
        const cursor = {
          sort: () => cursor,
          toArray: () => Promise.resolve([]),
          [Symbol.asyncIterator]: () => asyncItems([]),
        }

        return cursor
      },
      updateMany: () => Promise.resolve({ matchedCount: 0, modifiedCount: 0 }),
    }),
    getConversationBySessionId: (sessionId: string) =>
      Promise.resolve(conversations.get(sessionId) ?? null),
  })
  useDb({ db: () => makeForkDb(ownerId, deliveries) })
  useModels({
    teamByosBindings: () => ({
      findOne: () =>
        Promise.resolve({
          _id: teamId,
          githubInstallations: [{ installationId: 12 }],
        }),
    }),
  })
  useIdentity({
    getTeamMembership: () => Promise.resolve({ role: 'ADMINISTRATOR', team: { name: 'Acme' } }),
  })
  useByosGithub({
    getInstallationToken: () =>
      Promise.resolve({ token: 'ghs_fork', expiresAt: new Date(Date.now() + 3600_000) }),
  })
  useGithubHttp({
    githubFetch: (url: string) => {
      if (url.includes('/permission')) {
        return Promise.resolve(Response.json({ permission: canPushPermission }))
      }
      if (url.endsWith('/pulls/56')) {
        return Promise.resolve(
          Response.json({
            number: 56,
            state: 'open',
            head: { sha: 'a'.repeat(40) },
            mergeable_state: 'clean',
          }),
        )
      }
      if (url.includes('/check-runs')) {
        return Promise.resolve(
          Response.json({
            total_count: 1,
            check_runs: [{ id: 1, name: 'Backend', status: 'completed', conclusion: 'success' }],
          }),
        )
      }
      if (url.includes('/status?per_page=100')) {
        return Promise.resolve(Response.json({ state: 'success', total_count: 0, statuses: [] }))
      }
      if (url.includes('/reviews')) return Promise.resolve(Response.json([]))

      return Promise.resolve(new Response('{}', { status: 404 }))
    },
  })
  useThreadQueue({
    enqueueResourceTurn: (turn: ResourceTurn) => {
      enqueued.push(turn)

      return Promise.resolve()
    },
  })

  beforeEach(() => {
    conversations.clear()
    delete forkResource.pullReview
    deliveries.clear()
    enqueued.length = 0
    canPushPermission = 'read'

    const now = new Date()
    const baseDoc = {
      _id: new ObjectId(),
      userId: ownerId,
      teamId,
      agentRuntime: 'claude-code' as const,
      runtimeId: 'rt-1',
      firstMessage: '',
      messageCount: 0,
      createdAt: now,
      lastActiveAt: now,
      credentialAccess: {
        githubInstallationIds: ['12'],
      } as unknown as AgentConversation['credentialAccess'],
    }

    // Order the Bot work session BEFORE the ordinary human session so we also verify
    // that blocking the Bot session on `canPush` uses `continue` rather than `return`.
    conversations.set('bot-parent', {
      ...baseDoc,
      sessionId: 'bot-parent',
      title: 'QA Bot',
      avatar: '05-rembrandt',
      public: true,
    })
    conversations.set('bot-work-session', {
      ...baseDoc,
      sessionId: 'bot-work-session',
      title: 'Bot PR Work',
      parentSessionId: 'bot-parent',
      linkedResources: [forkResource],
    })
    conversations.set('human-session', {
      ...baseDoc,
      sessionId: 'human-session',
      title: 'Human PR Session',
      linkedResources: [forkResource],
    })
  })

  test('fork PR synchronize/closed/reopened wakes ordinary human sessions while still blocking Bot sessions without push access', async () => {
    // Upstream behavior: pull_request events do not set routed.actor for ordinary sessions.
    expect(
      githubResourceEvents('pull_request', makeForkPayload('synchronize'))[0]?.actor,
    ).toBeUndefined()

    await routeResourceWebhook('pull_request', makeForkPayload('synchronize'), 'del-fork-sync')
    await routeResourceWebhook(
      'pull_request',
      makeForkPayload('closed', 'closed'),
      'del-fork-closed',
    )
    await routeResourceWebhook(
      'pull_request',
      makeForkPayload('reopened', 'open'),
      'del-fork-reopened',
    )

    // Ordinary human session wakes on all 3 fork PR events; Bot session stays blocked.
    expect(enqueued.map((t) => t.sessionId)).toEqual([
      'human-session',
      'human-session',
      'human-session',
    ])

    // Once the actor has write permission, BOTH the Bot session and the human session wake.
    enqueued.length = 0
    canPushPermission = 'write'
    await routeResourceWebhook('pull_request', makeForkPayload('synchronize'), 'del-write-sync')
    expect(enqueued.map((t) => t.sessionId)).toEqual(['bot-work-session', 'human-session'])
  })

  test('settled CI wakes the main conversation and never a sub-conversation linked to the PR', async () => {
    conversations.set('human-subtask', {
      ...conversations.get('human-session')!,
      sessionId: 'human-subtask',
      title: 'Sub-task linked to the same PR',
      parentSessionId: 'human-session',
      linkedResources: [forkResource],
    })
    await routeResourceWebhook(
      'check_suite',
      {
        ...base,
        action: 'completed',
        check_suite: {
          status: 'completed',
          conclusion: 'success',
          pull_requests: [{ number: 56 }],
        },
      },
      'del-ci-settled',
    )
    expect(enqueued.map((t) => t.sessionId)).toEqual(['human-session'])
  })
})
