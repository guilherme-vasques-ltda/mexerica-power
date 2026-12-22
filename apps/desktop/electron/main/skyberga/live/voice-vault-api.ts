// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { CLIENT_VERSION_HEADER, CLIENT_VERSION_VALUE } from '../../../client-version.ts'
import { AI_CONSENT_VERSION } from '../../../../shared/mexerica/ai-consent.ts'
import {
  isVoiceConnectionId,
  isVoiceConnectionOffer,
} from '../../../../../../packages/skyberga/src/v1.4.ts'
import { nodeFetch } from '../../chromium-fetch.ts'
import { asObject, LiveFault } from './live-transport.ts'
import type { AccountContext } from '../../../auth-session.ts'
import type {
  LiveConfig,
  SkybergaGrant,
  VoiceConnectionAvailability,
} from '../../../../../../packages/skyberga/src/v1.4.ts'

type Identity = { auth: AccountContext; teamId: string }
export type VoiceVaultScope = { grant: SkybergaGrant; config: LiveConfig; streamId: string }
const callLease = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0

export function voiceVaultApi({ auth, teamId }: Identity, send = nodeFetch) {
  const base = auth.api + '/teams/' + encodeURIComponent(teamId) + '/skyberga/'
  const endpoint = base + 'live/voice-vault/'
  const call = (path: string, id: string) => path + 'session/' + encodeURIComponent(id)
  const request = (
    url: string,
    method: 'GET' | 'POST' | 'DELETE',
    ms: number,
    body?: object,
    endWithAuth = true,
  ) => {
    if (!auth.token || !auth.userId || (endWithAuth && auth.signal.aborted))
      throw new LiveFault('live_consent_revoked')
    const timeout = AbortSignal.timeout(ms)

    return send(url, {
      method,
      redirect: 'error',
      cache: 'no-store',
      signal: endWithAuth ? AbortSignal.any([auth.signal, timeout]) : timeout,
      headers: {
        authorization: `Bearer ${auth.token}`,
        [CLIENT_VERSION_HEADER]: CLIENT_VERSION_VALUE,
        'x-mexerica-ai-consent-version': AI_CONSENT_VERSION,
        ...(body && { 'content-type': 'application/json' }),
      },
      ...(body && { body: JSON.stringify(body) }),
    })
  }
  const unavailable = async (r: Response) => {
    const body = asObject(await r.json().catch(() => null))

    if (r.status === 401 || r.status === 403)
      return new LiveFault(
        body.error === 'live_consent_revoked' || r.status === 401
          ? 'live_consent_revoked'
          : 'live_policy_denied',
      )
    if (r.status === 400 || r.status === 404) return new LiveFault('live_policy_denied')

    return new LiveFault('openai_live_disconnected')
  }

  return {
    async availability(): Promise<VoiceConnectionAvailability> {
      try {
        const response = await request(endpoint + 'availability', 'GET', 4000)

        if (response.status === 404) return 'server_unsupported'
        if (response.status === 401 || response.status === 403) return 'not_authorized'
        if (!response.ok || auth.signal.aborted) return 'unavailable'
        const value = asObject(await response.json())

        return value.available === true
          ? 'available'
          : value.available === false
            ? 'not_connected'
            : 'unavailable'
      } catch {
        return auth.signal.aborted ? 'not_authorized' : 'unavailable'
      }
    },
    async capability(config: VoiceVaultScope['grant']) {
      const query = new URLSearchParams({
        conversationId: config.conversationId,
        deviceId: config.deviceId,
      })
      const response = await request(`${base}status?${query.toString()}`, 'GET', 4000)

      if (!response.ok) return false
      const value = asObject(await response.json())

      return !auth.signal.aborted && value.enabled === true && value.voiceVaultWebRTC === 1
    },
    async prepare(scope: VoiceVaultScope) {
      const response = await request(endpoint + 'offer', 'POST', 6000, scope)

      if (!response.ok) throw await unavailable(response)
      const { provider, model, ...offer } = asObject(await response.json())

      if (
        auth.signal.aborted ||
        provider !== 'openai' ||
        model !== 'gpt-live-1.2' ||
        !isVoiceConnectionOffer(offer)
      )
        throw new LiveFault('openai_live_disconnected')

      return offer
    },
    async start(scope: VoiceVaultScope, offerId: string, sdp: string) {
      if (auth.signal.aborted) throw new LiveFault('live_consent_revoked')
      const response = await request(
        endpoint + 'session',
        'POST',
        12_000,
        { ...scope, offerId, consent: true, sdp },
        false,
      )

      if (!response.ok) throw await unavailable(response)
      const value = asObject(await response.json())

      return {
        callId: isVoiceConnectionId(value.callId) ? value.callId : null,
        sdp: value.sdp,
        expiresAt: callLease(value.expiresAt) ? value.expiresAt : null,
      }
    },
    async renew(callId: string) {
      const response = await request(call(endpoint, callId), 'GET', 4000)

      if (response.status === 401 || response.status === 403 || response.status === 404) return null
      if (!response.ok) throw new LiveFault('openai_live_disconnected')
      const status = asObject(await response.json())

      if (status.active === false) return null
      if (status.active !== true || !callLease(status.expiresAt))
        throw new LiveFault('openai_live_disconnected')

      return status.expiresAt
    },
    async close(callId: string) {
      await request(call(endpoint, callId), 'DELETE', 4000, undefined, false)
    },
  }
}
