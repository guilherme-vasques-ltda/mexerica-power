import { useQuery } from '@tanstack/react-query'

import { Button } from '../../../components/ui/button'
import { useCurrentUser } from '../../../hooks/useCurrentUser'
import { t } from '../../../i18n'
import { queryClient } from '../../../lib/query/client'

import { isDeliverableMissing } from './client'
import { KIND_ICONS, kindLabel } from './labels'
import { openDeliverablesPage } from './navigation'
import { deliverableQuery, useDeliverablesEnabled } from './queries'
import { ShortcutButton } from './ShortcutButton'

/** In a conversation, the project deliverable the Agent saved: opens the same page the project
 *  does, and may go to the reader's Drive as a shortcut (MEP-2645). */
export function DeliverableCard({
  teamId,
  projectId,
  deliverableId,
}: {
  teamId: string
  projectId: string
  deliverableId: string
}) {
  const enabled = useDeliverablesEnabled(teamId)
  const userId = useCurrentUser()?.id ?? ''
  const query = useQuery(
    {
      ...deliverableQuery(teamId, userId, projectId, deliverableId),
      enabled: enabled && Boolean(userId),
      refetchInterval: 60_000,
    },
    queryClient,
  )
  const item = query.isError ? undefined : query.data
  const Icon = KIND_ICONS[item?.kind ?? 'file']

  return (
    <div className="flex w-full max-w-[520px] flex-wrap items-center gap-3 rounded-xl border border-line-control bg-main px-4 py-3">
      <Icon aria-hidden className="size-4 shrink-0 text-tertiary" />
      <span className="min-w-0 flex-1 basis-40">
        <span className="block truncate text-[13px] font-medium text-main">
          {item?.title ?? t('Deliverable')}
        </span>
        <span className="block truncate text-[12px] text-tertiary">
          {item
            ? `${kindLabel(item.kind)} · v${String(item.revision)}`
            : isDeliverableMissing(query.error) && t('Not available')}
        </span>
      </span>
      {item && (
        <span className="flex flex-wrap gap-2">
          <ShortcutButton teamId={teamId} projectId={projectId} deliverableId={deliverableId} />
          <Button
            size="sm"
            variant="secondary"
            onClick={() => openDeliverablesPage(teamId, projectId, deliverableId)}
          >
            {t('Open')}
          </Button>
        </span>
      )}
    </div>
  )
}
