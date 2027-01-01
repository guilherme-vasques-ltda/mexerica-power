import { afterEach, describe, expect, test } from 'bun:test'

import { mexericaCloudSaleConfig } from './mexerica-cloud-sale'

const saved = {
  sale: process.env.MEXERICA_CLOUD_SALE,
  legacy: process.env.NUPHOS_CLOUD_SALE,
  reviewWait: process.env.MEXERICA_CLOUD_SALE_UNAPPLIED_REVIEW_MS,
}

afterEach(() => {
  if (saved.sale === undefined) delete process.env.MEXERICA_CLOUD_SALE
  else process.env.MEXERICA_CLOUD_SALE = saved.sale
  if (saved.legacy === undefined) delete process.env.NUPHOS_CLOUD_SALE
  else process.env.NUPHOS_CLOUD_SALE = saved.legacy
  if (saved.reviewWait === undefined) delete process.env.MEXERICA_CLOUD_SALE_UNAPPLIED_REVIEW_MS
  else process.env.MEXERICA_CLOUD_SALE_UNAPPLIED_REVIEW_MS = saved.reviewWait
})

describe('MEXERICA_CLOUD_SALE', () => {
  test('defaults to off', () => {
    delete process.env.MEXERICA_CLOUD_SALE
    delete process.env.NUPHOS_CLOUD_SALE

    expect(mexericaCloudSaleConfig('test')).toEqual({
      mode: 'off',
      unappliedReviewWaitMs: 60 * 60_000,
    })
  })

  test('allows simulated mode outside production', () => {
    process.env.MEXERICA_CLOUD_SALE = 'simulated'

    expect(mexericaCloudSaleConfig('test')).toMatchObject({ mode: 'simulated' })
  })

  test('refuses unknown values', () => {
    process.env.MEXERICA_CLOUD_SALE = 'enabled'

    expect(() => mexericaCloudSaleConfig('test')).toThrow('must be "off" or "simulated"')
  })

  test('refuses simulated mode in production', () => {
    process.env.MEXERICA_CLOUD_SALE = 'simulated'

    expect(() => mexericaCloudSaleConfig('production')).toThrow('not allowed in production')
  })

  test('reads a bounded delay before reporting a paid invoice that is still unapplied', () => {
    process.env.MEXERICA_CLOUD_SALE_UNAPPLIED_REVIEW_MS = '120000'

    expect(mexericaCloudSaleConfig('test').unappliedReviewWaitMs).toBe(120_000)
  })
})
