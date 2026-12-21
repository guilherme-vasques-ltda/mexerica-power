import assert from 'node:assert/strict'
import { test } from 'node:test'

import { DEVICE_APPS_SECTION, withDeviceAppsSettings } from './settings-nav.ts'

import type { SettingsNavGroup } from '../../views/settings/settingsNav'

const groups = [
  {
    title: 'This computer',
    items: [{ key: 'device.localExec', label: 'Local exec', icon: () => null }],
  },
] as unknown as SettingsNavGroup[]

const keys = (list: SettingsNavGroup[]) => list.flatMap((g) => g.items.map((i) => i.key))

test('Device apps is listed under This computer on Desktop', () => {
  assert.deepEqual(keys(withDeviceAppsSettings(groups)), ['device.localExec', DEVICE_APPS_SECTION])
})
