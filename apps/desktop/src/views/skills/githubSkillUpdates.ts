import { t } from '../../i18n/index.ts'

import type { GithubSkillUpdate } from '../../../shared/types/plan-types.ts'

/** The update route accepts at most this many names per request. */
export const MAX_UPDATE_NAMES = 50

export const canUpdate = (update: GithubSkillUpdate): boolean =>
  update.status === 'update_available' && !update.problem && Boolean(update.latestCommit)

/** Modern servers send edited skills through their individual instruction review. */
export const needsInstructionReview = (update: GithubSkillUpdate): boolean =>
  Boolean(update.edited && update.reviewKey)

/** The snapshots the member saw in the bulk view, for unedited skills. */
export function reviewedSnapshots(
  updates: GithubSkillUpdate[],
  selected: string[],
): Record<string, string> {
  return Object.fromEntries(
    updates.flatMap((update) =>
      update.reviewKey && selected.includes(update.name) ? [[update.name, update.reviewKey]] : [],
    ),
  )
}

/** What an update would bring, in words. */
export function updateStatusText(update: Pick<GithubSkillUpdate, 'status' | 'changes'>): string {
  if (update.status === 'up_to_date') return t('Up to date')
  if (update.status === 'source_missing') return t('Source folder no longer exists')
  const { added, changed, removed } = update.changes

  return t('{added} added, {changed} changed, {removed} removed', {
    added: String(added.length),
    changed: String(changed.length),
    removed: String(removed.length),
  })
}

/** One line per file: `+` added, `~` changed and `-` removed. */
export const changedFileRows = ({ added, changed, removed }: GithubSkillUpdate['changes']) => [
  ...added.map((f) => `+ ${f}`),
  ...changed.map((f) => `~ ${f}`),
  ...removed.map((f) => `- ${f}`),
]

/** Update all: every skill with an update except those edited in Nuphos. */
export function defaultUpdateSelection(updates: GithubSkillUpdate[]): string[] {
  return updates
    .filter((u) => canUpdate(u) && !u.edited && !u.skipped)
    .map((u) => u.name)
    .slice(0, MAX_UPDATE_NAMES)
}

/** Selected skills whose edits in Nuphos the update would replace. */
export function editedSelected(updates: GithubSkillUpdate[], selected: string[]): string[] {
  return updates.filter((u) => u.edited && selected.includes(u.name)).map((u) => u.name)
}

/** The latest commit the member reviewed for each picked skill; the backend refuses others. */
export function reviewedCommits(
  updates: GithubSkillUpdate[],
  selected: string[],
): Record<string, string> {
  return Object.fromEntries(
    updates.flatMap((u) =>
      canUpdate(u) && !needsInstructionReview(u) && selected.includes(u.name) && u.latestCommit
        ? [[u.name, u.latestCommit]]
        : [],
    ),
  )
}

/** GitHub page of the installed folder at the installed commit. */
export function originUrl(origin: { repo: string; path: string; commitSha: string }): string {
  const segments = origin.path.split('/').filter(Boolean).map(encodeURIComponent)

  return `https://github.com/${origin.repo}/${['tree', origin.commitSha, ...segments].join('/')}`
}
