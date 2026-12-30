import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'

import { AppAlertDialog } from '../../../components/ui/alert-dialog'
import { Button } from '../../../components/ui/button'
import { useCurrentUser } from '../../../hooks/useCurrentUser'
import { t } from '../../../i18n'
import { queryClient } from '../../../lib/query/client'

import { updateSalesCorrection } from './correction-client'
import { notifyWorkflowError } from './errors'
import { runDateLabel } from './labels'
import { refreshWorkflows } from './queries'
import { SalesCorrectionRule } from './SalesCorrectionRule'

import type { CorrectionContext } from './CorrectionReview'

export function AppliedSalesCorrection({
  context,
  canEdit,
}: {
  context: CorrectionContext
  canEdit: boolean
}) {
  const { teamId, projectId, userId, workflow } = context
  const { correction } = workflow
  const ownerName = useCurrentUser()?.name?.trim() || t('You')
  const [confirmation, setConfirmation] = useState<number | null>(null)
  const refresh = () => refreshWorkflows(teamId, userId, projectId)
  const restore = useMutation(
    {
      mutationFn: (revision: number) =>
        updateSalesCorrection(teamId, projectId, workflow.id, { action: 'restore', revision }),
      onSuccess: refresh,
      onError: async (error: unknown) => {
        notifyWorkflowError(error, t('Could not change the workflow'), true)
        await refresh()
      },
    },
    queryClient,
  )

  if (correction?.state !== 'applied') return null
  const mine = correction.by === userId && workflow.createdBy === userId

  return (
    <div className="space-y-2 px-4 pb-3 text-[12px] text-secondary">
      <p>
        {mine
          ? t('Sales correction enabled by {name} on {date}.', {
              name: ownerName,
              date: runDateLabel(correction.at),
            })
          : t('Sales correction is on.')}
      </p>
      <SalesCorrectionRule />
      {mine && canEdit && (
        <>
          <Button
            size="xs"
            variant="secondary"
            disabled={restore.isPending}
            onClick={() => setConfirmation(workflow.revision)}
          >
            {t('Restore original instructions')}
          </Button>
          <AppAlertDialog
            open={confirmation !== null}
            title={t('Restore original instructions')}
            description={t('Future runs will use the original instructions.')}
            confirmLabel={t('Restore original instructions')}
            onClose={() => setConfirmation(null)}
            onConfirm={async () => {
              if (confirmation !== null)
                await restore.mutateAsync(confirmation).catch(() => undefined)
            }}
          />
        </>
      )}
    </div>
  )
}
