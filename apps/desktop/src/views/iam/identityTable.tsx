import clsx from 'clsx'
import { useCallback, useState } from 'react'

import { t } from '../../i18n'
import { formatAge } from '../../utils'

import { AccessMembersAvatarGroup } from './AccessMembersAvatarGroup'
import { accessSortValue } from './common'

import type { Column } from '../../components/Table'
import type { BindingAccess, TeamMember } from '../../types'

/** Shows an access change at once, until the list is read again. */
export function useAccessOverrides(onAccessChanged: () => void) {
  const [overrides, setOverrides] = useState<Record<string, BindingAccess>>({})
  const setAccess = useCallback(
    (id: string, access: BindingAccess) => {
      setOverrides((prev) => ({ ...prev, [id]: access }))
      onAccessChanged()
    },
    [onAccessChanged],
  )

  return { overrides, setAccess }
}

/** The Access, Age and members columns of a team's bound cloud identities. */
export function identityColumns<T extends { canUse?: boolean; createdAt?: string }>(
  accessOf: (row: T) => BindingAccess | undefined,
  members: TeamMember[],
  resourceLabel: 'role' | 'service account',
): Column<T>[] {
  return [
    {
      key: 'access',
      header: t('Access'),
      width: 110,
      sortAccessor: (r) => r.canUse !== false,
      render: (r) => (
        <span
          className={clsx(
            'text-[11px] font-medium px-1.5 py-0.5 rounded',
            r.canUse === false ? 'bg-error/15 text-error' : 'bg-success/15 text-success',
          )}
        >
          {r.canUse === false ? t('Denied') : t('Allowed')}
        </span>
      ),
    },
    {
      key: 'age',
      header: t('Age'),
      width: 110,
      sortAccessor: (r) => r.createdAt ?? '',
      render: (r) => (
        <span className="text-tertiary">
          {r.createdAt ? t('{age} ago', { age: formatAge(r.createdAt) }) : '—'}
        </span>
      ),
    },
    {
      key: 'members',
      header: '',
      width: 220,
      sortAccessor: (r) => accessSortValue(accessOf(r)?.memberAllowList, members),
      render: (r) => (
        <AccessMembersAvatarGroup
          allowList={accessOf(r)?.memberAllowList}
          members={members}
          resourceLabel={resourceLabel}
        />
      ),
    },
  ]
}
