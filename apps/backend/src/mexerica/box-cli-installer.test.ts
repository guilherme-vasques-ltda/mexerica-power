import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import { config } from '@/config'
import { boxesAvailable, downloadEnv } from '@/lib/agent/devices/box-instabox-client'

const saved = {
  instabox: config.box.instabox,
  downloadUrl: config.box.downloadUrl,
  cliInstallUrl: config.agent.cliInstallUrl,
  publicBackendUrl: config.agent.publicBackendUrl,
}

beforeEach(() => {
  config.box.instabox = { apiKey: 'test-key' }
  config.box.downloadUrl = undefined
  config.agent.publicBackendUrl = 'https://api.example.test'
})

afterEach(() => {
  config.box.instabox = saved.instabox
  config.box.downloadUrl = saved.downloadUrl
  config.agent.cliInstallUrl = saved.cliInstallUrl
  config.agent.publicBackendUrl = saved.publicBackendUrl
})

describe('Box CLI installer', () => {
  test('without a Mexerica installer no Box is offered, even with an instabox key', () => {
    config.agent.cliInstallUrl = undefined
    expect(boxesAvailable()).toBe(false)
    expect(downloadEnv()).toEqual({})
  })

  test('an installer off the Mexerica hosts is not used', () => {
    config.agent.cliInstallUrl = 'https://nuphos.ai/install'
    expect(boxesAvailable()).toBe(false)
    expect(downloadEnv()).not.toHaveProperty('MEXERICA_CLI_INSTALL_URL')
  })

  test('the configured Mexerica installer reaches the Box and offers it', () => {
    config.agent.cliInstallUrl = 'https://www.mexerica.app/install'
    config.box.downloadUrl = 'https://mirror.example.test/cli'
    expect(boxesAvailable()).toBe(true)
    expect(downloadEnv()).toEqual({
      MEXERICA_CLI_INSTALL_URL: 'https://www.mexerica.app/install',
      NUPHOS_DOWNLOAD_URL: 'https://mirror.example.test/cli',
    })
  })
})
