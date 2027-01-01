import { api } from '../../api'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { runtimeAllows, runtimeTypingIn } from '../../lib/runtimeExecution'

import type { RuntimeExecution } from '../../lib/runtimeExecution'

/** Stop for the private chat with the person's own Agent, only while it works on this chat. */
export function useBotChatStop({
  teamId,
  channelId,
  bot,
  owned,
  state,
}: {
  teamId: string
  channelId: string
  bot: string | null | undefined
  owned: boolean
  state: RuntimeExecution | undefined
}) {
  return {
    canStop:
      Boolean(bot) && owned && runtimeTypingIn(state, channelId) && runtimeAllows(state, 'cancel'),
    onStop: () => {
      if (!bot) return
      const failed = (error?: unknown) =>
        toast.apiError(t('Could not send the stop request'), error, {
          fallback: t('Check your connection and try again.'),
          dedupe: false,
        })

      api.agentCancelRuntime(bot, teamId).then(({ ok }) => {
        if (!ok) failed()
      }, failed)
    },
  }
}
