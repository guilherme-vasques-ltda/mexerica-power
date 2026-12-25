import { announceTimelineChange } from '../../../components/agent/panel/timelineEvents'
import { toast } from '../../../components/ui/toast'
import { t } from '../../../i18n'

import type { RewindTarget } from './context'

export function rewindErrorText(code: string | undefined): string {
  switch (code) {
    case 'decision_pending':
      return t('Answer the open request first.')
    case 'conversation_busy':
    case 'runtime_moving':
      return t(
        'Something is still running or waiting in this conversation. Wait for it to end, or stop it.',
      )
    case 'rewind_mixed':
      return t(
        'After this reply, the Bot was also doing other work at the same time (another chat, an automation, another Bot or another person), so the two cannot be separated. Try a later reply.',
      )
    case 'rewind_inside_reply':
      return t(
        'The Bot kept working after this message. Rewind to its last message of that answer.',
      )
    case 'rewind_changed':
    case 'rewind_not_found':
    case 'message_not_found':
      return t('The conversation changed. Try again.')
    case undefined:
    default:
      return t('Check your connection and try again.')
  }
}

async function run(sessionId: string, title: string, change: () => Promise<unknown>) {
  try {
    await change()
  } catch (error) {
    toast.apiError(title, error, { safeDescription: rewindErrorText })
  }
  // The open conversation reads itself again, the messages with it.
  announceTimelineChange(sessionId)
}

export const rewindTo = ({ sessionId, teamId }: RewindTarget, messageId: string) =>
  run(sessionId, t('Could not rewind the conversation'), () =>
    window.api.mexericaRewind(sessionId, messageId, teamId),
  )

export const undoRewind = ({ sessionId, teamId }: RewindTarget, rewindId: string) =>
  run(sessionId, t('Could not undo the rewind'), () =>
    window.api.mexericaUndoRewind(sessionId, rewindId, teamId),
  )
