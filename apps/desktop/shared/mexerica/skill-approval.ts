// Shared by the main process and the screens, so it imports nothing.
// New team skill approval (MEXERICA_SKILL_APPROVAL): each team allows new team skills,
// holds them for an administrator, or blocks them. The server announces it on
// /teams/:teamId/mexerica-skill-approval/capabilities; an old server answers 404 and the
// Skills page shows nothing new. The server enforces the policy, so an old app obeys it too.
export const SKILL_POLICIES = ['allow', 'require_approval', 'block'] as const

export type SkillPolicy = (typeof SKILL_POLICIES)[number]

export type PendingSkill = {
  name: string
  requestedBy: string | null
  byBot: boolean
  requestedAt: string
  files: { key: string; size: number }[]
  /** The exact version shown; an approval covers only this one. */
  revision: string
}

export type SkillApprovalQueue = {
  policy: SkillPolicy
  /** Whether this person may change the policy and decide (an administrator). */
  canDecide: boolean
  pending: PendingSkill[]
}

const record = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null

const isPolicy = (value: unknown): value is SkillPolicy =>
  (SKILL_POLICIES as readonly unknown[]).includes(value)

/** The policies this app has names for, or null when the server does not offer approval. */
export function parseSkillApprovalCapabilities(value: unknown): SkillPolicy[] | null {
  const entry = record(value)

  if (entry?.skillApproval !== 1 || !Array.isArray(entry.policies)) return null

  return entry.policies.filter(isPolicy)
}

/** The queue, dropping any entry this app cannot read; an unknown policy reads as allow. */
export function parseSkillApprovalQueue(value: unknown): SkillApprovalQueue {
  const entry = record(value)
  const pending = Array.isArray(entry?.pending) ? entry.pending : []

  return {
    policy: isPolicy(entry?.policy) ? entry.policy : 'allow',
    canDecide: entry?.canDecide === true,
    pending: pending.flatMap((item) => {
      const skill = record(item)

      if (
        typeof skill?.name !== 'string' ||
        typeof skill.revision !== 'string' ||
        !/^[0-9a-f]{64}$/.test(skill.revision)
      )
        return []
      const files = Array.isArray(skill.files) ? skill.files : []

      return [
        {
          name: skill.name,
          requestedBy: typeof skill.requestedBy === 'string' ? skill.requestedBy : null,
          byBot: skill.byBot === true,
          requestedAt: typeof skill.requestedAt === 'string' ? skill.requestedAt : '',
          files: files.flatMap((file) => {
            const f = record(file)

            return typeof f?.key === 'string'
              ? [{ key: f.key, size: typeof f.size === 'number' ? f.size : 0 }]
              : []
          }),
          revision: skill.revision,
        },
      ]
    }),
  }
}
