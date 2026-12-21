import { createMiddleware } from 'hono/factory'

import { AppError } from '@/lib/errors'
import {
  AI_CONSENT_VERSION,
  consentVersionHeader,
  readAIConsent,
  shownConsentVersion,
} from '@/lib/identity/ai-consent'

import type { AuthVariables } from '@/middleware/auth'

/** Only a person signed in to an app; a CLI token, a Bot or a task's run token cannot. */
export const requireVoicePerson = createMiddleware<{ Variables: AuthVariables }>(
  async (c, next) => {
    if (!c.get('sessionId') || c.get('cliToken') || c.get('agentRun')) {
      throw new AppError(403, 'session_required', 'Open the app to use voice')
    }
    await next()
  },
)

export const requireVoiceOn = (settings: { enabled: boolean }) =>
  createMiddleware(async (_c, next) => {
    if (!settings.enabled) throw new AppError(404, 'not_found', 'Voice is not available')
    await next()
  })

/** Whether the person agreed to the AI data sharing notice their client shows, or the first one. */
export type VoiceConsent = (userId: string, sent: string | undefined) => Promise<boolean>

export const savedConsent: VoiceConsent = async (userId, sent) =>
  (await readAIConsent(userId, shownConsentVersion(sent) ?? AI_CONSENT_VERSION)).accepted

/** Voice sends what people say and read to AI providers, so it needs the AI sharing consent
 * on every request, even from a client that does not send the notice it shows. */
export const requireVoiceConsent = (consented: VoiceConsent) =>
  createMiddleware<{ Variables: AuthVariables }>(async (c, next) => {
    if (
      !(await consented(
        c.get('userId'),
        consentVersionHeader((n) => c.req.header(n)),
      ))
    ) {
      throw new AppError(
        403,
        'ai_consent_required',
        'Confirm your AI sharing choice before using voice',
      )
    }
    await next()
  })
