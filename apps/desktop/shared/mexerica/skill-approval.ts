// Shared by the main process and the screens, so it imports nothing.
// Team skill approval (MEXERICA_SKILL_APPROVAL): each team allows new team skills, holds them
// for an administrator, or blocks them; a member's change to an approved skill is held or
// refused the same way, and an administrator's goes straight in. The server announces it on
// /teams/:teamId/mexerica-skill-approval/capabilities; an old server answers 404 and the
// Skills page shows nothing new. The server enforces the policy, so an old app obeys it too.
export const SKILL_POLICIES = ['allow', 'require_approval', 'block'] as const

export type SkillPolicy = (typeof SKILL_POLICIES)[number]

/** What a held change does to one file of an approved skill. */
export type SkillFileChange = { key: string; change: 'added' | 'changed' | 'removed' }

export type PendingSkill = {
  restoredFrom?: number
  name: string
  /** `edit`: a new version of an approved skill, which keeps running until this is decided. */
  kind: 'new' | 'edit'
  requestedBy: string | null
  byBot: boolean
  requestedAt: string
  files: { key: string; size: number }[]
  /** For an edit, the files it adds, changes or removes; empty for a new skill. */
  changes: SkillFileChange[]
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

const isChange = (value: unknown): value is SkillFileChange['change'] =>
  value === 'added' || value === 'changed' || value === 'removed'

/** Whether a saved skill file went to the approval queue instead of the skill (a new version). */
export const heldForApproval = (saved: unknown): boolean => record(saved)?.pendingApproval === true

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
      const changes = Array.isArray(skill.changes) ? skill.changes : []

      return [
        {
          name: skill.name,
          ...(typeof skill.restoredFrom === 'number' ? { restoredFrom: skill.restoredFrom } : {}),
          // A server from before edits were held sends no kind: everything there is new.
          kind: skill.kind === 'edit' ? ('edit' as const) : ('new' as const),
          requestedBy: typeof skill.requestedBy === 'string' ? skill.requestedBy : null,
          byBot: skill.byBot === true,
          requestedAt: typeof skill.requestedAt === 'string' ? skill.requestedAt : '',
          files: files.flatMap((file) => {
            const f = record(file)

            return typeof f?.key === 'string'
              ? [{ key: f.key, size: typeof f.size === 'number' ? f.size : 0 }]
              : []
          }),
          changes: changes.flatMap((item) => {
            const c = record(item)

            return typeof c?.key === 'string' && isChange(c.change)
              ? [{ key: c.key, change: c.change }]
              : []
          }),
          revision: skill.revision,
        },
      ]
    }),
  }
}

/** A change an Agent proposed in one conversation, still waiting for an administrator. */
export type SkillProposal = {
  name: string
  byBot: boolean
  requestedBy: string | null
  requestedAt: string
  /** The exact version compared; the queue approves only the same one. */
  revision: string
  /** `SKILL.md` as approved and as proposed; null when it cannot be shown whole. */
  instructions: { current: string; proposed: string } | null
  changes: SkillFileChange[]
}

export function parseSkillProposals(value: unknown): SkillProposal[] {
  const list = record(value)?.proposals

  return (Array.isArray(list) ? list : []).flatMap((item) => {
    const entry = record(item)

    if (typeof entry?.name !== 'string' || typeof entry.revision !== 'string') return []
    const texts = record(entry.instructions)

    return [
      {
        name: entry.name,
        byBot: entry.byBot === true,
        requestedBy: typeof entry.requestedBy === 'string' ? entry.requestedBy : null,
        requestedAt: typeof entry.requestedAt === 'string' ? entry.requestedAt : '',
        revision: entry.revision,
        instructions:
          typeof texts?.current === 'string' && typeof texts.proposed === 'string'
            ? { current: texts.current, proposed: texts.proposed }
            : null,
        changes: (Array.isArray(entry.changes) ? entry.changes : []).flatMap((change) => {
          const c = record(change)

          return typeof c?.key === 'string' && isChange(c.change)
            ? [{ key: c.key, change: c.change }]
            : []
        }),
      },
    ]
  })
}
