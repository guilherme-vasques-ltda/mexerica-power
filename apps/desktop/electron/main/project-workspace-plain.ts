// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { t } from './i18n.ts'

import type {
  WorktreeRecord,
  WorkspaceSetRecord,
} from '../../src/mexerica/project-workspaces/contract.ts'

type StoredRecord = WorktreeRecord & { identity?: string | null }

export function changedSummary(count: number) {
  return count === 1 ? t('1 file changed') : t('{count} files changed', { count })
}

export function ignoredSummary(count: number) {
  if (count <= 0) return ''

  return count === 1
    ? t('1 file ignored by Git will also be deleted')
    : t('{count} files ignored by Git will also be deleted', { count })
}

export function aheadSummary(ahead: number | null) {
  if (ahead === null) return t('Could not count the changes waiting to be added')
  if (ahead === 1) return t('1 change ready to add to the main project')

  return t('{count} changes ready to add to the main project', { count: ahead })
}

export function plainWorktree({ identity: _identity, ...record }: StoredRecord): WorktreeRecord {
  return record
}

export function plainSet(
  set: Omit<WorkspaceSetRecord, 'members'> & { members: StoredRecord[] },
): WorkspaceSetRecord {
  return { ...set, members: set.members.map(plainWorktree) }
}
