import { Switch } from '../../components/ui/Switch'
import { t } from '../../i18n'
import { setCarryFilesSetting, useCarryFilesSetting } from './preference'

/** Appearance group: whether a conversation moved to another computer takes its own files. */
export function MoveFilesPreference() {
  const enabled = useCarryFilesSetting()
  const title = t("Bring the conversation's files when moving")
  const description = t(
    'When a conversation without a project moves to another computer, its own files go too (up to 200 MB).',
  )

  return (
    <fieldset className="mt-8">
      <legend className="mb-1.5 text-[12.5px] font-medium text-secondary">
        {t('Conversations')}
      </legend>
      <div className="flex items-start justify-between gap-4">
        <div>
          <span className="text-[13px] text-main">{title}</span>
          <p className="mt-0.5 text-[12px] text-tertiary">{description}</p>
        </div>
        <Switch label={title} checked={enabled} onChange={setCarryFilesSetting} />
      </div>
    </fieldset>
  )
}
