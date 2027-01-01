// The shop's work as the conversations of a project, each under the one that started it.
import { FACES, SAMPLES } from '../work-tree/samples'

import type { PartStatus } from '../../src/mexerica/delegation-card/delegation'

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString()
const botIds = Object.fromEntries(
  Object.keys(FACES).map((name, index) => [name, `bot-shop-${index}`]),
)

export const shopBots = Object.entries(FACES).map(([name, avatar]) => ({
  sessionId: botIds[name],
  userId: 'demo',
  title: name,
  avatar,
  isOwner: true,
  agentRuntime: 'claude-code',
  lastActiveAt: minutesAgo(1),
}))

const RUNTIMES: Partial<Record<PartStatus, object>> = {
  running: { state: 'active' },
  failed: { state: 'idle', phase: 'failed' },
  stopped: { state: 'idle', phase: 'cancelled' },
}

/** The two the project's chat started: a card needs the id a server gives. */
export const SHOP_LAUNCH = '33333333-3333-4333-8333-333333333333'
export const SHOP_RETURNS = '44444444-4444-4444-8444-444444444444'

const STARTED: Record<string, string> = { lanc: SHOP_LAUNCH, trocas: SHOP_RETURNS }
const idOf = (id: string) => STARTED[id] ?? `demo-${id}`

/** A conversation has no sign of being in a queue, so that work stays out. */
export const shopTasks = (projectId: string) =>
  SAMPLES.filter(([, , , state]) => state !== 'queued').map(
    ([id, parent, title, state, agent, minutes, more]) => ({
      sessionId: idOf(id),
      userId: 'demo',
      title,
      firstMessage: title,
      agentRuntime: 'claude-code',
      lastActiveAt: minutesAgo(minutes),
      mexericaProjectId: projectId,
      isOwner: true,
      canArchive: true,
      credentialSource: { sessionId: botIds[agent] },
      ...(parent && { parentSessionId: idOf(parent) }),
      ...(state === 'done' && { taskReport: { status: 'done', at: minutesAgo(minutes) } }),
      ...(RUNTIMES[state] && { runtimeState: RUNTIMES[state] }),
      ...(more?.question && {
        inputRequests: [
          {
            id: `ask-${id}`,
            category: 'preference',
            question: more.question,
            options: more.options,
            status: 'open',
            askedAt: minutesAgo(minutes),
          },
        ],
      }),
      lifecycle: {
        settledAt:
          state === 'done' && !parent && !['lanc', 'frete', 'reab'].includes(id)
            ? minutesAgo(minutes)
            : null,
        snoozedUntil: null,
        wokeReason: null,
      },
    }),
  )
