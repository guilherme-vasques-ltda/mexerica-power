import { afterEach, expect, test } from 'bun:test'

import { mexericaDeviceAppsConfig } from './mexerica-device-apps'

const saved = process.env.MEXERICA_DEVICE_APPS

afterEach(() => {
  if (saved === undefined) delete process.env.MEXERICA_DEVICE_APPS
  else process.env.MEXERICA_DEVICE_APPS = saved
})

test('device apps are off unless the operator turns them on', () => {
  delete process.env.MEXERICA_DEVICE_APPS

  expect(mexericaDeviceAppsConfig()).toEqual({ enabled: false })
})

test('the operator turns them on', () => {
  process.env.MEXERICA_DEVICE_APPS = 'true'

  expect(mexericaDeviceAppsConfig()).toEqual({ enabled: true })
})
