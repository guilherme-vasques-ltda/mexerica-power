import { CheckCheck, CircleOff } from 'lucide-react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { taskCompletionChoice } from './sidebarLifecycleItems'

import type { TaskCompletionAction } from '../../../shared/mexerica/task-completion.ts'
import type { ConversationLifecycle } from './contract'

/** Under a Task's lifecycle buttons: why it is done, and Never or Allow for this Task. */
export function TaskCompletionNote({
  lifecycle,
  enabled,
  pending,
  onAction,
}: {
  lifecycle: ConversationLifecycle
  enabled: boolean
  pending: boolean
  onAction: (action: TaskCompletionAction) => void
}) {
  const auto = lifecycle.automaticCompletion
  const choice = taskCompletionChoice(lifecycle, enabled)
  let text: string | null = null

  if (auto?.completedAt) text = t('Completed on its own when its pull request was merged.')
  else if (auto?.never) text = t('This Task is never completed on its own.')

  if (!text && !choice) return null
  const allow = choice?.automaticCompletion === 'allow'
  const Icon = allow ? CheckCheck : CircleOff

  return (
    <div className="flex basis-full flex-wrap items-center gap-2" data-task-completion>
      {text && <span className="text-[12px] text-secondary">{text}</span>}
      {choice && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={pending}
          onClick={() => onAction(choice)}
        >
          <Icon aria-hidden className="size-3.5" />
          {allow ? t('Allow auto-complete') : t('Never auto-complete')}
        </Button>
      )}
    </div>
  )
}
