import { isNotFound, parseAtlasError } from '../api/errors.ts'

export const CONNECTION_EFFECTS = ['read', 'create', 'edit', 'delete'] as const
export type ConnectionEffect = (typeof CONNECTION_EFFECTS)[number]
export type ConnectionPolicyMode = 'none' | 'selected' | 'all'

export type ConnectionPolicyEntry = {
  connection: string
  source: 'personal' | 'mcp' | 'composio'
  service: string
  name: string
  account: string | null
  reach: 'dispatch' | 'handout'
  applicableEffects: ConnectionEffect[]
  policy: { mode: ConnectionPolicyMode | 'unset'; effects: ConnectionEffect[]; revision: number }
}

export type ConnectionPolicies = { version: 1; connections: ConnectionPolicyEntry[] }

/** The write the server accepts. The all-actions mode is only ever sent with its confirmation. */
export type ConnectionPolicyWrite =
  | { mode: 'none'; revision: number }
  | { mode: 'selected'; effects: ConnectionEffect[]; revision: number }
  | { mode: 'all'; confirmAllActions: true; revision: number }

export type ConnectionPolicyChange = {
  botId: string
  connection: string
  write: ConnectionPolicyWrite
}

/** A server without per-Bot connection permissions: the app hides the editor and changes nothing. */
export function connectionPoliciesUnavailable(error: unknown): boolean {
  const { code } = parseAtlasError(error)

  return code === 'route_not_found' || (code === 'not_found' && !isNotFound(error))
}

const isEffect = (value: unknown): value is ConnectionEffect =>
  CONNECTION_EFFECTS.includes(value as ConnectionEffect)
const isEffects = (value: unknown): value is ConnectionEffect[] =>
  Array.isArray(value) && value.every(isEffect)

/** Reads the server's answer; a shape this app does not know is refused, never guessed. */
export function connectionPolicies(value: unknown): ConnectionPolicies | null {
  if (!value || typeof value !== 'object' || !('version' in value) || value.version !== 1) {
    return null
  }
  const { connections } = value as { connections?: unknown }

  if (
    !Array.isArray(connections) ||
    !connections.every((entry: Partial<ConnectionPolicyEntry> | null) => {
      const policy = entry?.policy

      return (
        typeof entry?.connection === 'string' &&
        (entry.source === 'personal' || entry.source === 'mcp' || entry.source === 'composio') &&
        typeof entry.service === 'string' &&
        typeof entry.name === 'string' &&
        (entry.account === null || typeof entry.account === 'string') &&
        (entry.reach === 'dispatch' || entry.reach === 'handout') &&
        isEffects(entry.applicableEffects) &&
        !!policy &&
        ['unset', 'none', 'selected', 'all'].includes(policy.mode) &&
        isEffects(policy.effects) &&
        Number.isSafeInteger(policy.revision) &&
        policy.revision >= 0
      )
    })
  ) {
    throw new Error('Invalid connection permissions response')
  }

  return value as ConnectionPolicies
}

/** What the owner is about to allow and what stays blocked, for the summary under each connection. */
export function policyReach(entry: ConnectionPolicyEntry): {
  allowed: ConnectionEffect[]
  blocked: ConnectionEffect[]
  unclassifiedAllowed: boolean
} {
  const { mode, effects } = entry.policy
  const allowed =
    mode === 'all'
      ? [...entry.applicableEffects]
      : mode === 'selected'
        ? entry.applicableEffects.filter((effect) => effects.includes(effect))
        : []

  return {
    allowed,
    blocked: entry.applicableEffects.filter((effect) => !allowed.includes(effect)),
    unclassifiedAllowed: mode === 'all',
  }
}
