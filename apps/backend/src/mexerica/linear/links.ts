/* eslint-disable max-lines -- Link storage, native session resources, idempotent operations and wipe share one small collection. */
// Link and operation records for the native Linear tools (MEP-1328/1329). The stored session
// resource keeps the origin format (provider, organization id, issue UUID), separate from the
// credential that happened to resolve it.
import { createHash, randomUUID } from 'node:crypto'

import { ObjectId } from 'mongodb'

import { getConversationBySessionId } from '@/lib/agent/db'
import { storeResource } from '@/lib/agent/db/resource-links'
import { AppError } from '@/lib/errors'
import { personalCredentials } from '@/models'
import { WEB_APP_URL } from '@/mexerica/product-urls'

import { linearEnabled } from './availability'
import { linearItemLinks, linearToolUsage, ready } from './store'

import type { LinearAccessAccount } from './access'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'
import type { SessionResource } from '@/lib/agent/session-resources'
import type { AgentConversation } from '@/lib/agent/db'
import type { LinearItemLink } from './store'

/** Erases Linear links and temporary usage counters for a team or a person. */
export async function eraseLinearLinks(filter: {
  teamId?: string
  userId?: string
}): Promise<void> {
  await Promise.all([linearItemLinks().deleteMany(filter), linearToolUsage().deleteMany(filter)])
}

const OPERATION_TTL_MS = 24 * 60 * 60 * 1000
const OPERATION_LEASE_MS = 15_000
const OPERATION_WAIT_MS = 2_000
const OPERATION_POLL_MS = 20

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

async function waitForOperationDone(
  id: ObjectId,
  deadline: number,
): Promise<LinearItemLink | null> {
  while (Date.now() < deadline) {
    await sleep(OPERATION_POLL_MS)
    const doc = await linearItemLinks().findOne({ _id: id, kind: 'operation' })

    if (doc?.state === 'done') return doc
    if (!doc) return null
  }

  return null
}

export function stableArgsHash(value: unknown): string {
  const sort = (input: unknown): unknown => {
    if (Array.isArray(input)) return input.map(sort)
    if (input && typeof input === 'object') {
      return Object.fromEntries(
        Object.entries(input as Record<string, unknown>)
          .filter(([, item]) => item !== undefined)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([key, item]) => [key, sort(item)]),
      )
    }

    return input
  }

  return createHash('sha256')
    .update(JSON.stringify(sort(value)))
    .digest('hex')
    .slice(0, 32)
}

export type OpenOperation = {
  record: LinearItemLink
  cached: boolean
  result?: unknown
  partial?: Record<string, unknown>
}

/** Finds or opens the operation for (account, target, operation, call number in this turn). */
export async function openLinearOperation(input: {
  ctx: PreviewToolContext
  account: LinearAccessAccount
  operation: string
  target: string
  argsHash: string
  now?: number
}): Promise<OpenOperation> {
  await ready()
  const { ctx, account, operation, target, argsHash } = input
  const turnKey = ctx.turnKey ?? ctx.sessionId
  const opKey = `${account.id}:${operation}:${target}`
  const now = input.now ?? Date.now()
  const owner = randomUUID()
  const deadline = Date.now() + OPERATION_WAIT_MS
  const find = () =>
    linearItemLinks().findOne({
      teamId: ctx.teamId,
      kind: 'operation',
      opKey,
      turnKey,
      argsHash,
    })

  for (let attempt = 0; attempt < 8; attempt++) {
    const existing = await find()

    if (existing) {
      if (existing.state === 'done')
        return { record: existing, cached: true, result: existing.result }
      const activeLease =
        existing.owner && existing.leaseUntil && existing.leaseUntil.getTime() > now

      if (activeLease) {
        const finished = await waitForOperationDone(existing._id, deadline)

        if (finished) return { record: finished, cached: true, result: finished.result }
        throw new AppError(
          409,
          'linear_busy',
          'Linear is still processing this same change; try again in a moment.',
        )
      }
      const claimed = await linearItemLinks().findOneAndUpdate(
        {
          _id: existing._id,
          kind: 'operation',
          state: { $ne: 'done' },
          $or: [
            { owner: { $exists: false } },
            { leaseUntil: { $exists: false } },
            { leaseUntil: { $lte: new Date(now) } },
          ],
        },
        {
          $set: {
            owner,
            leaseUntil: new Date(now + OPERATION_LEASE_MS),
            updatedAt: new Date(now),
          },
        },
        { returnDocument: 'after' },
      )

      if (claimed) return { record: claimed, cached: false, partial: claimed.partial ?? {} }
      continue
    }
    const last = await linearItemLinks()
      .find({ teamId: ctx.teamId, kind: 'operation', opKey, turnKey })
      .sort({ callNo: -1 })
      .limit(1)
      .next()
    const callNo = (last?.callNo ?? 0) + 1
    const doc: LinearItemLink = {
      _id: new ObjectId(),
      teamId: ctx.teamId,
      userId: ctx.conversationOwnerUserId ?? ctx.userId,
      account: account.id,
      orgId: account.organizationId ?? '',
      issueId: '',
      kind: 'operation',
      opKey,
      turnKey,
      callNo,
      argsHash,
      state: 'pending',
      partial: {},
      owner,
      leaseUntil: new Date(now + OPERATION_LEASE_MS),
      createdAt: new Date(now),
      updatedAt: new Date(now),
      expiresAt: new Date(now + OPERATION_TTL_MS),
    }

    try {
      await linearItemLinks().insertOne(doc)

      return { record: doc, cached: false, partial: {} }
    } catch (error) {
      if ((error as { code?: unknown }).code !== 11000) throw error
    }
  }

  throw new AppError(500, 'linear_failed', 'Could not reserve this Linear operation')
}

export async function saveLinearOperationPartial(
  record: LinearItemLink,
  patch: Record<string, unknown>,
): Promise<void> {
  const partial = { ...(record.partial ?? {}), ...patch }

  record.partial = partial
  record.state = 'partial'
  await linearItemLinks().updateOne(
    { _id: record._id, kind: 'operation', ...(record.owner ? { owner: record.owner } : {}) },
    { $set: { partial, state: 'partial', updatedAt: new Date() } },
  )
}

export async function finishLinearOperation(
  record: LinearItemLink,
  result: unknown,
): Promise<void> {
  record.state = 'done'
  record.result = result
  await linearItemLinks().updateOne(
    { _id: record._id, kind: 'operation', ...(record.owner ? { owner: record.owner } : {}) },
    {
      $set: { result, state: 'done', updatedAt: new Date() },
      $unset: { partial: '', owner: '', leaseUntil: '' },
    },
  )
  record.owner = undefined
  record.leaseUntil = undefined
}

export async function releaseLinearOperation(record: LinearItemLink): Promise<void> {
  const owner = record.owner

  await linearItemLinks().updateOne(
    { _id: record._id, kind: 'operation', ...(owner ? { owner } : {}) },
    {
      $set: { updatedAt: new Date() },
      $unset: { owner: '', leaseUntil: '' },
    },
  )
}

export async function savePrItemLink(input: {
  ctx: PreviewToolContext
  account: LinearAccessAccount
  issueId: string
  url: string
  provider: 'github' | 'gitlab' | 'url'
  attachmentId: string | null
  title?: string
  now?: number
}): Promise<LinearItemLink> {
  await ready()
  const { ctx, account, issueId, url, provider, attachmentId } = input
  const now = new Date(input.now ?? Date.now())
  const existing = await linearItemLinks().findOne({
    teamId: ctx.teamId,
    kind: 'pr',
    account: account.id,
    issueId,
    url,
  })

  if (existing) {
    if (attachmentId && existing.attachmentId !== attachmentId) {
      existing.attachmentId = attachmentId
      existing.updatedAt = now
      await linearItemLinks().updateOne(
        { _id: existing._id },
        { $set: { attachmentId, updatedAt: now } },
      )
    }

    return existing
  }
  const doc: LinearItemLink = {
    _id: new ObjectId(),
    teamId: ctx.teamId,
    userId: ctx.conversationOwnerUserId ?? ctx.userId,
    account: account.id,
    orgId: account.organizationId ?? '',
    issueId,
    kind: 'pr',
    provider,
    url,
    attachmentId,
    createdAt: now,
    updatedAt: now,
  }

  await linearItemLinks().insertOne(doc)

  return doc
}

export async function findConversationItemLink(input: {
  teamId: string
  sessionId: string
  orgId: string
  issueId: string
}): Promise<LinearItemLink | null> {
  return linearItemLinks().findOne({
    teamId: input.teamId,
    kind: 'conversation',
    sessionId: input.sessionId,
    orgId: input.orgId,
    issueId: input.issueId,
  })
}

export async function saveConversationItemLink(input: {
  ctx: PreviewToolContext
  account: LinearAccessAccount
  issueId: string
  issueIdentifier?: string
  attachmentId: string | null
  now?: number
}): Promise<LinearItemLink> {
  await ready()
  const now = new Date(input.now ?? Date.now())
  const orgId = input.account.organizationId ?? ''
  const filter = {
    teamId: input.ctx.teamId,
    kind: 'conversation' as const,
    sessionId: input.ctx.sessionId,
    orgId,
    issueId: input.issueId,
  }
  const existing = await linearItemLinks().findOne(filter)

  if (existing) {
    if (input.attachmentId && existing.attachmentId !== input.attachmentId) {
      existing.attachmentId = input.attachmentId
      existing.updatedAt = now
      await linearItemLinks().updateOne(
        { _id: existing._id },
        { $set: { attachmentId: input.attachmentId, updatedAt: now } },
      )
    }

    return existing
  }
  const doc: LinearItemLink = {
    _id: new ObjectId(),
    teamId: input.ctx.teamId,
    userId: input.ctx.conversationOwnerUserId ?? input.ctx.userId,
    account: input.account.id,
    orgId,
    issueId: input.issueId,
    issueIdentifier: input.issueIdentifier,
    kind: 'conversation',
    provider: 'mexerica',
    url: `${WEB_APP_URL}/teams/${input.ctx.teamId}/agent/${input.ctx.sessionId}`,
    attachmentId: input.attachmentId,
    sessionId: input.ctx.sessionId,
    createdAt: now,
    updatedAt: now,
  }

  await linearItemLinks().insertOne(doc)

  return doc
}

export function internalConversationUrl(teamId: string, sessionId: string): string {
  return `${WEB_APP_URL}/teams/${teamId}/agent/${sessionId}`
}

export type LinkedIssue = {
  id: string
  identifier: string
  title: string
  url: string
  state?: { name: string; type: string } | null
}

/** Adds the conversation → issue side of a resource link, in the origin's stored format. */
export async function linkConversationResource(
  conversation: AgentConversation,
  account: LinearAccessAccount,
  issue: LinkedIssue,
): Promise<SessionResource> {
  const orgId = account.organizationId

  if (!orgId) throw new AppError(502, 'linear_failed', 'Linear organization was not identified')
  const key = `linear/${orgId}/${issue.id}`
  const existing = conversation.linkedResources?.find((entry) => entry.key === key)

  if (existing) return existing
  const resource: SessionResource = {
    id: randomUUID(),
    key,
    provider: 'linear',
    integrationId: orgId,
    resourceId: issue.id,
    title: `${issue.identifier} ${issue.title}`.slice(0, 300),
    url: issue.url,
    state: issue.state?.name ?? '',
    ...(issue.state?.type ? { stateType: issue.state.type } : {}),
    linkedAt: new Date().toISOString(),
  }

  return storeResource(
    {
      userId: conversation.userId,
      teamId: conversation.teamId!,
      sessionId: conversation.sessionId,
    },
    resource,
  )
}

/** For tests and callers that already have a conversation id. */
export async function conversationById(sessionId: string) {
  return getConversationBySessionId(sessionId)
}

/** Closes the old Linear proxy while native Linear is enabled. */
export function assertLegacyLinearProxyClosed(): void {
  if (!linearEnabled()) return
  throw new AppError(
    403,
    'linear_not_allowed',
    'Use the native Linear tools for this account. This proxy is closed while native Linear is on.',
  )
}

/** Closes the old personal Linear proxy when the member has a native personal account. */
export async function assertLegacyPersonalLinearClosed(userId: string): Promise<void> {
  if (!linearEnabled()) return
  const credential = await personalCredentials().findOne(
    { userId, provider: 'linear' },
    { projection: { _id: 1 } },
  )

  if (credential) assertLegacyLinearProxyClosed()
}
