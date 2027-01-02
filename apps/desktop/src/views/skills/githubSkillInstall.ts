import { canInstall, verdictOf } from '../../../shared/mexerica/skill-verdict.ts'

import type { GithubSkillPreview } from '../../../shared/types/plan-types.ts'

/** The install route accepts at most this many names per request. */
export const MAX_INSTALL_NAMES = 50

/**
 * Preselected in the picker, up to the per-install limit. Among several, one that asks for
 * attention is left for the person to pick.
 */
export function installableNames(preview: GithubSkillPreview): string[] {
  const alone = preview.skills.length === 1

  return preview.skills
    .filter((skill) => canInstall(skill) && (alone || verdictOf(skill) !== 'attention'))
    .map((skill) => skill.name)
    .slice(0, MAX_INSTALL_NAMES)
}

/** `owner/repo/path @ ref (abc1234)`: what was resolved, so the member sees the exact commit. */
export function previewSourceLabel(preview: GithubSkillPreview): string {
  const location = preview.subpath ? `${preview.repo}/${preview.subpath}` : preview.repo
  const ref = preview.ref ? ` @ ${preview.ref}` : ''

  return `${location}${ref} (${preview.commitSha.slice(0, 7)})`
}
