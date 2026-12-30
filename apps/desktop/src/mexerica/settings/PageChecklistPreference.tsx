import { Switch } from '../../components/ui/Switch'
import { t } from '../../i18n'
import { pageChecklist } from '../prototypes/checklist-preference'

export function PageChecklistPreference() {
  const enabled = pageChecklist.use()
  const description = t('Show checklists in private page previews.')

  return (
    <div className="mt-8 flex items-center justify-between gap-4">
      <span className="text-[13px] text-main">{description}</span>
      <Switch label={description} checked={enabled} onChange={pageChecklist.set} />
    </div>
  )
}
