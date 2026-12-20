import { lookup } from 'node:dns/promises'

import { AppError } from '@/lib/errors'

import { sentCloudRead } from './bot-voice-areas'
import { voiceFields } from './voice-tuning'

import type { CloudRead } from './bot-voice-areas'
import type { VoiceCapabilities, VoiceProvider } from './capabilities'

const VERSION = 1
const NOTICE = 1
const hosts: Partial<Record<ReserveProvider, string>> = {
  openai: 'api.openai.com',
  google: 'generativelanguage.googleapis.com',
  xai: 'api.x.ai',
  elevenlabs: 'api.elevenlabs.io',
  deepgram: 'api.deepgram.com',
}

export type ReserveArea = 'readAloud' | 'dictation'
export type ReserveProvider = VoiceProvider | 'deepgram'
type Choices = { readAloud: CloudRead; dictation: { provider: ReserveProvider } }
type Targets = { primary: ReserveProvider[]; secondary: ReserveProvider[] }
export type ReserveOffer = { version: 1; noticeVersion: 1 } & Partial<Record<ReserveArea, Targets>>
export type ReserveEntry<A extends ReserveArea> = {
  primaryProvider: ReserveProvider
  choice: Choices[A]
  noticeVersion: number
  acceptedAt: Date
}
export type ReserveView<A extends ReserveArea> = Omit<ReserveEntry<A>, 'acceptedAt'> & {
  active: boolean
}
export type ReserveCheck = (provider: ReserveProvider, signal: AbortSignal) => Promise<boolean>

type ResolveHost = (host: string) => Promise<unknown>

export const preflightReserve =
  (resolve: ResolveHost = lookup): ReserveCheck =>
  async (provider, signal) => {
    const host = hosts[provider]

    if (!host || signal.aborted) return false
    const deadline = AbortSignal.any([signal, AbortSignal.timeout(1500)])
    let cancel: (() => void) | undefined
    const stopped = new Promise<false>((done) => {
      cancel = () => {
        done(false)
      }
      deadline.addEventListener('abort', cancel, { once: true })
    })
    const resolved = Promise.resolve()
      .then(() => resolve(host))
      .then(
        () => false,
        (error: unknown) => (error as NodeJS.ErrnoException | null)?.code === 'EAI_AGAIN',
      )

    try {
      return (await Promise.race([stopped, resolved])) && !deadline.aborted
    } finally {
      if (cancel) deadline.removeEventListener('abort', cancel)
    }
  }

export function voiceReserveOffer(voice: VoiceCapabilities): ReserveOffer | undefined {
  const targets = (providers: readonly ReserveProvider[]) => {
    const secondary = [...new Set(providers.filter((p) => p !== 'meta'))]
    const primary = secondary.filter((provider) => Boolean(hosts[provider]))

    return primary.length && secondary.length > 1 ? { primary, secondary } : undefined
  }
  const readAloud = targets(voice.tts)
  const dictation = targets([...voice.stt, ...(voice.dictation?.providers ?? [])])

  return readAloud || dictation
    ? { version: VERSION, noticeVersion: NOTICE, readAloud, dictation }
    : undefined
}

export const reserveInvalid = () =>
  new AppError(422, 'voice_reserve_invalid', 'This reserve provider or voice is not available')

export const reserveFailed = () =>
  new AppError(502, 'voice_provider_unreachable', 'Could not reach the voice provider')

export function reservePair(
  area: ReserveArea,
  offer: ReserveOffer | undefined,
  primary: ReserveProvider,
  secondary: ReserveProvider,
) {
  const entry = offer?.[area]

  return Boolean(
    primary !== secondary &&
    entry?.primary.includes(primary) &&
    entry.secondary.includes(secondary),
  )
}

export function reserveView<A extends ReserveArea>(
  area: A,
  entry: ReserveEntry<A> | null | undefined,
  offer: ReserveOffer | undefined,
  permitted = true,
): ReserveView<A> | null {
  if (!entry) return null
  const { primaryProvider, choice, noticeVersion } = entry

  return {
    primaryProvider,
    choice,
    noticeVersion,
    active:
      permitted &&
      noticeVersion === NOTICE &&
      reservePair(area, offer, primaryProvider, choice.provider),
  }
}

export function onlyReserveFields(raw: unknown, allowed: readonly string[]) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw reserveInvalid()
  const result = voiceFields(raw)

  if (Object.keys(result).some((key) => !allowed.includes(key))) throw reserveInvalid()

  return result
}

export function sentReserve<A extends ReserveArea>(
  area: A,
  raw: unknown,
  voice: VoiceCapabilities,
  now: Date,
): ReserveEntry<A> | null {
  if (raw === null) return null
  const body = onlyReserveFields(raw, ['primaryProvider', 'choice', 'acceptedNoticeVersion'])
  const targets = voice.reserve?.[area]
  const primaryProvider = targets?.primary.find((provider) => provider === body.primaryProvider)
  const input = voiceFields(body.choice)
  const provider = targets?.secondary.find((name) => name === input.provider)

  if (!primaryProvider || !provider || primaryProvider === provider) throw reserveInvalid()
  if (body.acceptedNoticeVersion !== NOTICE)
    throw new AppError(
      409,
      'voice_reserve_notice_required',
      'Review the current notice before using the reserve',
    )
  const choice = (() => {
    if (area === 'readAloud') {
      try {
        return sentCloudRead(input, voice)
      } catch {
        throw reserveInvalid()
      }
    }
    onlyReserveFields(input, ['provider'])

    return { provider }
  })()

  return { primaryProvider, choice: choice as Choices[A], noticeVersion: NOTICE, acceptedAt: now }
}

export function operationReserveRevision(version: unknown, revision: unknown) {
  return (version === VERSION || version === '1') &&
    typeof revision === 'string' &&
    revision.length > 0 &&
    revision.length <= 128
    ? revision
    : undefined
}
