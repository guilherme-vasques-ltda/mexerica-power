// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { agentView } from './agents'
import { bellView } from './bell-rules'
import { externalBotProviders, linkProvider, supportsDelivery } from './providers'
import { canViewReceipts, conversationDelivery, deliveryDates } from './receipts'
import { bridgeLinks, live, member } from './store'
import { canFetch } from './turn-deadline'

import type { Link, Scope } from './store'

export async function list(scope: Scope) {
  await member(scope)
  const links = await bridgeLinks()
    .aggregate<Link & { mongoNow: Date }>([
      { $match: { ...live(scope), bearer: { $exists: true } } },
      { $limit: 12 },
      {
        $project: {
          name: 1,
          account: 1,
          provider: 1,
          grants: 1,
          turns: 1,
          seenAt: 1,
          expiresAt: 1,
          bell: 1,
          agent: 1,
          schedule: 1,
          scheduleChangedAt: 1,
        },
      },
      { $set: { mongoNow: '$$NOW' } },
    ])
    .toArray()

  const channels = new Set(
    links.flatMap((link) =>
      supportsDelivery(linkProvider(link)) ? link.grants.map((grant) => grant.channel) : [],
    ),
  )
  const readable = new Set(
    (
      await Promise.all(
        [...channels].map(async (channel) =>
          (await canViewReceipts(scope, channel)) ? channel : undefined,
        ),
      )
    ).filter((channel) => channel !== undefined),
  )

  return links.map((link) => {
    const { _id, name, account, grants, turns, seenAt, expiresAt, mongoNow } = link
    const providerId = linkProvider(link)

    return {
      id: _id,
      name,
      account,
      // Apps before providers existed keep only "Grok Bot" links with manual activation.
      provider: externalBotProviders[providerId].label,
      activation: 'manual',
      providerId,
      wake: externalBotProviders[providerId].wake,
      renews: true,
      ...(providerId === 'grok' ? { bell: bellView(link) } : {}),
      ...(link.schedule ? { schedule: link.schedule } : {}),
      ...(link.scheduleChangedAt
        ? { scheduleChangedAt: link.scheduleChangedAt.toISOString() }
        : {}),
      ...(providerId === 'capy' || providerId === 'devin' ? { agent: agentView(link) } : {}),
      seenAt: seenAt?.toISOString() ?? null,
      expiresAt: expiresAt.toISOString(),
      conversations: grants.map((grant) => {
        const { channel, epoch, kind, paused } = grant
        const current = turns.filter((turn) => turn.channel === channel && turn.epoch === epoch)
        const active = current.filter((turn) => turn.expiresAt > mongoNow)
        const track = supportsDelivery(providerId) && readable.has(channel)
        const last =
          !paused && supportsDelivery(providerId)
            ? active.findLast((turn) => turn.state !== 'canceled')
            : undefined

        return {
          channel,
          kind,
          ...(paused ? { paused } : {}),
          waiting: active.some((turn) => canFetch(turn, mongoNow)),
          ...(last && { delivery: { requestId: last.id, ...deliveryDates(last) } }),
          ...(track && conversationDelivery(grant, _id, current, mongoNow)),
        }
      }),
    }
  })
}
