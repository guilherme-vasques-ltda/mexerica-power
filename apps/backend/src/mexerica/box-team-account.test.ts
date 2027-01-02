import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import { config } from '@/config'
import { boxConfig } from '@/config/box'
import { freeAllowance } from '@/lib/agent/devices/box-free'
import {
  boxesAvailable,
  boxesReachable,
  connection,
  QUICK_TIMEOUT_MS,
} from '@/lib/agent/devices/box-instabox-client'
import { createBox } from '@/lib/agent/devices/box-instabox-create'
import { AppError } from '@/lib/errors'
import { BOX_DRIVERS } from '@/mexerica/box-drivers/registry'
import { INSTABOX_PROVIDER } from '@/mexerica/box-drivers/providers'
import { boxListFlags, requireTeamAccount } from '@/mexerica/box-team-account'

const ENV = [
  'MEXERICA_BOX_TEAM_ACCOUNT_ONLY',
  'INSTABOX_API_KEY',
  'BOX_DEFAULT_VCPU_LIMIT',
  'BOX_DEFAULT_MONTHLY_HOURS',
  'BOX_FREE_DELETE_AFTER_DAYS',
  'OPENROUTER_MANAGEMENT_KEY',
] as const
const savedEnv = Object.fromEntries(ENV.map((key) => [key, process.env[key]]))
const savedBox = { ...config.box }
const saved = {
  cliInstallUrl: config.agent.cliInstallUrl,
  publicBackendUrl: config.agent.publicBackendUrl,
  publicBaseUrl: config.auth.publicBaseUrl,
}

beforeEach(() => {
  config.agent.cliInstallUrl = 'https://download.mexerica.app/cli/install.sh'
  config.agent.publicBackendUrl = 'https://api.example.test'
})

afterEach(() => {
  for (const key of ENV) {
    if (savedEnv[key] === undefined) delete process.env[key]
    else process.env[key] = savedEnv[key]
  }
  setBox(savedBox)
  config.agent.cliInstallUrl = saved.cliInstallUrl
  config.agent.publicBackendUrl = saved.publicBackendUrl
  config.auth.publicBaseUrl = saved.publicBaseUrl
})

function setBox(next: typeof config.box) {
  for (const key of Object.keys(config.box)) delete (config.box as Record<string, unknown>)[key]
  Object.assign(config.box, next)
}

function onlyTeamAccounts(on: boolean) {
  process.env.MEXERICA_BOX_TEAM_ACCOUNT_ONLY = String(on)
  process.env.INSTABOX_API_KEY = 'deployment-key'
  process.env.BOX_DEFAULT_VCPU_LIMIT = '2'
  process.env.BOX_DEFAULT_MONTHLY_HOURS = '10'
  process.env.BOX_FREE_DELETE_AFTER_DAYS = '7'
  process.env.OPENROUTER_MANAGEMENT_KEY = 'gift-key'
  setBox(boxConfig())
}

describe('Boxes only on team instabox accounts', () => {
  test('off by default: the deployment key and the free Box work as upstream', () => {
    onlyTeamAccounts(false)
    expect(config.box.teamAccountOnly).toBe(false)
    expect(config.box.instabox).toEqual({ apiKey: 'deployment-key' })
    expect(freeAllowance()).toEqual({ hours: 10, vcpuHours: 20 })
  })

  test('on: the deployment key, the free Box and its limits are ignored', () => {
    onlyTeamAccounts(true)
    expect(config.box.teamAccountOnly).toBe(true)
    expect(config.box.instabox).toBeNull()
    expect(config.box.defaultVcpuLimit).toBeUndefined()
    expect(config.box.defaultMonthlyHours).toBeUndefined()
    expect(config.box.freeDeleteAfterDays).toBeUndefined()
    expect(config.box.openRouterManagementKey).toBeUndefined()
    expect(freeAllowance()).toBeNull()
  })

  test('on: Boxes are offered without a deployment key, but never on its account', () => {
    onlyTeamAccounts(true)
    expect(boxesReachable()).toBe(true)
    expect(boxesAvailable()).toBe(true)
    expect(() => connection(QUICK_TIMEOUT_MS)).toThrow(AppError)
  })

  test('on: still needs the Mexerica installer and a public backend URL', () => {
    onlyTeamAccounts(true)
    config.agent.cliInstallUrl = undefined
    expect(boxesAvailable()).toBe(false)
    config.agent.publicBackendUrl = 'http://localhost:3000'
    config.auth.publicBaseUrl = 'http://localhost:3000'
    expect(boxesReachable()).toBe(false)
  })

  test('on: a Box without a team account is refused before anything is ordered', async () => {
    onlyTeamAccounts(true)
    const refused = await createBox('user', '0123456789abcdef01234567', 'Computer 1').catch(
      (error: unknown) => error,
    )

    expect(refused).toBeInstanceOf(AppError)
    expect((refused as AppError).code).toBe('instabox_account_required')
    expect(() => requireTeamAccount('0123456789abcdef01234567')).not.toThrow()
  })

  test('off: a Box without a team account is not refused for it', () => {
    onlyTeamAccounts(false)
    expect(() => requireTeamAccount(undefined)).not.toThrow()
  })

  test('the device list keeps old clients off the plan and tells new ones to use team accounts', () => {
    const cloud = BOX_DRIVERS.boxProviders()

    expect(cloud).toHaveLength(19)
    onlyTeamAccounts(false)
    expect(boxListFlags(true)).toEqual({
      boxAvailable: true,
      boxProviders: [INSTABOX_PROVIDER, ...cloud],
    })
    expect(boxListFlags(false)).toEqual({ boxAvailable: false, boxProviders: cloud })
    onlyTeamAccounts(true)
    expect(boxListFlags(true)).toEqual({
      boxAvailable: false,
      boxTeamAccountOnly: true,
      boxProviders: [INSTABOX_PROVIDER, ...cloud],
    })
    expect(boxListFlags(false)).toEqual({
      boxAvailable: false,
      boxTeamAccountOnly: false,
      boxProviders: cloud,
    })
  })
})
