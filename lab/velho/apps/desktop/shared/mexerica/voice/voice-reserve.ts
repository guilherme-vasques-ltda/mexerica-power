import {
  areaObject,
  areaText,
  BOT_READ_PROVIDERS,
  parseCloudRead,
  readProvider,
} from './bot-voice-areas.ts'

import type { CloudRead, ReadReserve } from './bot-voice-areas.ts'

export const RESERVE_VERSION = 1
export const RESERVE_HEADER = 'x-mexerica-voice-reserve'
const DICTATION_RESERVE_PROVIDERS = [...BOT_READ_PROVIDERS, 'deepgram'] as const

export type ReserveArea = 'readAloud' | 'dictation'
type ReadProvider = CloudRead['provider']
type DictationProvider = (typeof DICTATION_RESERVE_PROVIDERS)[number]
export type DictationReserve = {
  primaryProvider: DictationProvider
  choice: { provider: DictationProvider }
}
export type ReserveValues = { readAloud: ReadReserve; dictation: DictationReserve }
type Offer<P> = { primary: P[]; secondary: P[] }
export type VoiceReserve = {
  version: 1
  noticeVersion: 1
  readAloud?: Offer<ReadProvider>
  dictation?: Offer<DictationProvider>
}
export type AccountReserve<A extends ReserveArea> = {
  value: (ReserveValues[A] & { noticeVersion: number; active: boolean }) | null
  revision: string
}
export type ReserveChange<A extends ReserveArea> = {
  value: (ReserveValues[A] & { acceptedNoticeVersion: 1 }) | null
  ifRevision: string
}
export const isReserveArea = (value: unknown): value is ReserveArea =>
  value === 'readAloud' || value === 'dictation'
export const dictationReserveProvider = (value: unknown) =>
  DICTATION_RESERVE_PROVIDERS.find((provider) => provider === value)

function providers<P>(value: unknown, parse: (value: unknown) => P | undefined): P[] {
  if (!Array.isArray(value)) return []

  return [
    ...new Set(
      value.flatMap((entry) => {
        const provider = parse(entry)

        return provider ? [provider] : []
      }),
    ),
  ]
}

function pairs<P>(value: unknown, parse: (value: unknown) => P | undefined): Offer<P> | undefined {
  const fields = areaObject(value)
  const primary = providers(fields.primary, parse)
  const secondary = providers(fields.secondary, parse)

  return primary.some((provider) => secondary.some((alternate) => alternate !== provider))
    ? { primary, secondary }
    : undefined
}

export function parseReserveOffer(value: unknown): VoiceReserve | undefined {
  const fields = areaObject(value)

  if (fields.version !== RESERVE_VERSION || fields.noticeVersion !== RESERVE_VERSION) return
  const readAloud = pairs(fields.readAloud, readProvider)
  const dictation = pairs(fields.dictation, dictationReserveProvider)

  return readAloud || dictation
    ? {
        version: 1,
        noticeVersion: 1,
        ...(readAloud && { readAloud }),
        ...(dictation && { dictation }),
      }
    : undefined
}

const pairParsers = {
  readAloud(input: unknown) {
    const { primaryProvider: raw, choice: rawChoice } = areaObject(input)
    const primaryProvider = readProvider(raw)
    const choice = parseCloudRead(rawChoice)

    return primaryProvider && choice && primaryProvider !== choice.provider
      ? { primaryProvider, choice }
      : undefined
  },
  dictation(input: unknown) {
    const { primaryProvider: raw, choice: rawChoice } = areaObject(input)
    const primaryProvider = dictationReserveProvider(raw)
    const provider = dictationReserveProvider(areaObject(rawChoice).provider)

    return primaryProvider && provider && primaryProvider !== provider
      ? { primaryProvider, choice: { provider } }
      : undefined
  },
} satisfies { [A in ReserveArea]: (value: unknown) => ReserveValues[A] | undefined }

const parsePair: { [A in ReserveArea]: (value: unknown) => ReserveValues[A] | undefined } =
  pairParsers

export function parseReserveView<A extends ReserveArea>(
  area: A,
  value: unknown,
): AccountReserve<A>['value'] | undefined {
  if (value === null) return null
  const pair = parsePair[area](value)
  const { noticeVersion, active } = areaObject(value)

  return pair &&
    typeof noticeVersion === 'number' &&
    Number.isSafeInteger(noticeVersion) &&
    noticeVersion > 0 &&
    typeof active === 'boolean'
    ? { ...pair, noticeVersion, active }
    : undefined
}

export function parseReserveChange<A extends ReserveArea>(
  area: A,
  value: unknown,
): ReserveChange<A>['value'] | undefined {
  if (value === null) return null
  const pair = parsePair[area](value)

  return pair && areaObject(value).acceptedNoticeVersion === RESERVE_VERSION
    ? { ...pair, acceptedNoticeVersion: RESERVE_VERSION }
    : undefined
}

export function parseAccountReserve<A extends ReserveArea>(
  area: A,
  input: unknown,
): AccountReserve<A> | undefined {
  const fields = areaObject(input)
  const revision = areaText(fields.revision, 500)
  const value = parseReserveView(area, fields.value)

  return revision && value !== undefined ? { revision, value } : undefined
}

export const reserveRevision = (value: unknown) => areaText(value, 500)
export const reserveRequest = (revision: unknown) => {
  const current = reserveRevision(revision)

  return current ? { reserveVersion: RESERVE_VERSION as 1, reserveRevision: current } : undefined
}

export function activeReserve<A extends ReserveArea>(
  area: A,
  offer: VoiceReserve | undefined,
  saved: AccountReserve<A> | undefined,
  primaryProvider: string,
): { revision: string; provider: ReserveValues[A]['choice']['provider'] } | undefined {
  const providers = offer?.[area]
  const value = saved?.value

  return saved &&
    providers &&
    value?.active &&
    value.noticeVersion === offer.noticeVersion &&
    value.primaryProvider === primaryProvider &&
    providers.primary.some((provider) => provider === primaryProvider) &&
    providers.secondary.some((provider) => provider === value.choice.provider)
    ? {
        revision: saved.revision,
        provider: value.choice.provider,
      }
    : undefined
}
