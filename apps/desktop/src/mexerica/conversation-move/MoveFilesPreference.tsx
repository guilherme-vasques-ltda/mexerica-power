import { Switch } from '../../components/ui/Switch'
import { t } from '../../i18n'

import { setCarryFilesSetting, useCarryFilesSetting } from './preference'

/** Local setting card: whether a conversation moved to another computer takes its own files. */
export function MoveFilesPreference() {
  const enabled = useCarryFilesSetting()
  const title = t("Bring the conversation's files when moving")
  const description = t(
    'When you move a conversation without a project to another computer, its files go along (up to 500 files or 200 MB).',
  )

  return (
    <section className="mt-8">
      <h2 className="mb-2 text-[13px] font-semibold text-main">{t('Conversations')}</h2>
      <div className="flex items-start justify-between gap-4 rounded-lg border border-line-control/70 bg-surface px-4 py-3.5">
        <div>
          <span className="text-[13px] text-main">{title}</span>
          <p className="mt-0.5 text-[12px] text-tertiary">{description}</p>
        </div>
        <Switch label={title} checked={enabled} onChange={setCarryFilesSetting} />
      </div>
    </section>
  )
}
