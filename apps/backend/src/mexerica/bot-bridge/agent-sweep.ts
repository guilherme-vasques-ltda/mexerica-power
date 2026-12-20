import { randomUUID } from 'node:crypto'

import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'

import { AgentApiError, agentClients } from './agent-clients'
import { account, agentProviders } from './agents'
import { bridgeLinks, channelGuard, channelText, hash, member } from './store'
import { append } from './turns'

import type { AgentProvider } from './agent-clients'
import type { AgentState } from './agents'
import type { Link } from './store'

const TICK_MS = 5_000
const CLAIM_MS = 120_000
const FAST_MS = 10_000
const SLOW_MS = 60_000

type Due = Link & { provider: AgentProvider; agent: AgentState }

async function claimOne(skipTeams: readonly string[]): Promise<Due | null> {
  const claim = randomUUID()
  const now = new Date()
  const claimed = await bridgeLinks().findOneAndUpdate(
    {
      teamId: { $nin: [...skipTeams] },
      provider: { $in: [...agentProviders] },
      revoked: { $ne: true },
      bearer: { $exists: true },
      'agent.nextAt': { $lte: now },
      'agent.failed': { $exists: false },
      $or: [{ 'agent.claimUntil': { $exists: false } }, { 'agent.claimUntil': { $lte: now } }],
      $expr: { $gt: ['$expiresAt', '$$NOW'] },
    },
    { $set: { 'agent.claim': claim, 'agent.claimUntil': new Date(now.getTime() + CLAIM_MS) } },
    { returnDocument: 'after' },
  )

  return claimed?.agent?.claim === claim ? (claimed as Due) : null
}

/** One pass for one chat: send what waits, then bring back what the agent answered. */
export async function serveAgent(link: Due) {
  const scope = { teamId: link.teamId, userId: link.userId }
  const mine = { _id: link._id, 'agent.claim': link.agent.claim }
  const release = { 'agent.claim': '', 'agent.claimUntil': '' } as const
  const grant = link.grants.find((item) => item.kind === 'direct' && !item.paused)
  const now = new Date()

  try {
    await member(scope)
    const saved = await account(scope, link.provider)

    if (!saved) throw new AgentApiError('unauthorized')
    if (!grant) {
      await bridgeLinks().updateOne(mine, { $unset: { ...release, 'agent.nextAt': '' } })

      return
    }
    const client = agentClients[link.provider]
    let remoteId = link.agent.remoteId
    let start = link.agent.cursor

    for (const turn of link.turns) {
      if (turn.state !== 'pending' || turn.epoch !== grant.epoch || turn.expiresAt <= now) continue
      const sent = await client.send(saved, { remoteId, cursor: start }, turn.text, turn.id)

      remoteId = sent.remoteId
      start ??= sent.cursor
      await bridgeLinks().updateOne(
        { ...mine, turns: { $elemMatch: { id: turn.id, state: 'pending' } } },
        {
          $set: {
            'turns.$.state': 'answered',
            'turns.$.answerHash': 'sent',
            'agent.remoteId': remoteId,
            ...(start ? { 'agent.cursor': start } : {}),
          },
        },
      )
    }
    const { items, cursor, stopped } = await client.read(saved, { remoteId, cursor: start })

    if (items.length) {
      const guard = await channelGuard(scope, grant.channel)

      for (const item of items)
        await append(
          scope,
          grant,
          `agent-reply-${link._id}-${hash(item.id).slice(0, 32)}`,
          channelText(item.text),
          {
            version: 1,
            source: 'agent.thread',
            sender: { type: 'agent', id: link._id, displayName: link.name },
            sentAt: new Date().toISOString(),
          },
          guard,
          async (session) => {
            await member(scope, session)
          },
        )
    }
    const idle = items.length ? 0 : (link.agent.idle ?? 0) + 1
    const watching = link.agent.watchUntil && link.agent.watchUntil > now

    await bridgeLinks().updateOne(mine, {
      $set: {
        ...(cursor ? { 'agent.cursor': cursor } : {}),
        ...(stopped ? { 'agent.stopped': true } : {}),
        'agent.idle': idle,
        ...(watching
          ? { 'agent.nextAt': new Date(now.getTime() + (idle > 30 ? SLOW_MS : FAST_MS)) }
          : {}),
        seenAt: now,
      },
      $unset: {
        ...release,
        ...(watching ? {} : { 'agent.nextAt': '' }),
        ...(stopped ? {} : { 'agent.stopped': '' }),
      },
    })
  } catch (error) {
    const kind =
      error instanceof AgentApiError
        ? error.kind
        : error instanceof AppError && error.status < 500
          ? 'rejected'
          : undefined

    if (!kind) logError('External agent pass failed', error)
    await bridgeLinks().updateOne(mine, {
      $set:
        kind === 'unauthorized' || kind === 'rejected'
          ? { 'agent.failed': kind }
          : { 'agent.nextAt': new Date(now.getTime() + SLOW_MS) },
      $unset: {
        ...release,
        ...(kind === 'unauthorized' || kind === 'rejected' ? { 'agent.nextAt': '' } : {}),
      },
    })
  }
}

export async function serveDueAgents(skipTeams: readonly string[] = [], limit = 10) {
  let done = 0

  for (; done < limit; done++) {
    const link = await claimOne(skipTeams)

    if (!link) break
    await serveAgent(link)
  }

  return done
}

export function startAgentSweep({
  global,
  allowed,
  disabledTeams,
}: {
  global: boolean
  allowed: readonly unknown[]
  disabledTeams: readonly string[]
}): () => void {
  if (!global && !allowed.length) return () => {}
  let running = false
  const timer = setInterval(() => {
    if (running) return
    running = true
    void serveDueAgents(disabledTeams)
      .catch((error: unknown) => logError('External agent sweep failed', error))
      .finally(() => {
        running = false
      })
  }, TICK_MS)

  return () => clearInterval(timer)
}
