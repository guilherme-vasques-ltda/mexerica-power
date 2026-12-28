import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

/**
 * Delete on the left; Cancel and Create or Save on the right, at the end of the form. Cancel reads
 * Close when leaving gives up nothing of the project.
 */
export function FormActions({
  saved,
  editable,
  busy,
  canSave,
  justSaved,
  onDelete,
  onCancel,
  onSave,
}: {
  saved: boolean
  editable: boolean
  busy: boolean
  canSave: boolean
  justSaved: boolean
  onDelete: () => void
  onCancel: () => void
  onSave: () => void
}) {
  return (
    <div className="mt-6 flex items-center gap-2 border-t border-line-control/60 pt-4">
      {saved && editable && (
        <Button size="sm" variant="ghost" disabled={busy} onClick={onDelete}>
          {t('Delete project')}
        </Button>
      )}
      <div className="flex-1" />
      <Button size="sm" variant="secondary" disabled={busy} onClick={onCancel}>
        {editable && !justSaved ? t('Cancel') : t('Close')}
      </Button>
      {editable && (
        <Button size="sm" disabled={busy || !canSave} onClick={onSave}>
          {saved ? t('Save') : t('Create project')}
        </Button>
      )}
    </div>
  )
}
