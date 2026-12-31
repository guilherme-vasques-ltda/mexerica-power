import assert from 'node:assert/strict'
import { test } from 'node:test'

import { ipcMain, ipcRenderer, loadChannelsWhenNeeded } from './electron.ts'

test('a channel table that failed to load is tried again on the next call', async () => {
  let attempts = 0

  loadChannelsWhenNeeded(async () => {
    attempts += 1
    if (attempts === 1) throw new Error('network down')
    ipcMain.handle('test:late', () => 'ready')
  })

  await assert.rejects(ipcRenderer.invoke('test:late'), /network down/)
  assert.equal(await ipcRenderer.invoke('test:late'), 'ready')
  assert.equal(attempts, 2)
})
