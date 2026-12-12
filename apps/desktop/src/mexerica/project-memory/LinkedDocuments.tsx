// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { AppSelect } from '../../components/ui/select'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'
import { listDocuments } from '../drive/client'
import { useDriveEnabled } from '../drive/useDriveEnabled'

import { roleLabel, sharedLabel, useSharedDirectory } from './shared'

export function LinkedDocument({
  teamId,
  wiki,
  value,
  onChange,
}: {
  teamId: string
  wiki: boolean
  value: string
  onChange: (id: string) => void
}) {
  const user = useCurrentUser()
  const enabled = useDriveEnabled()
  const docs = useQuery(
    {
      queryKey: [...queryKeys.team(teamId), 'drive', user?.id, 'list', wiki, ''],
      queryFn: () => listDocuments(teamId, wiki),
      gcTime: 0,
      staleTime: 0,
      enabled: enabled && Boolean(user),
    },
    queryClient,
  )

  if (!enabled && !value) return null
  const entries = (docs.isError ? [] : (docs.data ?? [])).filter(
    (doc) => !doc.archived && (wiki || (doc.scope === 'personal' && doc.ownerId === user?.id)),
  )
  const label = wiki ? t('Published Wiki page') : t('Personal Drive document')

  return (
    <div className="min-w-0 space-y-1">
      <div>{label}</div>
      <AppSelect
        size="sm"
        ariaLabel={label}
        value={value}
        onValueChange={onChange}
        options={[
          { value: '', label: t('None') },
          ...(value && !entries.some((doc) => doc.id === value)
            ? [{ value, label: docs.isLoading ? t('Loading…') : t('Unavailable'), disabled: true }]
            : []),
          ...entries.map((doc) => ({
            value: doc.id,
            label: doc.title,
            description: doc.folder || undefined,
          })),
        ]}
      />
    </div>
  )
}

export function LinkedSharedProject({
  teamId,
  value,
  onChange,
}: {
  teamId: string
  value?: string
  onChange: (id?: string) => void
}) {
  const [choosing, choose] = useState(Boolean(value))
  const list = useSharedDirectory(teamId, choosing)
  const label = t('Link a synced project')

  if (!choosing)
    return (
      <Button size="sm" variant="secondary" onClick={() => choose(true)}>
        {label}
      </Button>
    )
  const items = list.isError ? [] : (list.data?.items ?? [])

  return (
    <div className="space-y-1">
      <div>{label}</div>
      <AppSelect
        size="sm"
        ariaLabel={label}
        value={value ?? ''}
        onValueChange={(id) => onChange(id || undefined)}
        options={[
          { value: '', label: t('None') },
          ...(value && !items.some((item) => item.id === value)
            ? [{ value, label: list.isLoading ? t('Loading…') : t('Unavailable'), disabled: true }]
            : []),
          ...items.map((item) => ({
            value: item.id,
            label: sharedLabel(item),
            description: roleLabel(item.role),
          })),
        ]}
      />
      <p className="text-xs leading-relaxed text-secondary">
        {t(
          'Private tasks read the latest synced notes and decisions. Manage access in Memories. Local notes stay on this device.',
        )}
      </p>
      {list.isError && (
        <Button variant="ghost" size="xs" onClick={() => void list.refetch()}>
          {t('Retry')}
        </Button>
      )}
    </div>
  )
}
