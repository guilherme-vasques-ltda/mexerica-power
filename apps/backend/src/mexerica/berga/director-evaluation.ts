// Human request identity is separate from the activity timestamps on the Director's cards.
import { getTeamMembership } from '@/lib/identity'

import { defaultGateDeps, MAX_AGE_MS, selectDiagnosticCandidates } from './autopilot-gate'
import { inQuietHours } from './brief-policy'
import { readPreferences } from './brief-store'
import { readDirector } from './director-store'

import type { GateDeps, GroundedCandidate } from './autopilot-gate'
import type { DirectorItem } from './director-gate'
import type { DirectorDoc } from './director-store'
import type { Scope } from './proposal-store'

export type DirectorEvaluation = {
  sessionId: string
  messageId: string
  humanAt: Date
  attempts: number
  retryAt?: Date
  completed?: true
}

const MAX_ATTEMPTS = 3
const RETRY_DELAY_MS = 15 * 60_000

export async function selectDirectorEvaluation(
  scope: Scope,
  items: readonly DirectorItem[],
  doc: DirectorDoc,
  now: Date,
  gate: GateDeps = defaultGateDeps,
): Promise<GroundedCandidate | undefined> {
  const sessions = new Set(items.map(({ sessionId }) => sessionId))
  const past = new Map(doc.evaluations?.map((entry) => [entry.sessionId, entry]))

  if (!sessions.size) return undefined
  const [candidate] = await selectDiagnosticCandidates(
    scope,
    {
      ...gate,
      now: () => now,
      findIdleCandidates: async (scope, since, quietBefore) =>
        (await gate.findIdleCandidates(scope, since, quietBefore)).filter((row) =>
          sessions.has(row.sessionId),
        ),
    },
    (candidate) => {
      if (!candidate.humanAt || now.getTime() - candidate.humanAt.getTime() > MAX_AGE_MS)
        return false
      const previous = past.get(candidate.sessionId)

      return (
        previous?.messageId !== candidate.lastHumanMessageId ||
        (!previous.completed &&
          previous.attempts < MAX_ATTEMPTS &&
          (!previous.retryAt || previous.retryAt <= now))
      )
    },
  )

  return candidate
}

export function rememberEvaluation(
  doc: DirectorDoc,
  candidate: GroundedCandidate,
  now: Date,
  failed: boolean,
): DirectorEvaluation[] {
  const past = doc.evaluations ?? []
  const previous = past.find(
    (entry) =>
      entry.sessionId === candidate.sessionId && entry.messageId === candidate.lastHumanMessageId,
  )

  return [
    ...past.filter(
      (entry) =>
        entry.sessionId !== candidate.sessionId &&
        now.getTime() - entry.humanAt.getTime() <= MAX_AGE_MS,
    ),
    {
      sessionId: candidate.sessionId,
      messageId: candidate.lastHumanMessageId,
      humanAt: candidate.humanAt,
      attempts: (previous?.attempts ?? 0) + 1,
      ...(failed
        ? { retryAt: new Date(now.getTime() + RETRY_DELAY_MS) }
        : { completed: true as const }),
    },
  ]
}

/** Any change of settings while the classifier works needs a fresh selection. */
export async function stillAllowsDirectorEvaluation(scope: Scope, expected: DirectorDoc) {
  const [current, member, { preferences }] = await Promise.all([
    readDirector(scope),
    getTeamMembership(scope.userId, scope.teamId),
    readPreferences(scope),
  ])

  return (
    Boolean(member) &&
    Boolean(current && expected.wakeLeaseId && current.wakeLeaseId === expected.wakeLeaseId) &&
    current?.revision === expected.revision &&
    current?.settings.mode !== 'off' &&
    !preferences.focus &&
    !inQuietHours(preferences, new Date())
  )
}
