import { useQuery } from '@tanstack/react-query'
import { Users } from 'lucide-react'
import { useEffect } from 'react'

import { EmptyState } from '../../components/EmptyState'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { peopleCapabilityQuery, peopleKeys, peopleSnapshotQuery } from './client'
import { dropScopeDrafts } from './drafts'
import { denied } from './labels'
import { PeopleContent } from './PeopleContent'

import type { PeopleScope } from './contract'

type Props = { scope: PeopleScope }

export function PersonalPeoplePage({ scope }: Props) {
  return <ScopedPeople key={JSON.stringify(peopleKeys.all(scope))} scope={scope} />
}

function ScopedPeople({ scope }: Props) {
  const access = useQuery(peopleCapabilityQuery(scope), queryClient)
  const snapshot = useQuery(
    { ...peopleSnapshotQuery(scope), enabled: access.data != null },
    queryClient,
  )
  const refused = access.data === null || denied(snapshot.error)

  useEffect(() => {
    if (refused) dropScopeDrafts(scope)
  }, [refused, scope])

  if (refused)
    return (
      <EmptyState
        icon={Users}
        title={t('People')}
        description={t('People is not available for this account in this team.')}
      />
    )
  if (!snapshot.data && (access.isError || snapshot.isError))
    return (
      <EmptyState
        icon={Users}
        title={t('People')}
        description={t('Could not load your people. Check your connection.')}
        primaryAction={{
          label: t('Try again'),
          onClick: () => void queryClient.invalidateQueries({ queryKey: peopleKeys.all(scope) }),
        }}
      />
    )
  if (!snapshot.data)
    return (
      <p role="status" className="p-6 text-[13px] text-secondary">
        {t('Loading people…')}
      </p>
    )

  return (
    <PeopleContent
      scope={scope}
      people={snapshot.data.people}
      teamName={access.data?.teamName}
      extras={access.data?.extras ?? false}
      history={access.data?.history ?? false}
      offline={access.isError || snapshot.isError}
    />
  )
}
