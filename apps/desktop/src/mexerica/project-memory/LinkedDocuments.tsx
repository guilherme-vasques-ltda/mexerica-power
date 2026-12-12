// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useQuery } from '@tanstack/react-query'

import { AppSelect } from '../../components/ui/select'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'
import { listDocuments } from '../drive/client'
import { useDriveEnabled } from '../drive/useDriveEnabled'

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
