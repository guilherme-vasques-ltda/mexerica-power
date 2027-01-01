import { OFFICIAL_API_URL } from '@/mexerica/product-urls'

import { boundedInt, optional, optionalList, required } from './env'

export type MexericaCloudSaleMode = 'off' | 'simulated' | 'test'

export type CloudSaleServiceConfig = {
  url: string
  token: string
  eventSecret: string
  graceMs: number
  keepMs: number
  remindBeforeMs: number[]
}

const TIME_BOUNDS = { min: 1, max: 365 * 24 * 60 * 60_000 }

/** The times have no default: what a customer is promised is set by whoever runs the trial. */
function serviceConfig(): CloudSaleServiceConfig {
  const url = URL.parse(required('MEXERICA_CLOUD_SALE_SERVICE_URL'))
  const token = required('MEXERICA_CLOUD_SALE_SERVICE_TOKEN')
  const eventSecret = required('MEXERICA_CLOUD_SALE_EVENT_SECRET')

  required('MEXERICA_CLOUD_SALE_GRACE_MS')
  required('MEXERICA_CLOUD_SALE_KEEP_MS')
  if (url?.protocol !== 'https:' || url.pathname !== '/' || url.search || url.username)
    throw new Error('MEXERICA_CLOUD_SALE_SERVICE_URL must be an https origin')
  if (token.length < 32 || eventSecret.length < 32)
    throw new Error('MEXERICA_CLOUD_SALE keys must have at least 32 characters each')
  if (token === eventSecret)
    throw new Error('MEXERICA_CLOUD_SALE_EVENT_SECRET must differ from the service token')
  if (URL.parse(optional('MEXERICA_PUBLIC_BACKEND_URL') ?? '')?.origin === OFFICIAL_API_URL)
    throw new Error('MEXERICA_CLOUD_SALE=test is refused on the official server')

  return {
    url: url.origin,
    token,
    eventSecret,
    graceMs: boundedInt('MEXERICA_CLOUD_SALE_GRACE_MS', 0, TIME_BOUNDS),
    keepMs: boundedInt('MEXERICA_CLOUD_SALE_KEEP_MS', 0, TIME_BOUNDS),
    remindBeforeMs: optionalList('MEXERICA_CLOUD_SALE_REMIND_BEFORE_MS').map(Number),
  }
}

export function mexericaCloudSaleConfig(nodeEnv = optional('NODE_ENV')) {
  const mode = optional('MEXERICA_CLOUD_SALE') ?? 'off'

  if (mode !== 'off' && mode !== 'simulated' && mode !== 'test')
    throw new Error('MEXERICA_CLOUD_SALE must be "off" or "simulated" or "test"')
  if (mode === 'simulated' && nodeEnv !== 'development' && nodeEnv !== 'test')
    throw new Error('MEXERICA_CLOUD_SALE=simulated is allowed only in development or test')

  return {
    mode: mode as MexericaCloudSaleMode,
    ...(mode === 'test' ? { service: serviceConfig() } : {}),
    unappliedReviewWaitMs: boundedInt('MEXERICA_CLOUD_SALE_UNAPPLIED_REVIEW_MS', 60 * 60_000, {
      min: 0,
      max: 30 * 24 * 60 * 60_000,
    }),
  }
}
