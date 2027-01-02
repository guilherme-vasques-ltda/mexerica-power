// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Switch } from '../../components/ui/Switch'
import { t } from '../../i18n'
import { setPromptLinkEnabled, usePromptLinkEnabled } from '../prompt-link/preference'

/** Appearance group: whether links ready to copy fill a task request. */
export function PromptLinkPreference() {
  const enabled = usePromptLinkEnabled()
  const description = t(
    'Lets copied links fill a task request for you to review before sending. Nothing is sent on its own.',
  )

  return (
    <fieldset className="mt-8">
      <legend className="mb-1.5 text-[12.5px] font-medium text-secondary">
        {t('Ready-to-send request links')}
      </legend>
      <div className="flex items-center justify-between gap-4">
        <span className="text-[13px] text-main">{description}</span>
        <Switch label={description} checked={enabled} onChange={setPromptLinkEnabled} />
      </div>
    </fieldset>
  )
}
