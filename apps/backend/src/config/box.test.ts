import { expect, test } from 'bun:test'

import { boxConfig } from './box'

test('an isolated image manifest cannot enable the engine on its own', () => {
  const keys = ['INSTABOX_API_KEY', 'MEXERICA_BOX_ENGINE_IMAGE', 'MEXERICA_ENGINE_ENABLED']
  const previous = keys.map((key) => [key, process.env[key]] as const)

  try {
    process.env.INSTABOX_API_KEY = 'fixture'
    process.env.MEXERICA_BOX_ENGINE_IMAGE = ['sn_fixture', ...Array(4).fill('a'.repeat(64))].join(
      ':',
    )
    delete process.env.MEXERICA_ENGINE_ENABLED
    expect(boxConfig().isolatedImage).toBeUndefined()
    process.env.MEXERICA_ENGINE_ENABLED = 'true'
    expect(boxConfig().isolatedImage?.template).toBe('sn_fixture')
    process.env.MEXERICA_ENGINE_ENABLED = 'false'
    expect(boxConfig().isolatedImage).toBeUndefined()
  } finally {
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  }
})
