import { Switch } from '../../components/ui/Switch'
import { t } from '../../i18n'
import { setLiveReplyEnabled, useLiveReplyEnabled } from '../live-reply/preference'

/** Appearance group: whether a Bot's reply shows in its owner's chat while it is written. */
export function LiveReplyPreference() {
  const shown = useLiveReplyEnabled()
  const description = t(
    "Shows the Bot's reply in your chat with it while it is still being written.",
  )

  return (
    <fieldset className="mt-8">
      <legend className="mb-1.5 text-[12.5px] font-medium text-secondary">
        {t('Replies as they are written')}
      </legend>
      <div className="flex items-center justify-between gap-4">
        <span className="text-[13px] text-main">{description}</span>
        <Switch label={description} checked={shown} onChange={setLiveReplyEnabled} />
      </div>
    </fieldset>
  )
}
