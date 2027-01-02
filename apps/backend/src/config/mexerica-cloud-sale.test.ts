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

  test('allows simulated mode only in development and test', () => {
    process.env.MEXERICA_CLOUD_SALE = 'simulated'

    expect(mexericaCloudSaleConfig('development')).toMatchObject({ mode: 'simulated' })
    expect(mexericaCloudSaleConfig('test')).toMatchObject({ mode: 'simulated' })
    for (const nodeEnv of ['production', 'staging', ''])
      expect(() => mexericaCloudSaleConfig(nodeEnv)).toThrow('allowed only in development or test')
  })

  test('refuses unknown values', () => {
    process.env.MEXERICA_CLOUD_SALE = 'enabled'

    expect(() => mexericaCloudSaleConfig('test')).toThrow('must be "off" or "simulated"')
  })

  test('refuses simulated mode without NODE_ENV', () => {
    process.env.MEXERICA_CLOUD_SALE = 'simulated'
    const original = process.env.NODE_ENV

    delete process.env.NODE_ENV

    try {
      expect(() => mexericaCloudSaleConfig()).toThrow('allowed only in development or test')
    } finally {
      if (original === undefined) delete process.env.NODE_ENV
      else process.env.NODE_ENV = original
    }
  })

  test('reads a bounded delay before reporting a paid invoice that is still unapplied', () => {
    process.env.MEXERICA_CLOUD_SALE_UNAPPLIED_REVIEW_MS = '120000'

    expect(mexericaCloudSaleConfig('test').unappliedReviewWaitMs).toBe(120_000)
  })
})

describe('MEXERICA_CLOUD_SALE=test', () => {
  const service = {
    MEXERICA_CLOUD_SALE: 'test',
    MEXERICA_CLOUD_SALE_SERVICE_URL: 'https://billing.example.test',
    MEXERICA_CLOUD_SALE_SERVICE_TOKEN: 't'.repeat(32),
    MEXERICA_CLOUD_SALE_EVENT_SECRET: 's'.repeat(32),
    MEXERICA_CLOUD_SALE_GRACE_MS: '1000',
    MEXERICA_CLOUD_SALE_KEEP_MS: '5000',
    MEXERICA_CLOUD_SALE_REMIND_BEFORE_MS: '2000,1000',
  }
  const keys = [...Object.keys(service), 'MEXERICA_PUBLIC_BACKEND_URL', 'NUPHOS_PUBLIC_BACKEND_URL']
  const before = Object.fromEntries(keys.map((key) => [key, process.env[key]]))
  const read = (changes: Record<string, string> = {}) => {
    Object.assign(
      process.env,
      service,
      {
        MEXERICA_PUBLIC_BACKEND_URL: 'https://trial.example.test',
        NUPHOS_PUBLIC_BACKEND_URL: '',
      },
      changes,
    )

    return mexericaCloudSaleConfig('production')
  }

  afterEach(() => {
    for (const key of keys)
      if (before[key] === undefined) delete process.env[key]
      else process.env[key] = before[key]
  })

  test('reads the service and the times, none of them assumed', () => {
    expect(read()).toMatchObject({
      mode: 'test',
      service: {
        url: 'https://billing.example.test',
        graceMs: 1000,
        keepMs: 5000,
        remindBeforeMs: [2000, 1000],
      },
    })
    for (const key of Object.keys(service).filter(
      (name) => !['MEXERICA_CLOUD_SALE', 'MEXERICA_CLOUD_SALE_REMIND_BEFORE_MS'].includes(name),
    ))
      expect(() => read({ [key]: '' })).toThrow(key)
  })

  test('refuses weak or shared keys, a plain address and the official server', () => {
    const refused: Record<string, string>[] = [
      { MEXERICA_CLOUD_SALE_SERVICE_TOKEN: 'short' },
      { MEXERICA_CLOUD_SALE_EVENT_SECRET: service.MEXERICA_CLOUD_SALE_SERVICE_TOKEN },
      { MEXERICA_CLOUD_SALE_SERVICE_URL: 'http://billing.example.test' },
      { MEXERICA_PUBLIC_BACKEND_URL: 'https://api.mexerica.app/' },
    ]

    expect(() => read({ MEXERICA_PUBLIC_BACKEND_URL: '' })).toThrow('MEXERICA_PUBLIC_BACKEND_URL')

    for (const changes of refused) expect(() => read(changes)).toThrow('MEXERICA_CLOUD_SALE')
  })
})
