// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { randomUUID } from 'node:crypto'

import { agentConversations } from '@/lib/agent/db/shared'
import { withTransaction } from '@/lib/db'

import {
  after,
  bridgeLinks,
  channelGuard,
  conflict,
  hash,
  key,
  linkLife,
  live,
  member,
  unavailable,
} from './store'
import { agentView } from './agents'
import { bellView } from './bell'
import {
  externalBotProviderIds,
  externalBotProviders,
  linkProvider,
  supportsDelivery,
} from './providers'
import { canFetch } from './turn-deadline'
import { touch } from './turns'

import type { BridgeProvider } from './providers'

import type { Grant, Link, Schedule, Scope } from './store'

export async function list(scope: Scope) {
  await member(scope)
  const active = await bridgeLinks()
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
        },
      },
      { $set: { mongoNow: '$$NOW' } },
    ])
    .toArray()

  return active.map((link) => {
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
      ...(providerId === 'capy' || providerId === 'devin' ? { agent: agentView(link) } : {}),
      seenAt: seenAt?.toISOString() ?? null,
      expiresAt: expiresAt.toISOString(),
      conversations: grants.map(({ channel, epoch, kind, paused }) => {
        const active = turns.filter(
          (turn) => turn.channel === channel && turn.epoch === epoch && turn.expiresAt > mongoNow,
        )
        const last =
          !paused && supportsDelivery(providerId)
            ? active.findLast((turn) => turn.state !== 'canceled')
            : undefined

        return {
          channel,
          kind,
          ...(paused ? { paused } : {}),
          waiting: active.some((turn) => canFetch(turn, mongoNow)),
          ...(last && {
            delivery: {
              requestId: last.id,
              ...(last.noticeAcceptedAt && {
                noticeAcceptedAt: last.noticeAcceptedAt.toISOString(),
              }),
              ...(last.fetchedAt && { fetchedAt: last.fetchedAt.toISOString() }),
              ...(last.answeredAt && { answeredAt: last.answeredAt.toISOString() }),
            },
          }),
        }
      }),
    }
  })
}
function named(value: string) {
  let label = ''

  for (const char of value) {
    const code = char.charCodeAt(0)

    if (code >= 32 && code !== 127) label += char
  }

  return label.trim()
}

export async function invite(
  scope: Scope,
  name: string,
  account: string,
  provider: BridgeProvider = 'grok',
) {
  const code = key()
  const id = randomUUID()

  await withTransaction(async (session) => {
    await member(scope, session)
    if ((await bridgeLinks().countDocuments(live(scope), { session, limit: 12 })) >= 12)
      throw conflict()
    await bridgeLinks().updateOne(
      { _id: id },
      [
        {
          $set: {
            ...scope,
            name: { $literal: named(name) },
            account: { $literal: named(account) },
            provider: { $literal: provider },
            invite: hash(code),
            grants: [],
            turns: [],
            expiresAt: after(10),
          },
        },
      ],
      { upsert: true, session },
    )
  })

  return { id, code }
}

export async function enroll(scope: Scope, id: string, code: string) {
  const bearer = key()

  await withTransaction(async (session) => {
    await member(scope, session)
    const won = await bridgeLinks().updateOne(
      { ...live(scope), _id: id, invite: hash(code) },
      [{ $unset: 'invite' }, { $set: { bearer: hash(bearer), expiresAt: linkLife() } }],
      { session },
    )

    if (!won.matchedCount) throw unavailable()
  })

  return { credential: bearer }
}

/** A new secret for a connected link: the old address and header stop working at once. */
/** When a Bot that comes by on its own was asked to check in; the Bot keeps the schedule. */
export async function schedule(scope: Scope, id: string, hours: Schedule) {
  await member(scope)
  const changed = await bridgeLinks().updateOne(
    {
      ...live(scope),
      _id: id,
      bearer: { $exists: true },
      provider: { $in: externalBotProviderIds('poll') },
    },
    { $set: { schedule: hours } },
  )

  if (!changed.matchedCount) throw unavailable()
}

export async function rotate(scope: Scope, id: string) {
  const bearer = key()

  await withTransaction(async (session) => {
    await member(scope, session)
    const won = await bridgeLinks().updateOne(
      { ...live(scope), _id: id, bearer: { $exists: true } },
      { $set: { bearer: hash(bearer) } },
      { session },
    )

    if (!won.matchedCount) throw unavailable()
  })

  return { credential: bearer }
}

export async function attach(scope: Scope, id: string, channel: string, kind: Grant['kind']) {
  const guard = await channelGuard(scope, channel)

  await withTransaction(async (session) => {
    await member(scope, session)
    if (kind === 'direct') {
      const marked = await agentConversations().updateOne(
        {
          ...guard,
          'agentSessionIds.0': { $exists: false },
          externalBotDirectLink: { $exists: false },
        },
        { $set: { externalBotDirectLink: id } },
        { session },
      )

      if (!marked.matchedCount) throw conflict()
    } else {
      const marked = await agentConversations().updateOne(
        {
          ...guard,
          externalBotDirectLink: { $exists: false },
        },
        { $set: { externalBotPrivateRoom: true }, $inc: { externalBotBridgeFence: 1 } },
        { session },
      )

      if (!marked.matchedCount) throw conflict()
    }
    const filter =
      kind === 'direct'
        ? { $nor: [{ 'grants.channel': channel }, { 'grants.kind': 'direct' }] }
        : { 'grants.channel': { $ne: channel } }
    const changed = await bridgeLinks().updateOne(
      {
        ...live(scope),
        _id: id,
        bearer: { $exists: true },
        ...filter,
        'grants.7': { $exists: false },
      },
      { $push: { grants: { channel, epoch: randomUUID(), kind } } },
      { session },
    )

    if (!changed.matchedCount) throw conflict()
  })
}

export async function revoke(scope: Scope, id: string, channel?: string) {
  await member(scope)
  if (!channel) {
    await bridgeLinks().updateOne(
      { ...scope, _id: id },
      { $set: { revoked: true }, $unset: { bearer: '', invite: '', bell: '' } },
    )

    return
  }
  await bridgeLinks().updateOne({ ...scope, _id: id }, { $pull: { grants: { channel } } })
}

export async function pause(scope: Scope, id: string, channel: string, paused: boolean) {
  const guard = await channelGuard(scope, channel)

  await withTransaction(async (session) => {
    await member(scope, session)
    await touch(guard, session)
    const changed = await bridgeLinks().updateOne(
      {
        ...live(scope),
        _id: id,
        'grants.channel': channel,
        bearer: { $exists: true },
      },
      {
        $set: {
          'grants.$[grant].epoch': randomUUID(),
          ...(paused ? { 'grants.$[grant].paused': true as const } : {}),
        },
        ...(!paused ? { $unset: { 'grants.$[grant].paused': '' } } : {}),
      },
      { session, arrayFilters: [{ 'grant.channel': channel }] },
    )

    if (!changed.matchedCount) throw unavailable()
  })
}
