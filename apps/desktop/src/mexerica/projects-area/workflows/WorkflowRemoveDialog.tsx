import { AppAlertDialog } from '../../../components/ui/alert-dialog'
import { t } from '../../../i18n'

import type { Workflow } from './model'

export function WorkflowRemoveDialog({
  workflow,
  open,
  onConfirm,
  onClose,
}: {
  workflow: Workflow
  open: boolean
  onConfirm: () => Promise<void>
  onClose: () => void
}) {
  return (
    <AppAlertDialog
      open={open}
      destructive
      title={t('Remove “{name}”?', { name: workflow.name })}
      description={t('The workflow is removed. This cannot be undone.')}
      confirmLabel={t('Remove workflow')}
      onConfirm={onConfirm}
      onClose={onClose}
    />
  )
}
