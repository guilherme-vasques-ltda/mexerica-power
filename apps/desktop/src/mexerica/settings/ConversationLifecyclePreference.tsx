import { Switch } from '../../components/ui/Switch'
import { t } from '../../i18n'
import {
  setConversationLifecycleEnabled,
  useConversationLifecycleEnabled,
} from '../conversation-lifecycle/preference'

import { TaskCompletionPreference } from './TaskCompletionPreference'

/** Appearance group: whether conversations and tasks offer Done for now, Snooze and their filters. */
export function ConversationLifecyclePreference() {
  const shown = useConversationLifecycleEnabled()
  const description = t('Shows Done for now, Snooze and the Active, Snoozed and Done filters.')

  return (
    <fieldset className="mt-8">
      <legend className="mb-1.5 text-[12.5px] font-medium text-secondary">
        {t('Conversations')}
      </legend>
      <div className="flex items-center justify-between gap-4">
        <span className="text-[13px] text-main">{description}</span>
        <Switch label={description} checked={shown} onChange={setConversationLifecycleEnabled} />
      </div>
      <TaskCompletionPreference />
    </fieldset>
  )
}
