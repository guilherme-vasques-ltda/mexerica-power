import { Scale, X } from 'lucide-react'

import { Button } from '../../../components/ui/button'
import { IconButton } from '../../../components/ui/icon-button'
import { t } from '../../../i18n'

import { CouncilCard } from './CouncilCard'
import { addCouncilPlan } from './composer'
import { CouncilReadFailed } from './CouncilReadFailed'
import { councilStatus } from './labels'
import { useCouncilRequest, useCouncilRequests } from './queries'

import type { CouncilScope } from '../../../../shared/mexerica/council'

export function CouncilTowerList({
  scope,
  selected,
  onOpen,
}: {
  scope: CouncilScope
  selected?: string
  onOpen: (id: string) => void
}) {
  const query = useCouncilRequests(scope)

  if (query.isError) return <CouncilReadFailed onRetry={() => void query.refetch()} />
  if (query.isPending)
    return (
      <p aria-busy className="my-2 text-[12px] text-secondary">
        {t('Loading…')}
      </p>
    )
  if (!query.data.length) return null

  return (
    <section aria-label={t('Berga Council')} className="my-2 space-y-1">
      <h3 className="flex items-center gap-2 px-2 py-1 text-[13px] font-semibold">
        <Scale aria-hidden className="size-4 shrink-0 text-link" />
        {t('Berga Council')}
      </h3>
      <ul className="space-y-1">
        {query.data.map((entry) => (
          <li key={entry.id}>
            <Button
              size="sm"
              variant={selected === entry.id ? 'secondary' : 'ghost'}
              aria-current={selected === entry.id || undefined}
              className="h-auto w-full min-w-0 flex-col items-start gap-1 px-2 py-1.5 text-start whitespace-normal"
              onClick={() => onOpen(entry.id)}
            >
              <span className="min-w-0 wrap-anywhere">{entry.question}</span>
              <span className="text-[12px] text-secondary">
                {entry.reviewDue ? t('Review decision') : councilStatus(entry.status)}
              </span>
            </Button>
          </li>
        ))}
      </ul>
    </section>
  )
}

export function CouncilTowerDetail({
  scope,
  id,
  onClose,
  onOpenSession,
}: {
  scope: CouncilScope
  id: string
  onClose: () => void
  onOpenSession: (id: string) => void
}) {
  const query = useCouncilRequest(scope, id)
  const entry = query.isError ? undefined : query.data

  return (
    <section className="grid gap-3">
      <header className="flex items-center justify-between gap-2">
        <h2 className="text-[18px] font-semibold">{t('Berga Council')}</h2>
        <IconButton
          label={t('Close details')}
          onClick={onClose}
          icon={<X aria-hidden size={16} />}
        />
      </header>
      {query.isError && <CouncilReadFailed onRetry={() => void query.refetch()} />}
      {query.isPending && (
        <p aria-busy className="text-[12px] text-secondary">
          {t('Loading…')}
        </p>
      )}
      {entry && (
        <CouncilCard
          key={JSON.stringify([entry.id, entry.version])}
          {...scope}
          request={entry}
          onOpenOrigin={() => onOpenSession(entry.originSessionId)}
          onPreparePlan={(approved) => {
            addCouncilPlan(approved)
            onOpenSession(approved.originSessionId)
          }}
        />
      )}
    </section>
  )
}
