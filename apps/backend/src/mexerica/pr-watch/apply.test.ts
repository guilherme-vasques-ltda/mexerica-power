import { beforeEach, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useObservability } from '@/lib/test/doubles/observability'

import { applyPrWatch, watchedCi } from './apply'
import { MAX_AUTO_FIXES } from './policy'

import type { PrWatchNotice } from './push'
import type { AgentConversation } from '@/lib/agent/db'
import type { SettledCi } from '@/lib/agent/github-pull-health'
import type { SessionResource } from '@/lib/agent/session-resources'

const conversationId = new ObjectId()
const teamId = new ObjectId().toHexString()
let conversation: AgentConversation
let writes: unknown[] = []
let modified = 1
let notified: { userId: string; notice: PrWatchNotice }[] = []
let warnings: string[] = []
let notifyError: Error | undefined

const ci: SettledCi = {
  id: 'ci-1',
  summary: 'GitHub CI finished on aaaaaaa: failed (Backend).',
}
const resource = (overrides: Partial<SessionResource> = {}): SessionResource => ({
  id: 'binding-id',
  key: 'github/12/34/56',
  provider: 'github',
  integrationId: '12',
  resourceId: '34/56',
  title: 'Fix the tests',
  state: 'open',
  url: 'https://github.com/org/repo/pull/56',
  linkedAt: new Date().toISOString(),
  ...overrides,
})

useObservability({
  logEvent: (_level, event) => {
    warnings.push(event)
  },
})
useAgentDb({
  agentConversations: () => ({
    updateOne: async (filter: unknown, update: unknown) => {
      writes.push([filter, update])

      return { matchedCount: modified, modifiedCount: modified }
    },
  }),
})

beforeEach(() => {
  writes = []
  modified = 1
  notified = []
  warnings = []
  notifyError = undefined
  conversation = {
    _id: conversationId,
    sessionId: 'session',
    userId: 'owner',
    teamId,
    linkedResources: [],
  } as unknown as AgentConversation
})

const deps = {
  notify: async (userId: string, notice: PrWatchNotice) => {
    if (notifyError) throw notifyError
    notified.push({ userId, notice })
  },
}

test('a failed check wakes the main conversation to fix it and explains the attempt', async () => {
  const result = await applyPrWatch(conversation, resource({ health: 'checks_failed' }), ci, deps)

  expect(result).toEqual({
    wake: true,
    summary: `Review watch: automatic fix attempt 1/${MAX_AUTO_FIXES} (checks failed).`,
  })
  expect(writes).toHaveLength(1)
  expect(notified).toEqual([])
})

test('changes requested and conflicts word the summary for the model', async () => {
  const requested = await applyPrWatch(
    conversation,
    resource({ health: 'changes_requested' }),
    ci,
    deps,
  )
  const conflict = await applyPrWatch(conversation, resource({ health: 'conflict' }), ci, deps)

  expect(requested.summary).toBe(
    `Review watch: automatic fix attempt 1/${MAX_AUTO_FIXES} (changes requested).`,
  )
  expect(conflict.summary).toBe(
    `Review watch: automatic fix attempt 1/${MAX_AUTO_FIXES} (conflict).`,
  )
})

test('a sub-conversation is never woken by settled CI and writes nothing', async () => {
  conversation.parentSessionId = 'parent'

  expect(await applyPrWatch(conversation, resource({ health: null }), ci, deps)).toEqual({
    wake: false,
  })
  expect(writes).toEqual([])
  expect(notified).toEqual([])
})

test('a disabled watch does not wake and writes nothing', async () => {
  const disabled = resource({
    health: 'checks_failed',
    watch: { enabled: false, status: 'paused', attempts: 0 },
  })

  expect(await applyPrWatch(conversation, disabled, ci, deps)).toEqual({ wake: false })
  expect(writes).toEqual([])
  expect(notified).toEqual([])
})

test('another replica that already claimed the CI drops the wake', async () => {
  modified = 0

  expect(await applyPrWatch(conversation, resource({ health: 'checks_failed' }), ci, deps)).toEqual(
    { wake: false },
  )
  expect(notified).toEqual([])
})

test('a fourth failure pauses the watch, notifies the owner and does not wake', async () => {
  const failing = resource({
    health: 'checks_failed',
    watch: { enabled: true, status: 'fixing', attempts: MAX_AUTO_FIXES, lastCiId: 'ci-0' },
  })

  expect(await applyPrWatch(conversation, failing, ci, deps)).toEqual({ wake: false })
  expect(notified).toEqual([
    {
      userId: 'owner',
      notice: expect.objectContaining({
        status: 'paused',
        count: MAX_AUTO_FIXES,
        resourceKey: 'github/12/34/56',
        title: 'Fix the tests',
      }),
    },
  ])
})

test('all checks passing wakes the Bot and notifies the owner once', async () => {
  const fixing = resource({
    health: null,
    watch: { enabled: true, status: 'fixing', attempts: 2, lastCiId: 'ci-0' },
  })
  const result = await applyPrWatch(conversation, fixing, ci, deps)

  expect(result).toEqual({ wake: true })
  expect(notified).toEqual([
    {
      userId: 'owner',
      notice: expect.objectContaining({ status: 'green', title: 'Fix the tests' }),
    },
  ])
  // A later green CI still wakes but does not notify again.
  notified = []
  const alreadyGreen = resource({
    health: null,
    watch: { enabled: true, status: 'green', attempts: 0, lastCiId: 'ci-0' },
  })

  expect(await applyPrWatch(conversation, alreadyGreen, ci, deps)).toEqual({ wake: true })
  expect(notified).toEqual([])
})

test('a phone notice failure is logged, never thrown', async () => {
  notifyError = new Error('push down')
  const fixing = resource({
    health: null,
    watch: { enabled: true, status: 'fixing', attempts: 1 },
  })

  await expect(applyPrWatch(conversation, fixing, ci, deps)).resolves.toEqual({ wake: true })
  expect(warnings).toEqual(['pr_watch.notify_failed'])
})

test('only GitHub pull requests use the watch; other links keep their wake', async () => {
  for (const other of [
    resource({ kind: 'issue', health: null }),
    resource({ provider: 'gitlab', health: null }),
    resource({ provider: 'linear', health: null }),
  ]) {
    expect(await applyPrWatch(conversation, other, ci, deps)).toEqual({ wake: true })
  }
  expect(writes).toEqual([])
  expect(notified).toEqual([])
})

test('the wake carries the watch note in the CI summary the Bot reads', async () => {
  const wake = await watchedCi(conversation, resource({ health: 'checks_failed' }), ci, deps)

  expect(wake?.summary).toBe(
    `${ci.summary}\nReview watch: automatic fix attempt 1/${String(MAX_AUTO_FIXES)} (checks failed).`,
  )
  expect(
    await watchedCi(
      conversation,
      resource({ watch: { enabled: false, status: 'paused', attempts: 0 } }),
      ci,
      deps,
    ),
  ).toBeNull()
})

test('the wake adds provider guidance when a failed check runs on a provider runner', async () => {
  const boatCi: SettledCi = {
    id: 'ci-boat',
    summary: 'GitHub CI finished on aaaaaaa: failed (Backend (boat)).',
  }
  const wake = await watchedCi(conversation, resource({ health: 'checks_failed' }), boatCi, deps)

  expect(wake?.summary).toContain('Review watch: automatic fix attempt 1/')
  expect(wake?.summary).toContain('gh run rerun --failed')
})
