// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { ObjectId } from 'mongodb'

import { agentConversations } from '@/lib/agent/db/shared'
import { isChannel } from '@/lib/agent/db/channels'
import { isBot } from '@/lib/agent/db/access'
import { appendTranscriptMessages } from '@/lib/agent/db/transcript'
import { db, withTransaction } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { teams, users } from '@/lib/identity/shared'

import { externalLinks, internal } from '../internal-audience'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { MessageMetadata } from '@/lib/agent/message-metadata'
import type { ClientSession, Filter } from 'mongodb'

export type Scope = { teamId: string; userId: string }
type Grant = { channel: string; epoch: string; kind: 'direct' | 'room'; paused?: true }
type Turn = {
  id: string
  request: string
  channel: string
  epoch: string
  text: string
  expiresAt: Date
  state: 'pending' | 'claimed' | 'answered' | 'canceled'
  answerHash?: string
}
type Link = Scope & {
  _id: string
  name: string
  account: string
  expiresAt: Date
  invite?: string
  bearer?: string
  revoked?: true
  grants: Grant[]
  turns: Turn[]
}
export const bridgeLinks = () => db().collection<Link>('mexerica_external_bot_bridge')
const unavailable = () =>
  new AppError(404, 'bridge_unavailable', 'Vínculo ou conversa indisponível.')
const conflict = () => new AppError(409, 'bridge_conflict', 'Pedido divergente ou limite atingido.')
const hash = (input: string) => createHash('sha256').update(input).digest('hex')
const key = () => randomBytes(32).toString('base64url')
const after = (minutes: number) => ({
  $dateAdd: { startDate: '$$NOW', unit: 'minute', amount: minutes },
})
const activeClock = { $gt: ['$expiresAt', '$$NOW'] }
const live = (scope: Scope) => ({
  ...scope,
  revoked: { $ne: true as const },
  $expr: activeClock,
})
const turnLimit = 40
const dueDeletion = (userId: string, session?: ClientSession) =>
  db()
    .collection<{ _id: string; dueAt: Date }>('account_deletion_requests')
    .findOne(
      {
        _id: userId,
        $expr: { $lte: ['$dueAt', '$$NOW'] },
        dueAt: { $type: 'date' },
      },
      { session, projection: { _id: 1 } },
    )
const turnActive = (id: string, epoch: string) => ({
  $anyElementTrue: [
    {
      $map: {
        input: '$turns',
        as: 'turn',
        in: {
          $and: [
            { $eq: ['$$turn.id', id] },
            { $eq: ['$$turn.epoch', epoch] },
            { $gt: ['$$turn.expiresAt', '$$NOW'] },
          ],
        },
      },
    },
  ],
})

async function member(scope: Scope, session?: ClientSession) {
  if (!ObjectId.isValid(scope.teamId) || !ObjectId.isValid(scope.userId)) throw unavailable()
  const userId = new ObjectId(scope.userId)
  const filter = {
    _id: new ObjectId(scope.teamId),
    deletedAt: { $exists: false },
    members: { $elemMatch: { userId, deletedAt: { $exists: false } } },
  }
  const team = session
    ? (await teams().updateOne(filter, { $inc: { externalBotBridgeFence: 1 } }, { session }))
        .matchedCount
    : await teams().findOne(filter, { projection: { _id: 1 } })
  const userFilter = { _id: userId, deletedAt: { $exists: false } }
  const user = session
    ? await users().findOneAndUpdate(
        userFilter,
        { $inc: { externalBotBridgeFence: 1 } },
        {
          session,
          projection: { _id: 1, name: 1 },
        },
      )
    : await users().findOne(userFilter, { projection: { _id: 1, name: 1 } })
  if (!team || !user || (await dueDeletion(scope.userId, session))) throw unavailable()
  return user.name
}

async function channelGuard(scope: Scope, channel: string): Promise<Filter<AgentConversation>> {
  const room = await agentConversations().findOne({ ...scope, sessionId: channel })
  const agents = room?.agentSessionIds ?? []
  if (agents.length > 12) throw unavailable()
  const links = await externalLinks([channel, ...agents])
  if (
    !room ||
    !isChannel(room) ||
    !internal(room, scope.teamId, links) ||
    room.generalAccess !== 'none' ||
    room.participantIds?.some((id) => id !== scope.userId)
  )
    throw unavailable()
  if (agents.length) {
    const roster = await agentConversations()
      .find({ ...scope, sessionId: { $in: agents } })
      .toArray()
    if (
      roster.length !== agents.length ||
      roster.some((bot) => !isBot(bot) || !internal(bot, scope.teamId, links))
    )
      throw unavailable()
  }
  return {
    ...scope,
    sessionId: channel,
    kind: 'channel',
    generalAccess: 'none',
    archivedAt: { $exists: false },
    external: { $exists: false },
    public: { $ne: true },
    webhookId: { $exists: false },
    'guestAgentIds.0': { $exists: false },
    agentSessionIds: room.agentSessionIds ?? { $exists: false },
    $or: [
      { participantIds: { $exists: false } },
      { participantIds: { $size: 0 } },
      { participantIds: { $not: { $elemMatch: { $ne: scope.userId } } } },
    ],
  }
}

function source(scope: Scope, id: string) {
  return bridgeLinks()
    .aggregate<Link & { mongoNow: Date }>([
      { $match: { ...live(scope), _id: id, bearer: { $exists: true } } },
      { $set: { mongoNow: '$$NOW' } },
    ])
    .next()
}

export async function list(scope: Scope) {
  await member(scope)
  const active = await bridgeLinks()
    .find(
      { ...live(scope), bearer: { $exists: true } },
      {
        projection: { name: 1, account: 1, grants: 1 },
      },
    )
    .limit(12)
    .toArray()
  return active.map(({ _id, name, account, grants }) => ({
    id: _id,
    name,
    account,
    provider: 'Grok Bot',
    activation: 'manual',
    conversations: grants.map(({ channel, kind, paused }) => ({
      channel,
      kind,
      ...(paused ? { paused } : {}),
    })),
  }))
}
const named = (value: string) => value.replace(/[\u0000-\u001f\u007f]/gu, '').trim()
const channelText = (value: string) => value.replace(/[\\`*_[\]<>!~|]/gu, '\\$&')

export async function invite(scope: Scope, name: string, account: string) {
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
      [{ $unset: 'invite' }, { $set: { bearer: hash(bearer), expiresAt: after(24 * 60) } }],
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
      { $set: { revoked: true }, $unset: { bearer: '', invite: '' } },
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

async function touch(guard: Filter<AgentConversation>, session: ClientSession) {
  const result = await agentConversations().updateOne(
    guard,
    {
      $inc: { externalBotBridgeFence: 1 },
    },
    { session },
  )
  if (!result.matchedCount) throw unavailable()
}

function append(
  scope: Scope,
  grant: Grant,
  messageId: string,
  text: string,
  metadata: MessageMetadata,
  guard: Filter<AgentConversation>,
  beforeAppend: (session: ClientSession) => Promise<void>,
  afterAppend?: (session: ClientSession) => Promise<void>,
) {
  return appendTranscriptMessages(
    {
      ...scope,
      sessionId: grant.channel,
      title: '',
      firstMessage: '',
      preserveTitle: true,
      messages: [{ id: messageId, role: 'user', parts: [{ type: 'text', text }], metadata }],
    },
    guard,
    beforeAppend,
    afterAppend,
  )
}

export async function ask(
  scope: Scope,
  id: string,
  channel: string,
  request: string,
  text: string,
) {
  const [name, guard, binding] = await Promise.all([
    member(scope),
    channelGuard(scope, channel),
    source(scope, id),
  ])
  const grant = binding?.grants.find((item) => item.channel === channel && !item.paused)
  if (!grant || !binding) throw unavailable()
  const previous = binding.turns.find(
    (turn) => turn.channel === channel && turn.request === request,
  )
  if (previous) {
    if (
      previous.epoch !== grant.epoch ||
      previous.text !== text ||
      previous.expiresAt <= binding.mongoNow
    )
      throw conflict()
    return { id: previous.id }
  }
  const turn: Omit<Turn, 'expiresAt'> = {
    id: randomUUID(),
    request,
    channel,
    epoch: grant.epoch,
    text,
    state: 'pending',
  }
  const result = await append(
    scope,
    grant,
    `bridge-request-${turn.id}`,
    `@${binding.name} · Grok Bot\n${channelText(text)}`,
    {
      version: 1,
      source: 'nuphos',
      sender: { type: 'user', id: scope.userId, displayName: name },
      sentAt: new Date().toISOString(),
    },
    guard,
    async (session) => {
      await member(scope, session)
      const changed = await bridgeLinks().updateOne(
        {
          ...live(scope),
          _id: id,
          'grants.epoch': grant.epoch,
          [`turns.${String(turnLimit - 1)}`]: { $exists: false },
          turns: { $not: { $elemMatch: { request, channel } } },
        },
        [
          {
            $set: {
              turns: {
                $concatArrays: [
                  '$turns',
                  [{ $mergeObjects: [{ $literal: turn }, { expiresAt: after(30) }] }],
                ],
              },
            },
          },
        ],
        { session },
      )
      if (!changed.matchedCount) throw conflict()
    },
  ).catch(async (error: unknown) => {
    if (!(error instanceof AppError) || error.code !== 'bridge_conflict') throw error
    await channelGuard(scope, channel)
    const current = await source(scope, id)
    const stored = current?.turns.find(
      (item) => item.request === request && item.channel === channel,
    )
    if (
      current?.grants.some((item) => item.epoch === grant.epoch) &&
      stored?.epoch === grant.epoch &&
      stored.text === text &&
      stored.expiresAt > current.mongoNow
    )
      return stored
    throw error
  })
  if (!result) throw unavailable()
  return { id: 'id' in result ? result.id : turn.id }
}

export async function connector(
  secret: string,
  room: string | undefined,
  allowed: readonly Scope[],
) {
  if (!allowed.length) return
  const binding = await bridgeLinks().findOne({
    $or: [...allowed],
    bearer: hash(secret),
    revoked: { $ne: true },
    $expr: activeClock,
  })
  if (!binding) return
  const scope = { teamId: binding.teamId, userId: binding.userId }
  await member(scope)
  const grant = binding.grants.find(
    (item) =>
      !item.paused &&
      (room ? item.kind === 'room' && item.channel === room : item.kind === 'direct'),
  )
  if (!grant) return room ? undefined : { pull: () => null, reply: () => 'rejected' }
  const filter = () => ({
    ...live(scope),
    _id: binding._id,
    bearer: binding.bearer,
    'grants.epoch': grant.epoch,
  })
  const validTurn = (id: string) => ({
    ...filter(),
    $expr: { $and: [activeClock, turnActive(id, grant.epoch)] },
  })
  return {
    async pull() {
      const guard = await channelGuard(scope, grant.channel)
      let job: Turn | undefined
      await withTransaction(async (session) => {
        job = undefined
        await member(scope, session)
        await touch(guard, session)
        const current = await bridgeLinks()
          .aggregate<Link & { mongoNow: Date }>(
            [{ $match: filter() }, { $set: { mongoNow: '$$NOW' } }],
            { session },
          )
          .next()
        if (!current) return
        const turn = current.turns.find(
          (item) =>
            item.epoch === grant.epoch &&
            item.state === 'pending' &&
            item.expiresAt > current.mongoNow,
        )
        if (!turn) return
        const claimed = await bridgeLinks().updateOne(
          {
            ...validTurn(turn.id),
            turns: {
              $elemMatch: { id: turn.id, state: 'pending' },
            },
          },
          { $set: { 'turns.$[target].state': 'claimed' } },
          {
            session,
            arrayFilters: [
              { 'target.id': turn.id, 'target.epoch': grant.epoch, 'target.state': 'pending' },
            ],
          },
        )
        if (claimed.matchedCount) job = turn
      })
      const opened = job as Turn | undefined
      if (!opened || !(await bridgeLinks().findOne(validTurn(opened.id)))) return null
      await member(scope)
      return { id: opened.id, question: opened.text }
    },
    async reply(id: string, text: string) {
      const guard = await channelGuard(scope, grant.channel)
      const digest = hash(text)
      const current = await bridgeLinks().findOne(validTurn(id))
      const turn = current?.turns.find((item) => item.id === id && item.epoch === grant.epoch)
      if (turn?.state === 'answered') return turn.answerHash === digest ? 'duplicate' : 'conflict'
      if (!turn || turn.state !== 'claimed') return 'rejected'
      try {
        const result = await append(
          scope,
          grant,
          `bridge-reply-${turn.id}`,
          channelText(text),
          {
            version: 1,
            source: 'agent.thread',
            sender: {
              type: 'agent',
              id: binding._id,
              displayName: `${binding.name} · Grok Bot · ${binding.account}`,
            },
            sentAt: new Date().toISOString(),
            replyTo: {
              id: `bridge-request-${turn.id}`,
              authorName: 'Mexerica',
              text: channelText(turn.text),
            },
          },
          guard,
          async (session) => {
            if (await dueDeletion(scope.userId, session)) throw unavailable()
            await member(scope, session)
            const changed = await bridgeLinks().updateOne(
              {
                ...validTurn(id),
                turns: {
                  $elemMatch: {
                    id,
                    epoch: grant.epoch,
                    state: 'claimed',
                  },
                },
              },
              {
                $set: { 'turns.$[target].state': 'answered', 'turns.$[target].answerHash': digest },
              },
              {
                session,
                arrayFilters: [
                  { 'target.id': id, 'target.epoch': grant.epoch, 'target.state': 'claimed' },
                ],
              },
            )
            if (!changed.matchedCount) throw conflict()
          },
          async (session) => {
            if (!(await bridgeLinks().findOne(validTurn(id), { session, projection: { _id: 1 } })))
              throw conflict()
          },
        )
        return result ? 'applied' : 'rejected'
      } catch (error) {
        if (!(error instanceof AppError) || error.status !== 409) throw error
        const fresh = (await bridgeLinks().findOne(validTurn(id)))?.turns.find(
          (item) => item.id === id && item.epoch === grant.epoch,
        )
        if (fresh?.state !== 'answered') return 'rejected'
        return fresh.answerHash === digest ? 'duplicate' : 'conflict'
      }
    },
  }
}
