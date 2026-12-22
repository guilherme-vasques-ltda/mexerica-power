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
import type { Filter } from 'mongodb'
import type { LinearItemLink } from './store'

/** Erases Linear links and temporary usage counters for a team or a person. */
export async function eraseLinearLinks(filter: {
  teamId?: string
  userId?: string
}): Promise<void> {
  await Promise.all([linearItemLinks().deleteMany(filter), linearToolUsage().deleteMany(filter)])
}

const OPERATION_TTL_MS = 24 * 60 * 60 * 1000

export const OPERATION_LEASE_MS = 15_000

const OPERATION_WAIT_MS = 2_000
const OPERATION_POLL_MS = 20

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

type OperationWait =
  { kind: 'done'; record: LinearItemLink } | { kind: 'retry' } | { kind: 'timeout' }

async function waitForOperationDone(id: ObjectId, deadline: number): Promise<OperationWait> {
  while (Date.now() < deadline) {
    await sleep(OPERATION_POLL_MS)
    const doc = await linearItemLinks().findOne({ _id: id, kind: 'operation' })

    if (doc?.state === 'done') return { kind: 'done', record: doc }
    if (!doc || !doc.owner || doc.state === 'resolved') return { kind: 'retry' }
  }

  return { kind: 'timeout' }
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

export type PriorOperation = {
  record: LinearItemLink
  clientId: string
  sameArgs: boolean
}

export type OpenOperation = {
  record: LinearItemLink
  cached: boolean
  resumed: boolean
  prior?: PriorOperation
  result?: unknown
  partial?: Record<string, unknown>
}

const escapeRegex = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')

/** Deterministic UUID v4 sent as the Linear creation id, derived from the operation key. */
export function operationClientId(input: {
  opKey: string
  turnKey: string
  callNo: number
  argsHash: string
}): string {
  const digest = createHash('sha256')
    .update(JSON.stringify([input.opKey, input.turnKey, input.callNo, input.argsHash]))
    .digest()
  const bytes = Buffer.from(digest.subarray(0, 16))

  bytes[6] = (bytes[6]! & 0x0f) | 0x40
  bytes[8] = (bytes[8]! & 0x3f) | 0x80
  const hex = bytes.toString('hex')

  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

/** Finds or opens the operation for (account, target, operation, call number in this turn). */
export async function openLinearOperation(input: {
  ctx: PreviewToolContext
  account: LinearAccessAccount
  operation: string
  target: string
  argsHash: string
  leaseMs?: number
  now?: number
  /** Match prior unresolved operations by this opKey prefix instead of the exact key. */
  priorPrefix?: string
}): Promise<OpenOperation> {
  await ready()
  const { ctx, account, operation, target, argsHash } = input
  const leaseMs = input.leaseMs ?? OPERATION_LEASE_MS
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
      state: { $ne: 'resolved' },
    })

  for (let attempt = 0; attempt < 8; attempt++) {
    const existing = await find()

    if (existing) {
      if (existing.state === 'done')
        return {
          record: existing,
          cached: true,
          resumed: false,
          result: existing.result,
        }
      const activeLease =
        existing.owner && existing.leaseUntil && existing.leaseUntil.getTime() > now

      if (activeLease) {
        const finished = await waitForOperationDone(existing._id, deadline)

        if (finished.kind === 'done')
          return {
            record: finished.record,
            cached: true,
            resumed: false,
            result: finished.record.result,
          }
        if (finished.kind === 'retry') continue
        throw new AppError(
          409,
          'linear_busy',
          'Linear is still processing this same change; try again in a moment.',
        )
      }
      const clientId =
        existing.clientId ??
        operationClientId({
          opKey: existing.opKey ?? opKey,
          turnKey: existing.turnKey ?? turnKey,
          callNo: existing.callNo ?? 1,
          argsHash: existing.argsHash ?? argsHash,
        })
      const claimed = await linearItemLinks().findOneAndUpdate(
        {
          _id: existing._id,
          kind: 'operation',
          state: { $nin: ['done', 'resolved'] },
          $or: [
            { owner: { $exists: false } },
            { leaseUntil: { $exists: false } },
            { leaseUntil: { $lte: new Date(now) } },
          ],
        },
        {
          $set: {
            owner,
            leaseUntil: new Date(now + leaseMs),
            clientId,
            sessionId: existing.sessionId ?? ctx.sessionId,
            updatedAt: new Date(now),
          },
        },
        { returnDocument: 'after' },
      )

      if (claimed)
        return {
          record: claimed,
          cached: false,
          resumed: true,
          partial: claimed.partial ?? {},
        }
      continue
    }
    const last = await linearItemLinks()
      .find({ teamId: ctx.teamId, kind: 'operation', opKey, turnKey })
      .sort({ callNo: -1 })
      .limit(1)
      .next()

    if (last?.argsHash === argsHash && last.state !== 'resolved') continue
    const priorOpKey: Filter<LinearItemLink>['opKey'] = input.priorPrefix
      ? { $regex: `^${escapeRegex(input.priorPrefix)}(?::|$)` }
      : opKey
    const priorDoc = await linearItemLinks()
      .find({
        teamId: ctx.teamId,
        kind: 'operation',
        account: account.id,
        opKey: priorOpKey,
        state: { $nin: ['done', 'resolved'] },
        clientId: { $exists: true },
        $and: [
          { $or: [{ sessionId: ctx.sessionId }, { turnKey }] },
          {
            $or: [
              { owner: { $exists: false } },
              { leaseUntil: { $exists: false } },
              { leaseUntil: { $lte: new Date(now) } },
            ],
          },
        ],
      })
      .sort({ createdAt: -1, _id: -1 })
      .limit(1)
      .next()
    const prior =
      priorDoc?.clientId && priorDoc.opKey
        ? {
            record: priorDoc,
            clientId: priorDoc.clientId,
            sameArgs: priorDoc.argsHash === argsHash,
          }
        : undefined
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
      sessionId: ctx.sessionId,
      callNo,
      argsHash,
      clientId: operationClientId({ opKey, turnKey, callNo, argsHash }),
      state: 'pending',
      partial: {},
      owner,
      leaseUntil: new Date(now + leaseMs),
      createdAt: new Date(now),
      updatedAt: new Date(now),
      expiresAt: new Date(now + OPERATION_TTL_MS),
    }

    try {
      await linearItemLinks().insertOne(doc)

      return {
        record: doc,
        cached: false,
        resumed: false,
        ...(prior ? { prior } : {}),
        partial: {},
      }
    } catch (error) {
      if ((error as { code?: unknown }).code !== 11000) throw error
    }
  }

  throw new AppError(500, 'linear_failed', 'Could not reserve this Linear operation')
}

/** Keeps the operation lease alive while its owner still holds it. */
export async function renewLinearOperation(
  record: LinearItemLink,
  leaseMs: number = OPERATION_LEASE_MS,
  now: number = Date.now(),
): Promise<boolean> {
  const owner = record.owner

  if (!owner) return false
  const result = await linearItemLinks().updateOne(
    { _id: record._id, kind: 'operation', state: { $nin: ['done', 'resolved'] }, owner },
    { $set: { leaseUntil: new Date(now + leaseMs), updatedAt: new Date(now) } },
  )

  return result.matchedCount > 0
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

/** Consumes a prior unresolved operation once, so its clientId is never reused. */
export async function resolveLinearOperation(record: LinearItemLink): Promise<void> {
  await linearItemLinks().updateOne(
    { _id: record._id, kind: 'operation', state: { $nin: ['done', 'resolved'] } },
    {
      $set: { state: 'resolved', updatedAt: new Date() },
      $unset: { partial: '', owner: '', leaseUntil: '' },
    },
  )
}

export async function finishLinearOperation(
  record: LinearItemLink,
  result: unknown,
): Promise<boolean> {
  const updated = await linearItemLinks().updateOne(
    {
      _id: record._id,
      kind: 'operation',
      state: { $nin: ['done', 'resolved'] },
      ...(record.owner ? { owner: record.owner } : {}),
    },
    {
      $set: { result, state: 'done', updatedAt: new Date() },
      $unset: { partial: '', owner: '', leaseUntil: '' },
    },
  )

  if (updated.matchedCount === 0) return false
  record.state = 'done'
  record.result = result
  record.owner = undefined
  record.leaseUntil = undefined

  return true
}

export async function releaseLinearOperation(record: LinearItemLink): Promise<void> {
  const owner = record.owner

  await linearItemLinks().updateOne(
    {
      _id: record._id,
      kind: 'operation',
      state: { $nin: ['done', 'resolved'] },
      ...(owner ? { owner } : {}),
    },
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
    const attachmentId = input.attachmentId ?? existing.attachmentId

    // Linking again with another account is the person's choice of who reads this item.
    if (existing.attachmentId !== attachmentId || existing.account !== input.account.id) {
      existing.attachmentId = attachmentId
      existing.account = input.account.id
      existing.updatedAt = now
      await linearItemLinks().updateOne(
        { _id: existing._id },
        { $set: { attachmentId, account: input.account.id, updatedAt: now } },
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
