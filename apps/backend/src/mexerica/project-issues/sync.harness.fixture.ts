// Tasks in the database and a sweep over them, for the tests of the automatic updates.
import { randomUUID } from 'node:crypto'

import { beforeEach } from 'bun:test'

import { agentConversations } from '@/lib/agent/db'

import { at, team } from './tests/project-issues.harness.fixture'
import { issueConsents, taskLinks } from './sync-store'
import { sweepIssueSync } from './sync-sweeper'

import type { issueHarness } from './tests/project-issues.harness.fixture'
import type { SessionResource } from '@/lib/agent/session-resources'

export const MUTATIONS = new Set([
  'ProjectIssuesCreate',
  'ProjectIssuesUpdate',
  'ProjectIssuesAttach',
  'ProjectIssuesCommentCreate',
])

export const pull = (number: number, state: 'open' | 'merged' | 'closed'): SessionResource => ({
  id: randomUUID(),
  key: `github/1/2/${String(number)}`,
  provider: 'github',
  integrationId: '1',
  resourceId: `2/${String(number)}`,
  repository: 'acme/shop',
  number,
  title: `Change ${String(number)}`,
  url: `https://github.com/acme/shop/pull/${String(number)}`,
  state,
  linkedAt: at.toISOString(),
  ...(state === 'merged' ? { mergedAt: at.toISOString() } : {}),
})

export function syncHarness(h: ReturnType<typeof issueHarness>) {
  let clock = Date.now()
  /** Pull requests proven to be in the default branch. */
  const landed = new Set<string>()

  beforeEach(async () => {
    clock = Date.now()
    landed.clear()
    await Promise.all([
      agentConversations().deleteMany({ teamId: team }),
      issueConsents().deleteMany({}),
      taskLinks().deleteMany({}),
    ])
  })

  const deps = () => ({
    linear: { fetch: h.linear().fetch },
    landed: async (_row: unknown, each: SessionResource) => landed.has(each.key),
  })

  /** One pass an hour and a bit later, past every wait and lease. */
  async function tick(after = 61 * 60_000) {
    clock += after
    await sweepIssueSync(deps(), new Date(clock))
  }

  async function addTask(
    projectId: string,
    owner: string,
    over: Record<string, unknown> = {},
  ): Promise<string> {
    const sessionId = randomUUID()
    const now = new Date(Date.now() + 1000)

    await agentConversations().insertOne({
      sessionId,
      userId: owner,
      teamId: team,
      mexericaProjectId: projectId,
      title: 'Fix the checkout',
      titleNamed: 'Fix the checkout',
      firstMessage: 'private words of the conversation',
      messageCount: 1,
      createdAt: now,
      lastActiveAt: now,
      generalAccess: 'view',
      ...over,
    } as never)

    return sessionId
  }

  const change = (sessionId: string, set: Record<string, unknown>) =>
    agentConversations().updateOne({ sessionId }, { $set: set })
  const writes = () =>
    h
      .linear()
      .calls.filter((call) => MUTATIONS.has(call.operation))
      .map((call) => call.operation)
  const ledger = (sessionId: string) => taskLinks().findOne({ sessionId })
  const made = () => h.linear().issues.find((issue) => issue.title === 'Fix the checkout')

  const now = () => clock
  /** How long after the last pass the ledger is due again. */
  const dueIn = async (sessionId: string) =>
    (await ledger(sessionId))!.nextAttemptAt.getTime() - clock

  return {
    tick,
    addTask,
    change,
    writes,
    ledger,
    made,
    landed,
    deps,
    now,
    dueIn,
    sweep: () => tick(0),
  }
}
