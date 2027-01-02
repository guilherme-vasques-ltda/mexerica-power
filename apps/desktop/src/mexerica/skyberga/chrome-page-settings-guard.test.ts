import assert from 'node:assert/strict'
import { test } from 'node:test'

import { chromePageSettingsBridge } from '../../../electron/preload-parts/skyberga-chrome-pages.ts'
import { CHROME_PAGE_IPC } from '../../../shared/mexerica/skyberga-chrome-permission.ts'
import { guardSettings } from './settings-guard.ts'

import type { SkybergaSettingsBridge } from './bridge.ts'

test('the settings guard keeps the optional Chrome control and its IPC validation', async () => {
  const permission = { available: true, enabled: false, scope: 'selected', sites: [] }
  const chromePages = chromePageSettingsBridge({
    async invoke(channel) {
      if (channel === CHROME_PAGE_IPC.state) return permission
      if (channel === CHROME_PAGE_IPC.begin) return true

      return { available: 'not a boolean' }
    },
    on: () => undefined,
    removeListener: () => undefined,
  })
  const base = {} as SkybergaSettingsBridge
  const guarded = guardSettings({ ...base, chromePages })

  assert.equal(guardSettings(base).chromePages, undefined)
  assert.deepEqual(await guarded.chromePages?.state(), { ...permission, openSite: undefined })
  assert.equal(await guarded.chromePages?.begin('selected'), true)
  assert.equal(await guarded.chromePages?.disable(), null)
})
