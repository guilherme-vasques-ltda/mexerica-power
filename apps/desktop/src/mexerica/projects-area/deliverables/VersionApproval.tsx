import { useMutation } from '@tanstack/react-query'
import clsx from 'clsx'
import { MessageSquare } from 'lucide-react'

import { Button } from '../../../components/ui/button'
import { toast } from '../../../components/ui/toast'
import { useCurrentUser } from '../../../hooks/useCurrentUser'
import { t } from '../../../i18n'
import { useTeamMembers } from '../../../lib/bindingAccess'
import { queryClient } from '../../../lib/query/client'

import { ApprovedCopy } from './ApprovedCopy'
import { decideApproval } from './history'
import { authorName, commentDateLabel } from './labels'
import { deliverableKeys } from './queries'

import type { Deliverable } from './contract'
import type { DeliverableVersion } from './history'

export function ApprovalLabel({
  teamId,
  approval,
}: {
  teamId: string
  approval: NonNullable<DeliverableVersion['approval']>
}) {
  const members = useTeamMembers(teamId)
  const userId = useCurrentUser()?.id ?? ''

  return (
    <span>
      {t('Approved')} · {authorName({ by: 'person', userId: approval.userId }, userId, members)} ·{' '}
      {commentDateLabel(approval.at)}
    </span>
  )
}

export function Approval({
  teamId,
  item,
  version,
}: {
  teamId: string
  item: Deliverable
  version: DeliverableVersion
}) {
  const userId = useCurrentUser()?.id ?? ''
  const change = useMutation(
    {
      mutationFn: () => decideApproval(teamId, item.projectId, item.id, version),
      onSettled: () =>
        queryClient.invalidateQueries({
          queryKey: deliverableKeys.versions(teamId, userId, item.projectId, item.id),
        }),
      onError: (error) =>
        toast.apiError(t('This deliverable changed elsewhere. Close and open it again.'), error),
    },
    queryClient,
  )

  return (
    <section className="space-y-2">
      <h2 className="font-medium wrap-anywhere">
        {version.title} · v{version.revision}
      </h2>
      <div className="max-h-80 overflow-auto rounded-lg border border-line p-3 whitespace-pre-wrap wrap-anywhere">
        {version.content}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {version.approval && <ApprovalLabel teamId={teamId} approval={version.approval} />}
        {item.canManage && version.approval && !version.link && (
          <ApprovedCopy key={version.approval.id} item={item} teamId={teamId} version={version} />
        )}
        {version.link ? (
          <span>{t('External links may change and are left out.')}</span>
        ) : item.canManage ? (
          <Button
            size="sm"
            variant={version.approval ? 'secondary' : 'primary'}
            disabled={change.isPending}
            onClick={() => change.mutate()}
          >
            {version.approval ? t('Revoke') : t('Approve this version')}
          </Button>
        ) : (
          <span>{t('Read only')}</span>
        )}
      </div>
    </section>
  )
}

export function VersionList({
  approvals,
  rows,
  current,
  chosen,
  who,
  onPick,
  onOpenConversation,
}: {
  approvals: boolean
  rows: DeliverableVersion[]
  current: number
  chosen: number | null
  who: (row: DeliverableVersion) => string
  onPick: (revision: number) => void
  onOpenConversation: (sessionId: string) => void
}) {
  return (
    <ol className="shrink-0 space-y-1 md:w-[240px]" aria-label={t('Version history')}>
      {rows.map((row) => (
        <li key={row.revision}>
          <button
            type="button"
            aria-current={row.revision === chosen ? 'true' : undefined}
            disabled={!approvals && row.revision === current}
            onClick={() => onPick(row.revision)}
            className={clsx(
              'w-full rounded-lg px-2.5 py-2 text-start outline-none transition-colors hover:bg-state-hover focus-visible:ring-1 focus-visible:ring-line-focus disabled:cursor-default disabled:hover:bg-transparent',
              row.revision === chosen && 'bg-state-selected',
            )}
          >
            <span className="block text-[12.5px] font-medium">
              {row.revision === current
                ? t('Current version · v{n}', { n: row.revision })
                : `v${String(row.revision)}`}
              {approvals && row.approval && ` · ${t('Approved')}`}
            </span>
            <span className="block text-[11.5px] text-tertiary">
              {who(row)} · {commentDateLabel(row.createdAt)}
            </span>
          </button>
          {row.author.sessionId && (
            <Button
              size="xs"
              variant="ghost"
              onClick={() => onOpenConversation(row.author.sessionId ?? '')}
            >
              <MessageSquare className="size-3" aria-hidden />
              {t('Open conversation')}
            </Button>
          )}
        </li>
      ))}
    </ol>
  )
}
