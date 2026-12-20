import { describe, expect, it } from 'bun:test'

import { CONNECT_AI_PROVIDERS } from '../catalog'
import { PENDING_PI_PROVIDERS } from '../piCatalog'

import { hasProviderMark, providerMarkFor } from './marks'

describe('provider marks', () => {
  it('gives every card a mark of its own', () => {
    expect(
      CONNECT_AI_PROVIDERS.filter(({ id }) => !hasProviderMark(id)).map(({ id }) => id),
    ).toEqual([])
  })

  it('leaves the initial only where no public mark exists', () => {
    expect(PENDING_PI_PROVIDERS.filter(([id]) => !hasProviderMark(id)).map(([id]) => id)).toEqual([
      'radius',
    ])
  })

  it('finds a mark by the name a model list uses', () => {
    expect(providerMarkFor('Groq')).toBe('groq')
    expect(providerMarkFor('Z.ai')).toBe('zai')
    expect(providerMarkFor('Maritaca AI')).toBe('maritaca')
    expect(providerMarkFor('Amazon Bedrock')).toBe('amazon-bedrock')
    expect(providerMarkFor('moonshotai')).toBe('kimi')
    expect(providerMarkFor('radius')).toBeUndefined()
    expect(providerMarkFor('someone-else')).toBeUndefined()
  })
})
