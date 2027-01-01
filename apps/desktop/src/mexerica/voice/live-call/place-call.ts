import { toast } from '../../../components/ui/toast'
import { t } from '../../../i18n'
import { liveCallErrorText } from '../live-call-errors'

import { callWithGeminiBot } from './gemini-bot'
import { callWithGeminiTerms } from './gemini-terms'
import { callable } from './scopes'
import { liveCalls } from './store'

import type { RelayCallRequest } from '../relay-contract'

/**
 * Opens a call. For Gemini, after Google's terms and then, once, after the person says whether the
 * call may reach their Bot.
 */
export function placeCall(request: RelayCallRequest) {
  const start = () => liveCalls.start(request, callable.get(request.sessionId))

  if (request.provider !== 'google') return start()
  callWithGeminiTerms(
    request.sessionId,
    () => void callWithGeminiBot(request.sessionId, start),
    () => toast.error(liveCallErrorText('voice_relay_upgrade')),
  ).catch((error: unknown) =>
    toast.apiError(t('The call could not start'), error, {
      fallback: liveCallErrorText(undefined),
    }),
  )
}
