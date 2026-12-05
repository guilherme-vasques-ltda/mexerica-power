import { capabilitiesFromResponse } from '../../src/mexerica/voice/contract.ts'
import { accountSignal, signedIn, stillCurrent } from '../account-request.ts'
import { AI_CONSENT_VERSION } from '../auth/ai-consent.ts'
import { CLIENT_VERSION_HEADER, CLIENT_VERSION_VALUE } from '../client-version.ts'

/** Read by status, not by body, so a server without voice behind any proxy leaves it hidden. */
export async function readVoiceCapabilities() {
  const account = await signedIn()
  const res = await fetch(`${account.api}/mexerica-voice/capabilities`, {
    headers: {
      authorization: `Bearer ${account.token}`,
      [CLIENT_VERSION_HEADER]: CLIENT_VERSION_VALUE,
      'x-nuphos-ai-consent-version': AI_CONSENT_VERSION,
    },
    cache: 'no-store',
    signal: accountSignal(account, 15_000),
  })

  if (res.status === 403 || res.status === 404) {
    await res.body?.cancel().catch(() => undefined)
    stillCurrent(account)

    return null
  }
  const text = res.ok ? await res.text() : ''

  stillCurrent(account)

  return capabilitiesFromResponse(res.status, text)
}

/** The calls the Desktop window makes for voice; registered with the app's other channels. */
export const voiceChannels = {
  'mexerica:voiceCapabilities': () => readVoiceCapabilities(),
}
