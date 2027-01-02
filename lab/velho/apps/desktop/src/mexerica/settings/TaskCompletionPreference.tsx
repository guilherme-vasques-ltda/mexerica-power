import { Button } from '../../components/ui/button'
import { Switch } from '../../components/ui/Switch'
import { t } from '../../i18n'
import {
  useSetTaskCompletionPreference,
  useTaskCompletionPreference,
} from '../conversation-lifecycle/taskCompletion'

/** Account setting, on every device: a Task leaves Active once its pull request is merged. */
export function TaskCompletionPreference() {
  const preference = useTaskCompletionPreference()
  const save = useSetTaskCompletionPreference()
  const label = t('Complete Tasks when their pull request is merged')
  const data = preference.data
  const checked = save.isPending ? save.variables : data?.supported === true && data.enabled
  let reason = t(
    'The Task only leaves your Active list, without being archived, on all your devices.',
  )

  if (preference.isError) reason = t('Could not load this setting.')
  else if (data && !data.supported) reason = t('Your server does not offer this yet.')

  return (
    <div className="mt-3 flex items-center justify-between gap-4" data-task-completion-setting>
      <div className="min-w-0">
        <p className="text-[13px] text-main">{label}</p>
        <p className="text-[12px] text-tertiary">{reason}</p>
        {preference.isError && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="mt-1"
            onClick={() => void preference.refetch()}
          >
            {t('Try again')}
          </Button>
        )}
      </div>
      <Switch
        label={label}
        checked={checked}
        disabled={!data?.supported || save.isPending}
        onChange={(next) => save.mutate(next)}
      />
    </div>
  )
}
