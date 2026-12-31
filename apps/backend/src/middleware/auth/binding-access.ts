// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { canPrincipalsUseAllowList, canUseBinding, isPrivateAccess } from '@/lib/byos/access'
import { AppError } from '@/lib/errors'

import type { AgentRef } from '@/lib/agents/identity'
import type { BindingAccess } from '@/models'
import type { Context, Env, MiddlewareHandler } from 'hono'

type PrincipalVariables = {
  userId: string
  teamRole?: string
  agent?: AgentRef
  conversationAgent?: AgentRef
  conversationMayUseShared?: boolean
}

/**
 * Everyone a request acts for: the caller, plus the sender and the owner of
 * the conversation when it comes with a conversation token.
 */
export function bindingAccessPrincipals(c: Context): string[] {
  const vars = c.var as unknown as PrincipalVariables
  const agent = vars.agent ?? vars.conversationAgent
  const ids = [vars.userId]

  if (agent) ids.push(agent.userId, agent.conversationOwnerUserId ?? agent.userId)

  return [...new Set(ids)]
}

/**
 * Whether this request may use a binding. A member acting in the app follows
 * `canUseBinding`; a conversation token never gets the admin exception, so
 * every principal it acts for must be on the list. A shared binding also needs
 * each of them to be an Admin or Editor, as cloud credentials do;
 * `requireTeamMember` reads their roles, and without that answer it is refused.
 */
export function canRequestUseBinding(c: Context, access: BindingAccess | undefined): boolean {
  const vars = c.var as unknown as PrincipalVariables

  if (vars.teamRole === 'VIEWER' && !isPrivateAccess(access)) return false

  if (!vars.agent && !vars.conversationAgent) {
    return canUseBinding(access, vars.userId, vars.teamRole)
  }

  const principals = bindingAccessPrincipals(c)

  if (principals.length > 1 && !isPrivateAccess(access) && !vars.conversationMayUseShared) {
    c.set('sharedConnectionRefused', true)

    return false
  }

  return canPrincipalsUseAllowList(access?.memberAllowList, principals)
}

/** What the Agent reads, so it can tell the person why and what to do. */
export const SHARED_CONNECTION_REASON =
  'Connections shared with the team are off in this conversation, because its owner is a Viewer ' +
  'or is no longer in the team. Tell the person, and what they can do: ask an Editor or ' +
  'Administrator of the team to continue in a conversation of their own, or ask an Administrator ' +
  'to give the owner one of those roles.'

/** Refuses the request unless `canRequestUseBinding` allows it. */
export function requireBindingMemberAccess<E extends Env>(
  accessOf: (c: Context<E>) => BindingAccess | undefined,
  code: string,
  message: string,
): MiddlewareHandler<E> {
  return async (c, next) => {
    if (!canRequestUseBinding(c as Context, accessOf(c))) {
      throw new AppError(403, code, message)
    }
    await next()
  }
}

/**
 * Refuses binding a cloud identity again when it is already bound to a
 * binding this request may not use. GCP and Azure bindings are scoped to a
 * project or subscription, but the token is the identity's, so a second
 * binding under another scope would hand out a member's private credentials.
 */
export function assertMayBindIdentity(
  c: Context,
  bindings: readonly { access?: BindingAccess }[],
  identity: string,
): void {
  if (bindings.some((binding) => !canRequestUseBinding(c, binding.access))) {
    throw new AppError(
      403,
      'identity_bound_privately',
      `${identity} is already connected privately by another member`,
    )
  }
}

/**
 * The account and role name a cloud role ARN or TRN names, in lower case:
 * AWS, Tencent, Aliyun and Volcengine treat role names case-insensitively, so
 * two spellings of one role must compare equal.
 */
export function roleIdentity(arn: string): string {
  const account = /(?:::|uin\/)(\d+)/.exec(arn)?.[1] ?? ''
  const name = arn.slice(arn.lastIndexOf('/') + 1)

  return `${account}/${name}`.toLowerCase()
}

/** Refuses binding a role another member holds privately, in any spelling. */
export function assertMayBindRole(
  c: Context,
  bindings: readonly { access?: BindingAccess }[],
  arnOf: (binding: never) => string,
  arn: string,
): void {
  const identity = roleIdentity(arn)

  assertMayBindIdentity(
    c,
    bindings.filter((binding) => roleIdentity(arnOf(binding as never)) === identity),
    `Role ${arn}`,
  )
}
