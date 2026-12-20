import { optional } from './env'

/** The services a person may one day pay for in credits; the record only measures them for now. */
export const USAGE_SERVICES = [
  'mexerica-ai',
  'voice-live',
  'voice-speech',
  'voice-dictation',
  'transcription',
  'translation',
  'web-search',
  'jev',
  'image',
  'meetings',
] as const

export type UsageService = (typeof USAGE_SERVICES)[number]

/** USD per unit, by service and unit name, e.g. `{ "voice-live": { "seconds": 0.0008 } }`. */
export type UsagePrices = Partial<Record<UsageService, Record<string, number>>>

export type MeteringSettings = {
  prices: UsagePrices
  /** Kept on every priced event, so a later price change can be told apart. */
  priceVersion: string | null
}

function prices(value: string | undefined): UsagePrices {
  if (!value) return {}
  const parsed: unknown = JSON.parse(value)
  const fail = () => {
    throw new TypeError(
      'MEXERICA_USAGE_PRICES must be a JSON object of services, each an object of USD per unit',
    )
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) fail()
  for (const units of Object.values(parsed as Record<string, unknown>)) {
    if (!units || typeof units !== 'object' || Array.isArray(units)) fail()
    for (const price of Object.values(units as Record<string, unknown>)) {
      if (typeof price !== 'number' || !Number.isFinite(price) || price < 0) fail()
    }
  }

  return parsed as UsagePrices
}

/**
 * The operator's cost table for the usage record: what each unit of a service costs us, read from
 * the server's settings. Empty by default: an unpriced event keeps its units and no cost.
 */
export function mexericaMeteringConfig(): MeteringSettings {
  return {
    prices: prices(optional('MEXERICA_USAGE_PRICES')),
    priceVersion: optional('MEXERICA_USAGE_PRICE_VERSION') ?? null,
  }
}
