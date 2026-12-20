import { queryOptions } from '@tanstack/react-query'

import { locale } from '../../i18n'
import { queryKeys } from '../../lib/query/keys'

import type {
  ChatImageDirectOption,
  ChatImageDirectPrepared,
  ChatImageProvider,
  ChatImageScope,
} from '../../../shared/mexerica/chat-images'

export type ChatImageOperation = ChatImageDirectOption['operation']
/** `basis: 'conservative'`: an estimated ceiling, not the expected price. */
export type ChatImageQuote = Extract<ChatImageDirectPrepared, { ok: true }>['quote']

export type ChatImageMetaState = {
  status: 'unavailable' | 'missing' | 'ready' | 'invalid' | 'outdated'
  revision?: string
  payerLabel?: string
}
export type ChatImageMetaConnect = {
  revision?: string
  apiKey: string
  payerLabel: string
  confirmedOwnAccount: true
}

/** The image-only Meta connection, when this app version offers it. */
type ChatImageMetaApi = {
  imageStudioMetaRead?(teamId: string): Promise<ChatImageMetaState>
  imageStudioMetaConnect?(teamId: string, input: ChatImageMetaConnect): Promise<ChatImageMetaState>
  imageStudioMetaRevoke?(teamId: string, input: { revision?: string }): Promise<ChatImageMetaState>
}

const META_STATUSES = new Set(['unavailable', 'missing', 'ready', 'invalid', 'outdated'])

export function chatImageMetaApi(): ChatImageMetaApi {
  return window.api as ChatImageMetaApi
}

export function chatImageMetaState(value: unknown): ChatImageMetaState {
  if (!value || typeof value !== 'object') return { status: 'unavailable' }
  const { status, revision, payerLabel } = value as Record<string, unknown>

  if (!META_STATUSES.has(status as string)) return { status: 'unavailable' }

  return {
    status: status as ChatImageMetaState['status'],
    ...(typeof revision === 'string' && { revision }),
    ...(typeof payerLabel === 'string' && { payerLabel }),
  }
}

/** The Meta image connection of this team; an older app reads as unavailable. */
export function chatImageMetaQuery(scope: ChatImageScope) {
  return queryOptions({
    queryKey: [...queryKeys.chatImages(scope.teamId, scope.sessionId), 'meta'],
    queryFn: async (): Promise<ChatImageMetaState> => {
      const api = chatImageMetaApi()

      if (typeof api.imageStudioMetaRead !== 'function') return { status: 'unavailable' }

      return chatImageMetaState(await api.imageStudioMetaRead(scope.teamId).catch(() => null))
    },
    staleTime: 0,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
  })
}

/** One connection the form offers: an OpenAI key, or a direct connection with its own models. */
export type ChatImageChoice = {
  id: string
  name: string
  direct?: ChatImageDirectOption['provider']
  models: string[]
}

const PROVIDERS = new Set(['gemini', 'meta', 'grok'])
const OPERATIONS = new Set(['create', 'edit'])

export { ORIGIN_NAMES as CHAT_IMAGE_PROVIDER_NAMES } from './chatImageCopy'

function isOption(value: unknown): value is ChatImageDirectOption {
  if (!value || typeof value !== 'object') return false
  const { providerId, provider, name, model, operation } = value as Record<string, unknown>

  return (
    typeof providerId === 'string' &&
    providerId !== '' &&
    typeof name === 'string' &&
    typeof model === 'string' &&
    model !== '' &&
    PROVIDERS.has(provider as string) &&
    OPERATIONS.has(operation as string)
  )
}

/** Direct offers for this conversation; an older app or a failed read offers none. */
export function chatImageDirectQuery(scope: ChatImageScope) {
  return queryOptions({
    queryKey: [...queryKeys.chatImages(scope.teamId, scope.sessionId), 'direct'],
    queryFn: async (): Promise<ChatImageDirectOption[]> => {
      const api = window.api

      if (typeof api.imageStudioDirectList !== 'function') return []
      const offers: unknown = await api.imageStudioDirectList(scope).catch(() => [])

      return Array.isArray(offers) ? offers.filter(isOption) : []
    },
    staleTime: 0,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
  })
}

/** The connections for one operation: OpenAI keys first, then direct offers grouped per connection. */
export function chatImageChoices(
  providers: ChatImageProvider[],
  offers: ChatImageDirectOption[],
  operation: ChatImageOperation,
): ChatImageChoice[] {
  const choices: ChatImageChoice[] = providers.map(({ id, name, models }) => ({
    id,
    name,
    models: [...models],
  }))

  for (const offer of offers) {
    if (offer.operation !== operation) continue
    const found = choices.find((choice) => choice.id === offer.providerId)

    if (!found) {
      choices.push({
        id: offer.providerId,
        name: offer.name,
        direct: offer.provider,
        models: [offer.model],
      })
    } else if (found.direct === offer.provider && !found.models.includes(offer.model)) {
      found.models.push(offer.model)
    }
  }

  return choices
}

/** A prepared quote, only when it matches exactly what the person chose. */
export function chatImageQuote(
  prepared: unknown,
  chosen: { providerId: string; model: string; operation: ChatImageOperation },
): ChatImageQuote | undefined {
  const quote = (prepared as { quote?: unknown } | undefined)?.quote

  if (!isOption(quote)) return undefined
  const { payerLabel, usdMicros } = quote as Partial<ChatImageQuote>

  if (
    quote.providerId !== chosen.providerId ||
    quote.model !== chosen.model ||
    quote.operation !== chosen.operation ||
    typeof payerLabel !== 'string' ||
    payerLabel.trim() === '' ||
    typeof usdMicros !== 'number' ||
    !Number.isSafeInteger(usdMicros) ||
    usdMicros < 0
  )
    return undefined

  return quote as ChatImageQuote
}

export function chatImageUsd(usdMicros: number): string {
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 6,
  }).format(usdMicros / 1_000_000)
}
