// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { AI_CONSENT_VERSION } from '../../shared/mexerica/ai-consent.ts'
import { readConfig } from './config.ts'
import { apiErrorMessage } from './web.ts'

export { AI_CONSENT_VERSION } from '../../shared/mexerica/ai-consent.ts'

export type AIConsent = { version: string; accepted: boolean }

/** Whether the account agreed to the notice this build shows. */
export function readAIConsent(): Promise<AIConsent> {
  return consentRequest({ method: 'GET' })
}

export function saveAIConsent(accepted: boolean): Promise<AIConsent> {
  return consentRequest({
    method: 'PUT',
    body: JSON.stringify({ version: AI_CONSENT_VERSION, accepted }),
  })
}

async function consentRequest(init: { method: string; body?: string }): Promise<AIConsent> {
  const read = await readConfig()
  // The token goes only to the backend saved with it.
  const { api } = read

  if (!read.token || !api) throw new Error('Please sign in again')
  const res = await fetch(`${api}/auth/ai-consent`, {
    ...init,
    headers: {
      authorization: `Bearer ${read.token}`,
      'content-type': 'application/json',
      // GET answers for the notice this build shows.
      'x-mexerica-ai-consent-version': AI_CONSENT_VERSION,
      'x-nuphos-ai-consent-version': AI_CONSENT_VERSION,
    },
    signal: AbortSignal.timeout(20_000),
  })

  if (!res.ok) throw new Error(await apiErrorMessage(res))
  const body = (await res.json()) as Partial<AIConsent>

  if (typeof body.version !== 'string' || typeof body.accepted !== 'boolean')
    throw new Error('Malformed AI consent response')

  return {
    version: body.version,
    accepted: body.accepted && body.version === AI_CONSENT_VERSION,
  }
}
