import { afterEach, describe, expect, test } from 'bun:test'

import { webConfig, webServerConfig } from '@/config/web'

const before = { ...process.env }
const long = 'x'.repeat(32)

afterEach(() => {
  process.env = { ...before }
})

const server = {
  MEXERICA_WEB_ORIGIN: 'https://web.example.test',
  MEXERICA_WEB_API_URL: 'http://api:3000',
  MEXERICA_WEB_REDIS_URL: 'redis://redis:6379',
  MEXERICA_WEB_SECRET: long,
  MEXERICA_WEB_IP_KEY: long,
}

describe('the keys of the web client', () => {
  test('nothing is asked of an installation without them', () => {
    delete process.env.MEXERICA_WEB_IP_KEY
    delete process.env.MEXERICA_WEB

    expect(webConfig()).toEqual({ enabled: false, origin: undefined, ipKey: undefined })
  })

  test.each(['MEXERICA_WEB_IP_KEY', 'MEXERICA_WEB_SECRET'])('refuses a short %s', (name) => {
    Object.assign(process.env, server, { [name]: 'x'.repeat(31) })

    expect(webServerConfig).toThrow(`${name} needs at least 32 characters`)
  })

  test('stops the API too at a short signing key', () => {
    process.env.MEXERICA_WEB_IP_KEY = 'short'

    expect(webConfig).toThrow('at least 32 characters')
  })

  test.each([
    ['https://files.example.test', 'https://files.example.test'],
    ['https://files.example.test:8443/', 'https://files.example.test:8443'],
    ['https://files.us-east-1.linodeobjects.com', 'https://files.us-east-1.linodeobjects.com'],
    ['https://files.s3.us-east-1.amazonaws.com', 'https://files.s3.us-east-1.amazonaws.com'],
    ['', undefined],
  ])('reads the storage origin %p', (value, origin) => {
    Object.assign(process.env, server, { MEXERICA_WEB_STORAGE_ORIGIN: value })

    expect(webServerConfig().storageOrigin).toBe(origin)
  })

  test.each([
    'http://files.example.test',
    'https:',
    'https://*.example.test',
    'https://files.example.test/bucket',
    'https://user@files.example.test',
    'https://files.example.test; script-src *',
    'https://s3.amazonaws.com',
    'https://s3.us-east-1.amazonaws.com',
    'https://storage.googleapis.com',
    'https://s3.us-east-1.amazonaws.com.',
    'https://files.example.test.',
    'https://f000.backblazeb2.com',
    'https://s3.us-west-004.backblazeb2.com',
    'https://s3.eu-central-1.wasabisys.com',
    'https://s3.fr-par.scw.cloud',
    'https://nyc3.digitaloceanspaces.com',
    'https://us-east-1.linodeobjects.com',
    'https://eu2.contabostorage.com',
    'https://fsn1.your-objectstorage.com',
    'https://ewr1.vultrobjects.com',
    'https://storage.cloud.google.com',
    'https://objectstorage.sa-saopaulo-1.oraclecloud.com',
  ])('does not start with %p as the storage', (value) => {
    Object.assign(process.env, server, { MEXERICA_WEB_STORAGE_ORIGIN: value })

    expect(webServerConfig).toThrow('MEXERICA_WEB_STORAGE_ORIGIN')
  })

  test('takes both at 32 characters', () => {
    Object.assign(process.env, server)

    expect(webServerConfig().ipKey).toBe(long)
  })
})
