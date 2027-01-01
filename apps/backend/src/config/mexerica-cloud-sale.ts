import { boundedInt, optional } from './env'

export type MexericaCloudSaleMode = 'off' | 'simulated'

export function mexericaCloudSaleConfig(nodeEnv = optional('NODE_ENV')) {
  const mode = optional('MEXERICA_CLOUD_SALE') ?? 'off'

  if (mode !== 'off' && mode !== 'simulated')
    throw new Error('MEXERICA_CLOUD_SALE must be "off" or "simulated"')
  if (mode === 'simulated' && nodeEnv !== 'development' && nodeEnv !== 'test')
    throw new Error('MEXERICA_CLOUD_SALE=simulated is allowed only in development or test')

  return {
    mode: mode as MexericaCloudSaleMode,
    unappliedReviewWaitMs: boundedInt('MEXERICA_CLOUD_SALE_UNAPPLIED_REVIEW_MS', 60 * 60_000, {
      min: 0,
      max: 30 * 24 * 60 * 60_000,
    }),
  }
}
