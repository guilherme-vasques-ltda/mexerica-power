import { afterEach, expect, test } from 'bun:test'

import { mexericaDeviceAppsConfig } from './mexerica-device-apps'

const saved = process.env.MEXERICA_DEVICE_APPS

afterEach(() => {
  if (saved === undefined) delete process.env.MEXERICA_DEVICE_APPS
  else process.env.MEXERICA_DEVICE_APPS = saved
})

test('device apps are on unless the operator turns them off', () => {
  delete process.env.MEXERICA_DEVICE_APPS

  expect(mexericaDeviceAppsConfig()).toEqual({ enabled: true })
})

test('the operator turns them off', () => {
  process.env.MEXERICA_DEVICE_APPS = 'false'

  expect(mexericaDeviceAppsConfig()).toEqual({ enabled: false })
})
