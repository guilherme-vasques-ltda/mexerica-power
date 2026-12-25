import { z } from 'zod'

import type { ObjectId } from 'mongodb'

/** What an action does outside Mexerica. Every effect an action has must be allowed for it to run. */
export const CONNECTION_EFFECTS = ['read', 'create', 'edit', 'delete'] as const
export type ConnectionEffect = (typeof CONNECTION_EFFECTS)[number]

/**
 * none: the pair is closed. selected: only classified actions whose every effect is
 * chosen. all: every action of this account, including new and unclassified ones,
 * and only ever by an explicit choice.
 */
export type ConnectionPolicyMode = 'none' | 'selected' | 'all'

/** A Bot's saved choice on one connection as the app reads it; `unset` before any choice. */
export type PolicyView = {
  mode: ConnectionPolicyMode | 'unset'
  effects: ConnectionEffect[]
  revision: number
  inherited?: true
}

export type ConnectionPolicy = {
  mode: ConnectionPolicyMode
  effects: ConnectionEffect[]
  revision: number
  /** The bot has no choice of its own: this is its owner's choice for all their bots, at revision 0. */
  inherited?: true
}

/**
 * How the server reaches the provider for this connection. dispatch: the server
 * runs each action, so it can check its effects. handout: the bot receives the
 * account's token, so no effect can be told apart.
 */
export type ConnectionReach = 'dispatch' | 'handout'

/**
 * The categories a choice can name: only where the server runs each action and
 * has classified them. Elsewhere it is all actions or none, so no category is
 * offered that would release nothing.
 */
export function applicableEffects(connection: {
  reach: ConnectionReach
  classified?: boolean
  readOnly?: boolean
}): ConnectionEffect[] {
  if (connection.reach !== 'dispatch' || !connection.classified) return []

  return connection.readOnly ? ['read'] : [...CONNECTION_EFFECTS]
}

/**
 * An action as the server classified it for the exact version it is about to run.
 * effects null: not classified. verified: account, service and every extra rule
 * of the call were checked. Nothing unverified runs, not even in the all-actions mode.
 */
export type ClassifiedAction = { effects: ConnectionEffect[] | null; verified: boolean }

export type ConnectionDenial =
  'not_granted' | 'empty_selection' | 'unclassified' | 'effect_not_allowed' | 'unverifiable'

export type ConnectionDecision =
  | { allowed: true; revision: number }
  | { allowed: false; reason: ConnectionDenial; revision: number }

/** Why a saved policy lets no action run at all, or null when it may let some run. */
function policyDenial(policy: ConnectionPolicy | null): ConnectionDenial | null {
  const revision = policy?.revision ?? 0

  if (!policy || policy.mode === 'none') return 'not_granted'
  if (
    !(policy.mode === 'selected' || policy.mode === 'all') ||
    !Number.isSafeInteger(revision) ||
    revision < (policy.inherited ? 0 : 1) ||
    !Array.isArray(policy.effects) ||
    !policy.effects.every((effect) => CONNECTION_EFFECTS.includes(effect))
  ) {
    return 'unverifiable'
  }
  if (policy.mode === 'selected' && !policy.effects.length) return 'empty_selection'

  return null
}

/** Whether a saved policy lets the bot run any action: what "enabled for this Bot" means. */
export function policyGrantsAny(policy: ConnectionPolicy | null): boolean {
  return policyDenial(policy) === null
}

export function decideConnectionAction(
  policy: ConnectionPolicy | null,
  action: ClassifiedAction,
): ConnectionDecision {
  const revision = policy?.revision ?? 0
  const deny = (reason: ConnectionDenial): ConnectionDecision => ({
    allowed: false,
    reason,
    revision,
  })
  const denial = policyDenial(policy)

  if (denial) return deny(denial)
  if (!policy) return deny('not_granted')
  if (!action.verified) return deny('unverifiable')
  if (policy.mode === 'all') return { allowed: true, revision }
  const effects = action.effects?.length ? action.effects : null

  if (!effects) return deny('unclassified')
  if (!effects.every((effect) => policy.effects.includes(effect))) {
    return deny('effect_not_allowed')
  }

  return { allowed: true, revision }
}

const effect = z.enum(CONNECTION_EFFECTS)

/** The write body. The mode is never inferred: a missing or unknown one is rejected. */
export const connectionPolicyWrite = z.discriminatedUnion('mode', [
  z.strictObject({
    mode: z.literal('none'),
    revision: z.number().int().nonnegative(),
  }),
  z.strictObject({
    mode: z.literal('selected'),
    effects: z.array(effect).max(CONNECTION_EFFECTS.length),
    revision: z.number().int().nonnegative(),
  }),
  z.strictObject({
    mode: z.literal('all'),
    confirmAllActions: z.literal(true),
    revision: z.number().int().nonnegative(),
  }),
])
export type ConnectionPolicyWrite = z.infer<typeof connectionPolicyWrite>

/** Normalizes a write into the stored policy shape, refusing effects the connection cannot tell apart. */
export function policyFromWrite(
  write: ConnectionPolicyWrite,
  applicable: ConnectionEffect[],
): Omit<ConnectionPolicy, 'revision'> | { unsupported: ConnectionEffect[] } {
  if (write.mode !== 'selected') return { mode: write.mode, effects: [] }
  const chosen = CONNECTION_EFFECTS.filter((e) => write.effects.includes(e))
  const unsupported = chosen.filter((e) => !applicable.includes(e))

  if (unsupported.length) return { unsupported }

  return { mode: 'selected', effects: chosen }
}

/** Stable connection reference: the source and its own id, never a name or number. */
export const connectionRef = z
  .string()
  .regex(
    /^(?:(?:personal|mcp|composio|google-calendar):[0-9a-f]{24}|mcp:[0-9a-f]{24}:[0-9a-f]{64})$/u,
  )
  .transform((value) => {
    const [source, id] = value.split(':') as [
      'personal' | 'mcp' | 'composio' | 'google-calendar',
      string,
    ]

    return { key: value, source, id }
  })
export type ConnectionRef = z.output<typeof connectionRef>

/** The key a bot's permission names a catalog connection by. */
export const catalogConnectionKey = (id: ObjectId | string) =>
  `composio:${typeof id === 'string' ? id : id.toHexString()}`
