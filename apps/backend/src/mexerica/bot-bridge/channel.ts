// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { randomUUID } from 'node:crypto'

import { agentConversations } from '@/lib/agent/db/shared'
import { withTransaction } from '@/lib/db'

import { externalBotProviderIds } from './providers'
import { cancelOpenReceipts } from './receipts'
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
import { DEFAULT_DOTS_HOURS } from './turn-deadline'
import { touch } from './turns'

import type { BridgeProvider } from './providers'
import type { Grant, Schedule, Scope } from './store'

export { list } from './channel-list'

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
    [
      {
        $set: {
          schedule: { $literal: hours },
          scheduleChangedAt: {
            $let: {
              vars: {
                previous: {
                  $ifNull: [
                    '$schedule',
                    { $cond: [{ $eq: ['$provider', 'dots'] }, DEFAULT_DOTS_HOURS, {}] },
                  ],
                },
              },
              in: {
                $cond: [
                  {
                    $and: [
                      { $eq: ['$$previous.from', hours.from] },
                      { $eq: ['$$previous.to', hours.to] },
                      { $eq: ['$$previous.timeZone', { $literal: hours.timeZone }] },
                    ],
                  },
                  '$scheduleChangedAt',
                  '$$NOW',
                ],
              },
            },
          },
        },
      },
    ],
  )

  if (!changed.matchedCount) throw unavailable()
}

export async function rotate(scope: Scope, id: string) {
  const bearer = key()

  await withTransaction(async (session) => {
    await member(scope, session)
    const won = await bridgeLinks().updateOne(
      { ...live(scope), _id: id, bearer: { $exists: true } },
      { $set: { bearer: hash(bearer) }, $unset: { 'grants.$[].lastCheckInAt': '' } },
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
  await withTransaction(async (session) => {
    await member(scope, session)
    await cancelOpenReceipts(scope, id, channel, session)
    await bridgeLinks().updateOne(
      { ...scope, _id: id },
      channel
        ? { $pull: { grants: { channel } } }
        : { $set: { revoked: true }, $unset: { bearer: '', invite: '', bell: '' } },
      { session },
    )
  })
}

export async function pause(scope: Scope, id: string, channel: string, paused: boolean) {
  const guard = await channelGuard(scope, channel)

  await withTransaction(async (session) => {
    await member(scope, session)
    await touch(guard, session)
    await cancelOpenReceipts(scope, id, channel, session)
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
        $unset: {
          'grants.$[grant].lastCheckInAt': '',
          ...(!paused && { 'grants.$[grant].paused': '' as const }),
        },
      },
      { session, arrayFilters: [{ 'grant.channel': channel }] },
    )

    if (!changed.matchedCount) throw unavailable()
  })
}
