// Where corrections show outside their page (MEP-2646): the way in from the deliverable, the count
// on its row in the list, and turning a comment into one.
import { ListTodo } from 'lucide-react'

import { Button } from '../../../components/ui/button'
import { toast } from '../../../components/ui/toast'
import { t } from '../../../i18n'

import { useCorrections } from './corrections'
import { openDeliverablesPage } from './navigation'

import type { DeliverableComment } from './comments'
import type { Deliverable, DeliverableSummary } from './contract'

type Props = { teamId: string; item: Deliverable }

export function CorrectionsButton({ teamId, item }: Props) {
  const { enabled, items } = useCorrections(teamId, item.projectId, item.id)
  const open = items.filter((row) => row.status === 'open').length

  if (!enabled) return null

  return (
    <Button
      size="sm"
      variant="secondary"
      onClick={() => openDeliverablesPage(teamId, item.projectId, item.id, 'corrections')}
    >
      <ListTodo className="size-3.5" aria-hidden />
      {open ? t('Corrections ({count})', { count: String(open) }) : t('Corrections')}
    </Button>
  )
}

/** How many problems one deliverable of the list still has, opening them. */
export function OpenCorrections({
  teamId,
  item,
  open,
}: {
  teamId: string
  item: DeliverableSummary
  open: number | undefined
}) {
  if (!open) return null

  return (
    <Button
      size="xs"
      variant="secondary"
      onClick={() => openDeliverablesPage(teamId, item.projectId, item.id, 'corrections')}
    >
      <ListTodo className="size-3.5 text-action-primary" aria-hidden />
      {t('To fix: {count}', { count: String(open) })}
    </Button>
  )
}

/** Turns a comment into a correction. The comment stays as it is, open or resolved. */
export function CommentCorrection({
  teamId,
  item,
  comment,
}: Props & { comment: DeliverableComment }) {
  const { enabled, list, items, canReport, report } = useCorrections(
    teamId,
    item.projectId,
    item.id,
  )

  if (!enabled || !list.isSuccess) return null
  if (items.some((row) => row.commentId === comment.id))
    return (
      <Button
        size="xs"
        variant="ghost"
        onClick={() => openDeliverablesPage(teamId, item.projectId, item.id, 'corrections')}
      >
        {t('See correction')}
      </Button>
    )
  if (!canReport) return null

  return (
    <Button
      size="xs"
      variant="ghost"
      disabled={report.isPending}
      onClick={() =>
        report.mutate(
          { id: crypto.randomUUID(), commentId: comment.id },
          {
            onSuccess: () => toast.success(t('Correction added. The comment stays as it is.')),
          },
        )
      }
    >
      {t('Turn into correction')}
    </Button>
  )
}
