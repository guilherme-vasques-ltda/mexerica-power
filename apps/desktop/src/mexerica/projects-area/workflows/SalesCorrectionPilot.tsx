import { useMutation } from '@tanstack/react-query'

import { Modal } from '../../../components/Modal'
import { Button } from '../../../components/ui/button'
import { t } from '../../../i18n'
import { queryClient } from '../../../lib/query/client'
import { ModalBody, ModalFooter } from '../../dialog/ModalLayout'

import { isWorkflowConflict } from './client'
import { rehearseSalesCorrection, updateSalesCorrection } from './correction-client'
import { notifyWorkflowError } from './errors'
import { refreshWorkflows } from './queries'
import { SalesCorrectionRule } from './SalesCorrectionRule'

import type { CorrectionContext } from './CorrectionReview'
import type { CorrectionExample } from './model'

function Example({
  title,
  sample,
  removed,
}: {
  title: string
  sample: CorrectionExample
  removed: number
}) {
  return (
    <section className="space-y-2">
      <h3 className="font-medium text-main">{title}</h3>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {(['before', 'after'] as const).map((side) => (
          <div key={side}>
            <p className="font-medium">{side === 'before' ? t('Before') : t('After')}</p>
            <pre
              dir="ltr"
              className="overflow-auto whitespace-pre-wrap break-words rounded-md bg-surface-sunken p-2"
            >
              {sample[side]}
            </pre>
          </div>
        ))}
      </div>
      <p>{t('{count} rows removed', { count: removed })}</p>
    </section>
  )
}

export function SalesCorrectionPilot({
  context,
  runId,
}: {
  context: CorrectionContext
  runId: string
}) {
  const { teamId, projectId, userId, workflow } = context
  const { id, revision } = workflow
  const refresh = () => refreshWorkflows(teamId, userId, projectId)
  const rehearse = useMutation(
    {
      mutationFn: () => rehearseSalesCorrection(teamId, projectId, id, revision, runId),
      onError: (error: unknown) => {
        notifyWorkflowError(error, t('Could not change the workflow'), true)
        if (isWorkflowConflict(error)) void refresh()
      },
    },
    queryClient,
  )
  const apply = useMutation(
    {
      mutationFn: () =>
        updateSalesCorrection(teamId, projectId, id, { action: 'apply', revision, runId }),
      onSuccess: async () => {
        rehearse.reset()
        await refresh()
      },
      onError: async (error: unknown) => {
        rehearse.reset()
        notifyWorkflowError(error, t('Could not change the workflow'), true)
        await refresh()
      },
    },
    queryClient,
  )
  const preview = rehearse.data

  return (
    <>
      <Button
        size="xs"
        variant="secondary"
        disabled={rehearse.isPending || apply.isPending}
        onClick={() => rehearse.mutate()}
      >
        {rehearse.isPending ? t('Loading…') : t('Test on a copy')}
      </Button>
      {preview && (
        <Modal
          open
          title={t('Test on a copy')}
          width={640}
          onClose={apply.isPending ? undefined : rehearse.reset}
          footer={
            <ModalFooter>
              <Button size="sm" variant="ghost" disabled={apply.isPending} onClick={rehearse.reset}>
                {t('Cancel')}
              </Button>
              <Button size="sm" disabled={apply.isPending} onClick={() => apply.mutate()}>
                {apply.isPending ? t('Saving…') : t('Use for future runs')}
              </Button>
            </ModalFooter>
          }
        >
          <ModalBody className="space-y-4 text-[13px] text-secondary">
            <SalesCorrectionRule />
            <Example title={t('Normal example')} sample={preview.normal} removed={0} />
            <Example
              title={t('Example with a repeated header')}
              sample={preview.duplicate}
              removed={1}
            />
          </ModalBody>
        </Modal>
      )}
    </>
  )
}
