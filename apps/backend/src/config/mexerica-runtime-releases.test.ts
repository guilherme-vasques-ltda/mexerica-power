import { afterEach, describe, expect, test } from 'bun:test'

import {
  MEXERICA_RELEASES_REPOSITORY,
  MEXERICA_RUNTIME_IMAGE_REPOSITORY,
  mexericaRuntimeReleasesConfig,
} from './mexerica-runtime-releases'

const keys = [
  'MEXERICA_RELEASES_REPOSITORY',
  'MEXERICA_RUNTIME_IMAGE_REPOSITORY',
  'MEXERICA_RELEASES_TOKEN',
] as const
const saved = Object.fromEntries(keys.map((key) => [key, process.env[key]]))

afterEach(() => {
  for (const key of keys) {
    if (saved[key] === undefined) delete process.env[key]
    else process.env[key] = saved[key]
  }
})

describe('mexericaRuntimeReleasesConfig', () => {
  test('defaults to the Mexerica repository and image, never the upstream ones', () => {
    for (const key of keys) delete process.env[key]

    expect(mexericaRuntimeReleasesConfig()).toEqual({
      releasesRepository: MEXERICA_RELEASES_REPOSITORY,
      runtimeImageRepository: MEXERICA_RUNTIME_IMAGE_REPOSITORY,
      releasesToken: '',
    })
    expect(JSON.stringify(mexericaRuntimeReleasesConfig())).not.toContain('nuphos')
  })

  test('a self-hosted server can point both at its own fork', () => {
    process.env.MEXERICA_RELEASES_REPOSITORY = 'example-org/fork'
    process.env.MEXERICA_RUNTIME_IMAGE_REPOSITORY = 'registry.example:5000/team/runtime'
    process.env.MEXERICA_RELEASES_TOKEN = 'read-only'

    expect(mexericaRuntimeReleasesConfig()).toEqual({
      releasesRepository: 'example-org/fork',
      runtimeImageRepository: 'registry.example:5000/team/runtime',
      releasesToken: 'read-only',
    })
  })

  test('a value that could change the request path or the image line stops the server', () => {
    for (const value of [
      'example-org/fork/../x',
      'https://github.com/a/b',
      'a/b?page=1',
      'only-owner',
    ]) {
      process.env.MEXERICA_RELEASES_REPOSITORY = value
      expect(() => mexericaRuntimeReleasesConfig()).toThrow('MEXERICA_RELEASES_REPOSITORY')
    }
    delete process.env.MEXERICA_RELEASES_REPOSITORY
    for (const value of [
      'ghcr.io/Team/Runtime',
      'ghcr.io/team/runtime:tag',
      'runtime',
      'ghcr.io/team/runtime@sha256:00',
    ]) {
      process.env.MEXERICA_RUNTIME_IMAGE_REPOSITORY = value
      expect(() => mexericaRuntimeReleasesConfig()).toThrow('MEXERICA_RUNTIME_IMAGE_REPOSITORY')
    }
  })
})
