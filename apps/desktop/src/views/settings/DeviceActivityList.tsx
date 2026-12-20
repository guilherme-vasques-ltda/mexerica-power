// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import clsx from 'clsx'
import { RotateCw as RotateCwIcon } from 'lucide-react'
import { useEffect } from 'react'

import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { UiIcon } from '../../components/ui/ui-icon'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { useDeviceAuditQuery } from '../../lib/query/account'
import { ActivityRow } from '../../mexerica/local-activity/ActivityRow'
import { useBotNames } from '../../mexerica/local-activity/use-bot-names'

import { LoadFailed } from './shared'

import type { ReactNode } from 'react'

const EMPTY_CLASSES =
  'rounded-lg border border-line-control/60 bg-surface p-4 text-[13px] text-tertiary'

export function DeviceActivityList({
  currentTeamId,
  onOpenConversation,
}: {
  currentTeamId?: string
  onOpenConversation?: (sessionId: string) => void
}) {
  const audit = useDeviceAuditQuery()
  const botName = useBotNames(currentTeamId)
  const userId = useCurrentUser()?.id
  const entries = audit.data?.pages.flatMap((page) => page.entries) ?? null
  const loading = audit.isFetching

  useEffect(() => {
    if (audit.error) toast.apiError(t('Could not load recent activity'), audit.error)
  }, [audit.error])

  let body: ReactNode

  if (entries === null) {
    body = audit.isError ? (
      <LoadFailed
        message={t('Couldn’t load recent activity.')}
        onRetry={() => void audit.refetch()}
      />
    ) : (
      <p className={EMPTY_CLASSES}>{t('Loading…')}</p>
    )
  } else if (entries.length === 0) {
    body = <p className={EMPTY_CLASSES}>{t('No Bot has used this computer yet.')}</p>
  } else {
    body = (
      <>
        <div className="overflow-hidden rounded-lg border border-line-control/60">
          {entries.map((entry) => (
            <ActivityRow
              key={entry.id}
              entry={entry}
              botName={entry.teamId === currentTeamId ? botName(entry.sessionId) : null}
              askedByYou={entry.actorUserId === userId}
              canOpenConversation={entry.teamId === currentTeamId}
              onOpenConversation={onOpenConversation}
            />
          ))}
        </div>
        {audit.hasNextPage && (
          <div className="mt-2 flex justify-center">
            <Button
              variant="ghost"
              size="sm"
              disabled={loading}
              onClick={() => void audit.fetchNextPage()}
            >
              {audit.isFetchingNextPage ? t('Loading…') : t('Load more')}
            </Button>
          </div>
        )}
      </>
    )
  }

  return (
    <div>
      <div className="mb-2 flex items-center justify-between">
        <span className="text-[13px] font-semibold text-main">{t('Recent activity')}</span>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={t('Refresh recent activity')}
          disabled={loading}
          onClick={() => void audit.refetch()}
        >
          <UiIcon
            size={16}
            icon={RotateCwIcon}
            className={clsx('h-4 w-4', loading && 'animate-spin')}
          />
        </Button>
      </div>
      {body}
      <p className="mt-2 text-[11px] text-tertiary">
        {t(
          'Kept for 90 days. What came back is not saved, and passwords in the details are hidden when spotted.',
        )}
      </p>
    </div>
  )
}
