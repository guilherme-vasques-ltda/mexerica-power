// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { counter, literal, positive, record, refine, scope, type Infer } from './schema.ts'

export const VOICE_CONNECTION_PAYER = 'personal_openai_api'
export const isVoiceConnectionId = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(value)

const payment = { offerId: isVoiceConnectionId, payer: literal(VOICE_CONNECTION_PAYER) }
export const isVoiceConnectionConsent = record(payment)
export type VoiceConnectionConsent = Infer<typeof isVoiceConnectionConsent>
export const isVoiceConnectionOffer = record({
  ...payment,
  expiresAt: counter,
  maxDurationMs: refine(positive, Number.isSafeInteger),
})
export type VoiceConnectionOffer = Infer<typeof isVoiceConnectionOffer>
export const isVoiceConnectionScope = record(scope)
export type VoiceConnectionScope = Infer<typeof isVoiceConnectionScope>

export const isVoiceConnectionAvailability = literal(
  'available',
  'server_unsupported',
  'not_connected',
  'not_authorized',
  'unavailable',
)
export type VoiceConnectionAvailability = Infer<typeof isVoiceConnectionAvailability>

export const isVoiceConnectionSdp = (value: unknown): value is string => {
  if (typeof value !== 'string' || value.length > 65_536 || !/^v=0\r?\n/.test(value)) return false
  const media = value.split(/\r?\n/).filter((line) => line.startsWith('m='))

  return (
    media.length === 2 &&
    media.some((line) => /^m=audio \d+ UDP\/TLS\/RTP\/SAVPF /.test(line)) &&
    media.some((line) => /^m=application \d+ UDP\/DTLS\/SCTP webrtc-datachannel$/.test(line))
  )
}
