// The Skills page shows the list it last loaded for this person, team and tab at
// once, and refreshes it in the background, instead of an empty table on every visit.
import type { SkillScope, TeamSkillManifest } from '../api'

const MAX_KEPT = 20
const kept = new Map<string, TeamSkillManifest>()

const keyOf = (userId: string, teamId: string, scope: SkillScope) => `${userId}|${teamId}|${scope}`

export function keptSkillManifest(
  userId: string,
  teamId: string,
  scope: SkillScope,
): TeamSkillManifest | null {
  return kept.get(keyOf(userId, teamId, scope)) ?? null
}

export function keepSkillManifest(
  userId: string,
  teamId: string,
  scope: SkillScope,
  manifest: TeamSkillManifest,
): void {
  const key = keyOf(userId, teamId, scope)

  kept.delete(key)
  kept.set(key, manifest)
  if (kept.size > MAX_KEPT) {
    const oldest = kept.keys().next().value

    if (oldest !== undefined) kept.delete(oldest)
  }
}

export function forgetSkillManifests(): void {
  kept.clear()
}
