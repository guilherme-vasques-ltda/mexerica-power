// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { before, mock, test } from 'node:test'

import type { IpcMainInvokeEvent } from 'electron'

const id = 'nngceckbapebfimnlniiiahkandclblb'
const defaultSession = {}
const sender = { session: defaultSession, mainFrame: {} }
const event = { sender, senderFrame: sender.mainFrame } as unknown as IpcMainInvokeEvent
const installed = {
  id,
  name: 'Reader',
  version: '1.3',
  manifest: { host_permissions: ['https://example.test/*'] },
}
const profile = () => ({
  extensions: {
    getAllExtensions: () => [installed],
    getExtension: (key: string) => key === id && installed,
  },
})
const one = profile()
const two = profile()
const tab = (session: object, id: number) => ({
  getType: () => 'webview',
  isDestroyed: () => false,
  hostWebContents: sender,
  session,
  id,
})
const tabs = [
  tab(one, 0),
  tab(two, 1),
  tab({}, 2),
  { ...tab(one, 3), hostWebContents: {} },
  { ...tab(one, 4), isDestroyed: () => true },
]
const host = () => ({
  action: { getState: () => ({ actions: [] }), activateClick: mock.fn() },
  extensions: { selectTab: mock.fn() },
  manager: {
    pinned: new Set<string>(),
    inactive: new Map(),
    install: mock.fn(async () => true),
    remove: mock.fn(async () => true),
    setPinned: mock.fn(async () => {}),
    setEnabled: mock.fn(async () => {}),
  },
})
const personal = host()
const work = host()
let channels: typeof import('./channels.ts').browserExtensionChannels

before(async () => {
  mock.module('electron', {
    namedExports: {
      nativeImage: {},
      session: { defaultSession },
      webContents: { fromId: (id: number) => tabs[id] },
    },
  })
  mock.module('./store.ts', {
    namedExports: {
      isExtensionId: (id: unknown) => typeof id === 'string' && /^[a-p]{32}$/.test(id),
    },
  })
  mock.module('./host.ts', {
    namedExports: {
      extensionHost: (session: object) =>
        session === one ? personal : session === two ? work : null,
    },
  })
  mock.module('./log.ts', { namedExports: { logError: () => null } })
  ;({ browserExtensionChannels: channels } = await import('./channels.ts'))
})

test('unknown, foreign, closed or unhosted tabs cannot load or change extensions', () => {
  for (const tabId of [2, 3, 4, 5, null, undefined, '1']) {
    assert.equal(channels['browser-extensions:list'](event, tabId), null)
    assert.throws(() => channels['browser-extensions:add'](event, id, tabId), /unavailable/)
    assert.throws(() => channels['browser-extensions:remove'](event, id, tabId), /unavailable/)
    assert.throws(
      () => channels['browser-extensions:enabled'](event, id, true, tabId),
      /unavailable/,
    )
    assert.throws(() => channels['browser-extensions:pin'](event, id, false, tabId), /unavailable/)
    channels['browser-extensions:activate'](event, id, tabId, {})
  }
  assert.equal(channels['browser-extensions:list']({ ...event, senderFrame: null }, 0), null)
  assert.equal(personal.action.activateClick.mock.callCount(), 0)
  assert.equal(work.manager.install.mock.callCount(), 0)
  assert.equal(personal.manager.install.mock.callCount(), 0)
})

test('the embedding tab selects the same profile for reads, installs, pins, activation and removal', async () => {
  work.manager.pinned.add(id)
  const [item] = channels['browser-extensions:list'](event, 1) ?? []

  assert.equal(item.pinned, true)
  assert.equal(item.version, '1.3')
  assert.deepEqual(item.sites, ['https://example.test/*'])
  assert.equal(channels['browser-extensions:list'](event, 0)?.[0]?.pinned, false)
  assert.equal(await channels['browser-extensions:add'](event, id, 1), true)
  await channels['browser-extensions:pin'](event, id, true, 1)
  await channels['browser-extensions:enabled'](event, id, false, 1)
  channels['browser-extensions:activate'](event, id, 1, {})
  await channels['browser-extensions:remove'](event, id, 1)
  assert.equal(work.manager.install.mock.callCount(), 1)
  assert.equal(work.manager.setPinned.mock.callCount(), 1)
  assert.equal(work.manager.setEnabled.mock.callCount(), 1)
  assert.equal(work.manager.remove.mock.callCount(), 1)
  assert.equal(work.action.activateClick.mock.callCount(), 1)
  assert.equal(work.extensions.selectTab.mock.callCount(), 1)
  assert.equal(personal.manager.install.mock.callCount(), 0)
  assert.equal(personal.manager.remove.mock.callCount(), 0)
  assert.equal(personal.action.activateClick.mock.callCount(), 0)
})
