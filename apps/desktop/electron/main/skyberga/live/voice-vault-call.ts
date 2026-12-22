// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { isVoiceConnectionSdp } from '../../../../../../packages/skyberga/src/v1.4.ts'
import { LiveFault } from './live-transport.ts'
import { voiceDeferred } from './voice-deferred.ts'
import { VOICE_LEASE_MS } from './voice-media-wire.ts'
import type { Events, LiveTransport } from './live-transport.ts'
import type {
  LivePauseReason,
  VoiceConnectionOffer,
} from '../../../../../../packages/skyberga/src/v1.4.ts'
import type { OpenVoiceMedia } from './voice-media-window.ts'
import type { voiceVaultApi, VoiceVaultScope } from './voice-vault-api.ts'

const RENEW_MS = 5000
const START_MS = 14_000

type Input = {
  api: ReturnType<typeof voiceVaultApi>
  scope: VoiceVaultScope
  offer: VoiceConnectionOffer
  signal: AbortSignal
  authSignal: AbortSignal
  allowed: () => boolean
  events: Events
  media: OpenVoiceMedia
  now: () => number
}

export function beginVoiceVaultCall(input: Input) {
  const { api, scope, offer, media, now, events } = input
  const signal = AbortSignal.any([input.signal, input.authSignal])
  let window: ReturnType<OpenVoiceMedia> | undefined
  let callId: string | null = null
  let closed = false
  let ready = false
  let activated = false
  let deadline = 0
  let deadlineTimer: ReturnType<typeof setTimeout> | undefined
  let renewTimer: ReturnType<typeof setTimeout> | undefined
  let startTimer: ReturnType<typeof setTimeout> | undefined
  const stopped = voiceDeferred<never>()
  const allowed = () => !closed && !signal.aborted && input.allowed()
  const remaining = () => Math.max(0, deadline - now())

  void stopped.promise.catch(() => undefined)

  function release(id: string) {
    void api.close(id).catch(() => undefined)
  }

  function close(immediate = false, reason?: LivePauseReason) {
    if (closed) {
      if (immediate) window?.close(true)

      return
    }
    closed = true
    clearTimeout(startTimer)
    clearTimeout(renewTimer)
    clearTimeout(deadlineTimer)
    signal.removeEventListener('abort', abort)
    window?.close(immediate)
    if (callId) release(callId)
    stopped.reject(
      new LiveFault(
        reason === 'consent_revoked' || signal.aborted
          ? 'live_consent_revoked'
          : 'openai_live_disconnected',
      ),
    )
    if (ready && reason) events.disconnected(reason)
  }

  const abort = () => close()

  function setLease(since: number, limit: number) {
    deadline = Math.min(since + VOICE_LEASE_MS, limit)
    clearTimeout(deadlineTimer)
    deadlineTimer = setTimeout(() => close(false, 'provider_disconnected'), remaining())
    if (activated && remaining() > 0) window?.renew(remaining())
  }

  async function renew(previousExpiry: number, limit: number) {
    if (!allowed() || !callId || remaining() <= 0) return close(false, 'consent_revoked')
    const since = now()

    try {
      const expiresAt = await api.renew(callId)

      if (closed) return
      if (expiresAt === null || !allowed()) return close(false, 'consent_revoked')
      if (expiresAt === previousExpiry && deadline === limit) return
      if (expiresAt <= previousExpiry || remaining() <= 0)
        return close(false, 'provider_disconnected')
      setLease(since, limit)
      renewTimer = setTimeout(
        () => void renew(expiresAt, limit),
        Math.max(0, since + RENEW_MS - now()),
      )
    } catch {
      close(false, 'provider_disconnected')
    }
  }

  function requireAllowed() {
    if (!allowed()) throw new LiveFault('live_consent_revoked')
  }

  async function connect(): Promise<LiveTransport> {
    try {
      requireAllowed()
      signal.addEventListener('abort', abort, { once: true })
      startTimer = setTimeout(() => close(false, 'provider_disconnected'), START_MS)
      window = media(allowed, {
        caption: (speaker, text) => {
          if (activated && allowed() && remaining() > 0) events.caption?.(speaker, text)
        },
        speaking: (value) => {
          if (activated && allowed() && remaining() > 0) events.speaking?.(value)
        },
        disconnected: () => close(false, 'provider_disconnected'),
      })
      void window.gone.then(() => {
        if (!closed) close(false, 'provider_disconnected')
      })
      const sdp = await Promise.race([window.offer, stopped.promise])

      requireAllowed()
      if (!isVoiceConnectionSdp(sdp)) throw new LiveFault('openai_live_disconnected')
      const since = now()
      const response = api.start(scope, offer.offerId, sdp).then((result) => {
        if (closed && result.callId) release(result.callId)

        return result
      })
      const started = await Promise.race([response, stopped.promise])

      callId = started.callId
      requireAllowed()
      if (!callId || !started.expiresAt || !isVoiceConnectionSdp(started.sdp))
        throw new LiveFault('openai_live_disconnected')
      const limit = since + Math.min(offer.maxDurationMs, 300_000)

      setLease(since, limit)
      if (remaining() <= 0) throw new LiveFault('openai_live_disconnected')
      const expiresAt = started.expiresAt

      renewTimer = setTimeout(
        () => void renew(expiresAt, limit),
        Math.max(0, since + RENEW_MS - now()),
      )
      window.answer(started.sdp)
      await Promise.race([window.ready, stopped.promise])
      requireAllowed()
      clearTimeout(startTimer)
      if (remaining() <= 0) throw new LiveFault('openai_live_disconnected')
      ready = true

      return {
        directAudio: {
          activate() {
            if (!allowed() || remaining() <= 0) return close(false, 'consent_revoked')
            activated = true
            window?.activate(remaining())
          },
        },
        audio: () => false,
        frame: () => false,
        mute: () => close(),
        interrupt: () => window?.interrupt(),
        close: () => close(),
      }
    } catch (error) {
      close()
      throw error
    }
  }

  return { connect, close }
}
