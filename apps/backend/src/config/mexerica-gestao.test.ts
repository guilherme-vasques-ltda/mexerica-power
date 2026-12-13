import { afterEach, describe, expect, test } from 'bun:test'

import { mexericaGestaoConfig } from './mexerica-gestao'

const keys = [
  'MEXERICA_GESTAO_ENABLED',
  'MEXERICA_GESTAO_ACCESS_ISSUER',
  'MEXERICA_GESTAO_OPERATOR_AUDIENCE',
  'MEXERICA_GESTAO_SERVICE_AUDIENCE',
  'MEXERICA_GESTAO_SERVICE_CLIENT_ID',
]
const saved = Object.fromEntries(keys.map((key) => [key, process.env[key]]))

afterEach(() => {
  for (const key of keys) {
    if (saved[key] === undefined) delete process.env[key]
    else process.env[key] = saved[key]
  }
})

const setAll = () => {
  process.env.MEXERICA_GESTAO_ACCESS_ISSUER = 'https://team.example.test/'
  process.env.MEXERICA_GESTAO_OPERATOR_AUDIENCE = 'panel-aud'
  process.env.MEXERICA_GESTAO_SERVICE_AUDIENCE = 'entry-aud'
  process.env.MEXERICA_GESTAO_SERVICE_CLIENT_ID = 'client.access'
}

describe('mexericaGestaoConfig', () => {
  test('off with no Access settings by default', () => {
    for (const key of keys) delete process.env[key]

    expect(mexericaGestaoConfig()).toEqual({ enabled: false, access: null })
  })

  test('the Access settings count only when all four are set', () => {
    for (const key of keys) delete process.env[key]
    setAll()

    expect(mexericaGestaoConfig().access).toEqual({
      issuer: 'https://team.example.test',
      operatorAudience: 'panel-aud',
      serviceAudience: 'entry-aud',
      serviceClientId: 'client.access',
    })
    process.env.MEXERICA_GESTAO_ACCESS_ISSUER = 'http://team.example.test'
    expect(mexericaGestaoConfig().access).toBeNull()
    for (const missing of keys.slice(1)) {
      setAll()
      delete process.env[missing]
      expect(mexericaGestaoConfig().access).toBeNull()
    }
  })
})
