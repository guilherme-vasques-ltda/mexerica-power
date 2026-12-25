/* eslint-disable max-lines -- one access calculation shared by tools and routes */
// One calculation of which Linear accounts a turn may use for one verb, shared by the routes'
// future tools and tests. Order: switch on, requester owns the account (or may use the team
// workspace) and is still a member, a live Bot of theirs is acting, the account is active, the
// verb is allowed for that Bot, and the conversation is an allowed audience. The token is opened
// only inside withLinearAccount and never returned.
import { ObjectId } from 'mongodb'

import { agentConversations } from '@/lib/agent/db'
import { ACCESS_PROJECTION, isParticipant, readsConversation } from '@/lib/agent/db/access'
import { credentialSource } from '@/lib/agent/db/credential-source'
import { isLiveBotOf } from '@/lib/agent/db/read-state'
import { canUseBinding } from '@/lib/byos/access'
import {
  getAccessToken,
  invalidateAccessToken,
  LinearOAuthNotConfigured,
  LinearReconnectRequired,
} from '@/lib/byos/linear'
import { LinearApiError as OriginLinearApiError } from '@/lib/byos/linear-http'
import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity'
import { personalOwnToken } from '@/lib/personal-credentials'
import { personalCredentials, teamByosBindings } from '@/models'

import { teamMembers } from '../composio-departure-marks'
import { directChat, directChatDefaults } from '../google-calendar/direct-chat'
import { currentEntry } from '../official-mcp/membership'
import { effectiveCredentialAccess } from '../personal-owner-access'

import { LinearApiError } from './api'
import { linearEnabled } from './availability'
import {
  DEFAULT_BOT,
  failed,
  newBotsDefault,
  notFound,
  rateLimited,
  reconnect,
} from './connections'
import { sealAvailable, openKey } from './seal'
import { linearGrants, linearKeys, ready, tokenContext } from './store'
import { LINEAR_VERBS } from './types'

import type { LinearSecret } from './seal'
import type { LinearSource, LinearVerb } from './types'
import type { DirectChatConversation, DirectChatDeps } from '../google-calendar/direct-chat'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'
import type { NuphosTeamRole } from '@/lib/identity'
import type { LinearWorkspaceBinding } from '@/models'

export type LinearConversation = DirectChatConversation & {
  parentSessionId?: string
  credentialAccess?: unknown
  generalAccess?: 'none' | 'view' | 'reply'
  watcherIds?: string[]
  guestAgentIds?: string[]
  botToBot?: true
  meeting?: unknown
}

export type LinearAccessDeps = {
  directChat?: Partial<DirectChatDeps>
  conversation?: (ctx: PreviewToolContext) => Promise<LinearConversation | null>
  membership?: (teamId: string, userId: string) => Promise<number | null>
  teamRole?: (teamId: string, userId: string) => Promise<NuphosTeamRole | null | undefined>
}

export type LinearAccountHandle =
  | { source: 'key'; connectionId: ObjectId; envelope: LinearSecret; userId: string }
  | { source: 'oauth'; credentialId: ObjectId; userId: string }
  | { source: 'workspace'; teamId: ObjectId; binding: LinearWorkspaceBinding }

export type LinearAccessAccount = {
  id: string
  source: LinearSource
  name: string
  linearUser: string | null
  organizationId: string | null
  organization: { name: string; urlKey: string | null } | null
  /** Internal; opens the token on demand. Never send to the app or log. */
  handle: LinearAccountHandle
  /** The team's, while an account of the person's own waits to be reconnected: never picked alone. */
  ownAway?: true
}

const conversationProjection = {
  ...ACCESS_PROJECTION,
  sessionId: 1,
  archivedAt: 1,
  parentSessionId: 1,
  credentialAccess: 1,
  group: 1,
  externalBotPrivateRoom: 1,
  externalBotDirectLink: 1,
  agentSessionIds: 1,
  guestAgentIds: 1,
  watcherIds: 1,
  botToBot: 1,
  meeting: 1,
  projectBotOf: 1,
  projectBotId: 1,
}

export async function loadLinearConversation(
  teamId: string,
  sessionId: string,
): Promise<LinearConversation | null> {
  const chat = await agentConversations().findOne(
    { sessionId, teamId },
    { projection: conversationProjection },
  )

  return (chat as LinearConversation | null) ?? null
}

async function defaultConversation(ctx: PreviewToolContext): Promise<LinearConversation | null> {
  return loadLinearConversation(ctx.teamId, ctx.sessionId)
}

async function activeTeamRoles(teamId: string): Promise<Map<string, NuphosTeamRole> | null> {
  const doc = await teamMembers(teamId)

  if (!doc || doc.deletedAt) return null
  const roles = new Map<string, NuphosTeamRole>()

  for (const member of doc.members) {
    if (member.deletedAt) continue
    roles.set(member.userId.toHexString(), member.role ?? 'VIEWER')
  }

  return roles
}

/** The Bot of the requester acting in this conversation: itself, its ancestor, or its channel Bot. */
async function actingBotId(
  chat: LinearConversation,
  ctx: PreviewToolContext,
): Promise<string | null> {
  if (isLiveBotOf(chat, ctx.userId, ctx.teamId)) return chat.sessionId
  const source = (await credentialSource({
    sessionId: chat.sessionId,
    userId: chat.userId,
    teamId: chat.teamId,
    parentSessionId: chat.parentSessionId,
  })) as LinearConversation | null

  if (source !== chat && isLiveBotOf(source, ctx.userId, ctx.teamId)) return source.sessionId
  if (chat.kind !== 'channel' || !(chat.agentSessionIds?.length ?? 0)) return null
  const bots = await agentConversations()
    .find(
      { sessionId: { $in: chat.agentSessionIds ?? [] }, teamId: ctx.teamId },
      { projection: { sessionId: 1, userId: 1, teamId: 1, kind: 1, avatar: 1, archivedAt: 1 } },
    )
    .toArray()
  const mine = bots.filter((bot) => isLiveBotOf(bot, ctx.userId, ctx.teamId))

  return mine.length === 1 ? mine[0]!.sessionId : null
}

/**
 * Every reader of the conversation with their team role. Anything that could have a reader this
 * server cannot enumerate (external chats, guest Bots, live calls) refuses the whole conversation.
 */
async function readersOf(
  chat: LinearConversation,
  teamId: string,
  roles: Map<string, NuphosTeamRole>,
): Promise<Map<string, NuphosTeamRole> | null> {
  if (
    chat.external ||
    chat.externalBotPrivateRoom ||
    chat.externalBotDirectLink ||
    chat.botToBot ||
    chat.meeting ||
    (chat.guestAgentIds?.length ?? 0) > 0
  ) {
    return null
  }
  const readers = new Map<string, NuphosTeamRole>()
  const addActive = (userId: string): boolean => {
    const role = roles.get(userId)

    if (!role) return false
    readers.set(userId, role)

    return true
  }

  if (!addActive(chat.userId)) return null
  for (const participant of chat.participantIds ?? []) {
    if (!addActive(participant)) return null
  }
  for (const botId of chat.agentSessionIds ?? []) {
    const bot = await agentConversations().findOne(
      { sessionId: botId, teamId },
      { projection: { userId: 1 } },
    )

    if (!bot || !addActive(bot.userId)) return null
  }
  const accessFields = { ...chat, avatar: chat.avatar ?? undefined }

  for (const [memberId, role] of roles) {
    if (
      memberId === chat.userId ||
      isParticipant(chat, memberId) ||
      readsConversation(accessFields, memberId)
    )
      readers.set(memberId, role)
  }

  return readers.size > 0 ? readers : null
}

const failureOf = (error: unknown): { status: number; retryAfter: number | null } | null => {
  if (error instanceof LinearApiError) return { status: error.status, retryAfter: error.retryAfter }
  if (error instanceof OriginLinearApiError) return { status: error.status, retryAfter: null }

  return null
}

const planLimit = () =>
  new AppError(409, 'linear_plan_limit', 'This action reached the Linear plan limit')

const conflict = () => new AppError(409, 'linear_conflict', 'Linear already has an item like this')

const uncertainFailed = () =>
  new AppError(502, 'linear_failed', 'Linear did not answer', { uncertain: true })

const isPlanLimit = (error: unknown): boolean =>
  (error instanceof LinearApiError && error.planLimit) ||
  (error instanceof OriginLinearApiError &&
    /plan|limit|upgrade|paid|seat|quota/iu.test(error.message) &&
    !/rate.?limit/iu.test(error.message))

const translate = (error: unknown): AppError => {
  if (error instanceof AppError) return error
  if (error instanceof LinearApiError && error.alreadyExists) return conflict()
  if (isPlanLimit(error)) return planLimit()
  if (error instanceof LinearApiError && error.notFound) return notFound()
  const failure = failureOf(error)

  if (!failure) return failed()
  if (failure.status === 401) return reconnect()
  if (failure.status === 429) return rateLimited(failure.retryAfter)
  if (failure.status === 404) return notFound()
  if (failure.status >= 500) return uncertainFailed()

  return failed()
}

async function runWithToken<T>(
  work: (token: string) => Promise<T>,
  token: string,
  onUnauthorized: () => void | Promise<void>,
): Promise<T> {
  try {
    return await work(token)
  } catch (error) {
    if (error instanceof AppError) throw error
    const failure = failureOf(error)

    if (error instanceof LinearApiError && error.alreadyExists) throw conflict()
    if (isPlanLimit(error)) throw planLimit()
    if (error instanceof LinearApiError && error.notFound) throw notFound()
    if (failure?.status === 401) {
      await onUnauthorized()
      throw reconnect()
    }
    if (failure?.status === 429) throw rateLimited(failure.retryAfter)
    if (failure?.status === 404) throw notFound()
    if (failure && failure.status >= 500) throw uncertainFailed()
    throw failed()
  }
}

/** Opens the account's token only for this call, translating Linear's answers into the contract. */
export async function withLinearAccount<T>(
  account: LinearAccessAccount,
  work: (token: string) => Promise<T>,
): Promise<T> {
  const handle = account.handle

  if (handle.source === 'key') {
    let token: string

    try {
      token = openKey(handle.envelope, tokenContext({ _id: handle.connectionId }))
    } catch (error) {
      throw translate(error)
    }

    return runWithToken(work, token, async () => {
      await linearKeys().updateOne(
        { _id: handle.connectionId },
        { $set: { status: 'reconnect', updatedAt: new Date() } },
      )
    })
  }
  if (handle.source === 'oauth') {
    let token: string | null

    try {
      token =
        (await personalOwnToken(handle.userId, 'linear', handle.credentialId.toHexString()))
          ?.token ?? null
    } catch (error) {
      if (error instanceof AppError && error.code === 'personal_credential_account_not_found')
        throw notFound()
      throw translate(error)
    }
    if (!token) throw reconnect()

    return runWithToken(work, token, async () => {
      await personalCredentials().updateOne(
        { _id: handle.credentialId },
        { $set: { reconnectRequiredAt: new Date(), updatedAt: new Date() } },
      )
    })
  }
  let token: string

  try {
    token = await getAccessToken(handle.teamId, handle.binding)
  } catch (error) {
    if (error instanceof LinearReconnectRequired) throw reconnect()
    if (error instanceof LinearOAuthNotConfigured)
      throw new AppError(503, 'linear_unavailable', 'Linear is not configured on this server')
    throw translate(error)
  }

  return runWithToken(work, token, () => {
    invalidateAccessToken(handle.teamId, handle.binding.id)
  })
}

/**
 * Whether usableLinearAccounts could return anything: one read per source it lists accounts from,
 * each with only its owner filter, so every row it may use is seen here too. It never allows an
 * account. When a read fails the answer is yes, and the full calculation decides as always.
 */
export async function mayHaveLinearAccount({
  teamId,
  userId,
}: Pick<PreviewToolContext, 'teamId' | 'userId'>): Promise<boolean> {
  const projection = { _id: 1 }

  try {
    const found = await Promise.all([
      linearKeys().findOne({ teamId, userId }, { projection }),
      personalCredentials().findOne({ userId, provider: 'linear' }, { projection }),
      ObjectId.isValid(teamId)
        ? teamByosBindings().findOne(
            { _id: new ObjectId(teamId), 'linearWorkspaces.0': { $exists: true } },
            { projection },
          )
        : null,
    ])

    return found.some((row) => row !== null)
  } catch {
    return true
  }
}

/**
 * Every Linear account this turn may use for `verb`, in the agreed order. The token is never opened
 * here: each account carries a handle that withLinearAccount opens only for its call.
 */
export async function usableLinearAccounts(
  ctx: PreviewToolContext,
  verb: LinearVerb,
  deps: LinearAccessDeps = {},
): Promise<LinearAccessAccount[]> {
  if (!linearEnabled() || !LINEAR_VERBS.includes(verb)) return []
  const membership = await (deps.membership ?? currentEntry)(ctx.teamId, ctx.userId)

  if (membership === null) return []
  const chatOf: (ctx: PreviewToolContext) => Promise<LinearConversation | null> =
    deps.conversation ??
    (deps.directChat?.conversation
      ? async (c) => await deps.directChat!.conversation!(c)
      : defaultConversation)
  const directDeps: DirectChatDeps = {
    conversation: async (c) => await chatOf(c),
    humanTurn: deps.directChat?.humanTurn ?? directChatDefaults().humanTurn,
    chatTurn: deps.directChat?.chatTurn ?? directChatDefaults().chatTurn,
    member: deps.directChat?.member ?? directChatDefaults().member,
  }
  const direct = await directChat(ctx, directDeps)
  const personalBotId = 'botId' in direct ? direct.botId : null
  // A Bot that was a project's own uses only what the person chose for it by name.
  const needsChoice = 'botId' in direct && direct.project === 'former'
  const chat = await chatOf(ctx)

  if (!chat) return []
  const roles = await activeTeamRoles(ctx.teamId)

  if (!roles) return []
  const requesterRole =
    (await deps.teamRole?.(ctx.teamId, ctx.userId)) ?? roles.get(ctx.userId) ?? undefined
  let selection: Awaited<ReturnType<typeof effectiveCredentialAccess>>

  try {
    selection = await effectiveCredentialAccess({
      sessionId: chat.sessionId,
      userId: chat.userId,
      teamId: chat.teamId,
      parentSessionId: chat.parentSessionId,
      credentialAccess: chat.credentialAccess as never,
    })
  } catch {
    return []
  }
  const personalSelected =
    selection?.teamIdentity?.includes('linear') !== true &&
    (selection?.personalCredentialIds == null || selection.personalCredentialIds.includes('linear'))
  const workspaceBot = await actingBotId(chat, ctx)
  const readers = workspaceBot ? await readersOf(chat, ctx.teamId, roles) : null
  const grants = await linearGrants().find({ teamId: ctx.teamId, userId: ctx.userId }).toArray()
  const allows = (account: string, botId: string, byName = false): boolean => {
    const mine = grants.filter((row) => row.account === account)
    const own = mine.find((row) => row.botId === botId)

    if (byName && !own) return false
    const verbs =
      own?.verbs ?? mine.find((row) => row.botId === DEFAULT_BOT)?.verbs ?? newBotsDefault()

    return verbs.includes(verb)
  }

  await ready()
  const accounts: LinearAccessAccount[] = []
  let ownAway = false

  if (personalBotId && personalSelected && sealAvailable()) {
    const keys = await linearKeys()
      .find({ teamId: ctx.teamId, userId: ctx.userId, membership })
      .sort({ createdAt: 1, _id: 1 })
      .toArray()

    for (const row of keys) {
      const account = `key:${row._id.toHexString()}`

      if (!allows(account, personalBotId, needsChoice)) continue
      if (row.status !== 'active') {
        ownAway = true
        continue
      }
      accounts.push({
        id: account,
        source: 'key',
        name: row.name,
        linearUser: row.linearName || null,
        organizationId: row.organizationId,
        organization: { name: row.organizationName, urlKey: row.organizationUrlKey },
        handle: {
          source: 'key',
          connectionId: row._id,
          envelope: row.token,
          userId: ctx.userId,
        },
      })
    }
    const oauth = await personalCredentials()
      .find({ userId: ctx.userId, provider: 'linear' })
      .sort({ createdAt: 1, _id: 1 })
      .toArray()

    for (const credential of oauth) {
      if (credential.teamId && credential.teamId !== ctx.teamId) continue
      const account = `oauth:${credential._id.toHexString()}`

      if (!allows(account, personalBotId, needsChoice)) continue
      if (credential.reconnectRequiredAt || !credential.encryptedAccessToken) {
        ownAway = true
        continue
      }
      accounts.push({
        id: account,
        source: 'oauth',
        name: credential.workspaceName ?? 'Linear',
        linearUser: credential.login || null,
        organizationId: credential.workspaceId ?? null,
        organization: credential.workspaceName
          ? { name: credential.workspaceName, urlKey: null }
          : null,
        handle: {
          source: 'oauth',
          credentialId: credential._id,
          userId: ctx.userId,
        },
      })
    }
  }
  if (workspaceBot && readers) {
    if (!ObjectId.isValid(ctx.teamId)) return accounts
    const doc = await teamByosBindings().findOne(
      { _id: new ObjectId(ctx.teamId) },
      { projection: { linearWorkspaces: 1 } },
    )
    const bindings = (doc?.linearWorkspaces ?? [])
      .filter((binding) => selection?.linearWorkspaceIds?.includes(binding.id.toHexString()))
      .filter((binding) => canUseBinding(binding.access, ctx.userId, requesterRole))
      .filter((binding) =>
        [...readers].every(([readerId, role]) => canUseBinding(binding.access, readerId, role)),
      )
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())

    for (const binding of bindings) {
      const account = `workspace:${binding.id.toHexString()}`

      if (!allows(account, workspaceBot)) continue
      accounts.push({
        id: account,
        source: 'workspace',
        name: binding.label,
        linearUser: binding.accountName ?? null,
        organizationId: binding.workspaceId,
        organization: {
          name: binding.workspaceName,
          urlKey: binding.organizationUrlKey ?? null,
        },
        handle: { source: 'workspace', teamId: new ObjectId(ctx.teamId), binding },
        ...(ownAway ? { ownAway } : {}),
      })
    }
  }

  return accounts
}
