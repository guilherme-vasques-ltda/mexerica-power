// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

import { createHash, randomBytes } from 'node:crypto'

import { config } from '@/config'
import { canUseAllowList, createBinderOnlyAccess, isPrivateAccess } from '@/lib/byos/access'
import { initialBindingAccess } from '@/lib/byos/initial-access'
import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity'
import { connectorOAuthReady } from '@/models'

import type { BindingAccess, BindingShareChoice, ConnectorOAuthReady } from '@/models'
import type { Context } from 'hono'
import type { ObjectId } from 'mongodb'

/**
 * Writes a staged binding draft into the team and returns the deep-link params.
 * `access` is the member list a new binding starts with; a rebind keeps its own.
 */
export type ConnectorBindPersist<B> = (
  teamId: ObjectId,
  draft: B,
  access: BindingAccess,
) => Promise<Record<string, string>>

/**
 * A rebind replaces the binding's grant, so another member's private binding
 * may only be re-authorized by someone on its list: otherwise its owner would
 * be handed the requester's account, and the requester locked out of it.
 * `access` is the decided list, whose owner is the member re-authorizing.
 */
export function assertMayRebind(existing: { access?: BindingAccess }, access: BindingAccess): void {
  const requester = access.ownerUserId

  if (
    isPrivateAccess(existing.access) &&
    !(requester && canUseAllowList(existing.access?.memberAllowList, requester))
  ) {
    throw new AppError(
      403,
      'binding_private',
      "Only someone it is shared with can re-authorize another member's private connection",
    )
  }
}

/**
 * The list a rebound binding is written with: a rebind keeps what the binding
 * had, including no list at all, and only a new binding takes the decided one.
 */
export function reboundAccess(
  existing: { access?: BindingAccess } | null | undefined,
  access: BindingAccess,
): { access?: BindingAccess } {
  if (!existing) return { access }
  assertMayRebind(existing, access)

  return existing.access ? { access: existing.access } : {}
}

/**
 * OAuth connectors that stay private to the member who connects them whatever
 * the team default, like the cloud accounts.
 */
export const HIGH_PRIVILEGE_PROVIDERS: ReadonlySet<string> = new Set([
  'cloudflare',
  'trello',
  'figma',
  'supabase',
  'vercel',
  'canva',
])

type PendingOAuths<P> = { findOneAndDelete(filter: { _id: string }): Promise<P | null> }
type Refused = { refused: Record<string, string> }
type Claimed<P> = { state: string; code: string; pending: P }

/** Takes the request a redirect's `state` names, or returns the error to show. */
export async function claimPendingOAuth<P extends { expiresAt: Date }>(
  requests: PendingOAuths<P>,
  state: string,
): Promise<{ pending: P } | Refused> {
  const pending = await requests.findOneAndDelete({ _id: state })

  if (!pending) {
    return {
      refused: {
        state,
        error: 'unknown_state',
        error_description: 'OAuth state did not match a pending request (expired or already used)',
      },
    }
  }
  if (pending.expiresAt.getTime() < Date.now()) {
    return {
      refused: {
        state,
        error: 'expired',
        error_description: 'OAuth request expired before approval',
      },
    }
  }

  return { pending }
}

/** Claims the pending request a `/setup` redirect answers, or returns the error to show.
 * An `error=` redirect leaves the request alone: anyone can replay one. */
export async function claimOAuthCallback<P extends { expiresAt: Date }>(
  c: Context,
  provider: string,
  requests: PendingOAuths<P>,
): Promise<Claimed<P> | Refused> {
  const { state, code, denied } = readOAuthRedirect(c, provider)

  if (denied) return { refused: denied }
  if (!code) throw new AppError(400, 'invalid_code', `Missing code from ${provider} redirect`)
  const claim = await claimPendingOAuth(requests, state)

  return 'refused' in claim ? claim : { state, code, pending: claim.pending }
}

/** `claimOAuthCallback` for the PKCE connectors, which claim the request before
 * looking for the code and word an expired one differently. */
export async function claimPkceOAuthCallback<P extends { expiresAt: Date }>(
  c: Context,
  provider: string,
  requests: PendingOAuths<P>,
): Promise<Claimed<P> | Refused> {
  const { state, code, denied } = readOAuthRedirect(c, provider)

  if (denied) return { refused: denied }
  const pending = await requests.findOneAndDelete({ _id: state })

  if (!pending || pending.expiresAt.getTime() < Date.now()) {
    return {
      refused: {
        state,
        error: pending ? 'expired' : 'unknown_state',
        error_description: `The ${provider} authorization expired or was already used. Try again.`,
      },
    }
  }
  if (!code) throw new AppError(400, 'invalid_code', `Missing code from ${provider} redirect`)

  return { state, code, pending }
}

function readOAuthRedirect(c: Context, provider: string) {
  const state = c.req.query('state') ?? ''
  const code = c.req.query('code') ?? ''
  const error = c.req.query('error')

  if (!state) throw new AppError(400, 'invalid_state', `Missing state from ${provider} redirect`)

  return {
    state,
    code,
    denied: error
      ? { state, error, error_description: c.req.query('error_description') ?? '' }
      : null,
  }
}

const READY_TTL_MS = 10 * 60_000

/**
 * The browser callback's last step. Binding straight away trusts whoever
 * approved at the provider. Staging hands a one-time completion code only to
 * the client the provider redirected (the approver's), and complete-oauth needs
 * both that code and the requester's session: an authorize link someone else
 * approved never reaches the requester's client, so it binds nothing.
 */
export async function finishConnectorOAuth<B extends object>(input: {
  provider: string
  defer?: boolean
  state: string
  teamId: ObjectId
  requesterUserId: string
  /** What the requester chose when starting the flow. */
  share?: BindingShareChoice
  draft: B
  persist: ConnectorBindPersist<B>
}): Promise<Record<string, string>> {
  const membership = await getTeamMembership(input.requesterUserId, input.teamId.toHexString())
  const access = initialBindingAccess({
    userId: input.requesterUserId,
    team: membership?.team,
    share: input.share,
    highPrivilege: HIGH_PRIVILEGE_PROVIDERS.has(input.provider),
  })

  if (!(input.defer ?? config.byos.connectorOAuthDeferredBind)) {
    return { state: input.state, ...(await input.persist(input.teamId, input.draft, access)) }
  }
  const code = randomBytes(24).toString('base64url')

  await connectorOAuthReady().insertOne({
    _id: input.state,
    codeHash: sha256(code),
    provider: input.provider,
    teamId: input.teamId,
    requesterUserId: input.requesterUserId,
    binding: input.draft as Record<string, unknown>,
    access,
    expiresAt: new Date(Date.now() + READY_TTL_MS),
  })

  return { state: input.state, deferred: '1', code }
}

/** Takes a staged grant: needs the callback's code and the team and user that started it. */
export async function claimConnectorOAuth(input: {
  state: string
  code: string
  teamId: ObjectId
  userId: string
  /** Narrows which grants this caller may take, e.g. by the role they hold now. */
  scope?: Record<string, unknown>
}): Promise<ConnectorOAuthReady & { access: BindingAccess }> {
  const ready = await connectorOAuthReady().findOneAndDelete({
    ...input.scope,
    _id: input.state,
    codeHash: sha256(input.code),
    teamId: input.teamId,
    requesterUserId: input.userId,
    expiresAt: { $gt: new Date() },
  })

  if (!ready) {
    throw new AppError(404, 'oauth_not_ready', 'No approved connection is waiting for this request')
  }

  return {
    ...ready,
    access: ready.access?.memberAllowList
      ? ready.access
      : createBinderOnlyAccess(ready.requesterUserId),
  }
}

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex')
}
