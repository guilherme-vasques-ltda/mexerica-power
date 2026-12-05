import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

mock.module('electron', {
  namedExports: { BrowserWindow: { fromWebContents: () => null }, shell: {}, app: {} },
})
mock.module('../main/device-identity.ts', {
  namedExports: { readDeviceIdentity: () => ({ deviceId: 'mac-1' }) },
})

const { deviceAppsLocalChannels, SETTINGS_PANES } = await import('./device-apps-local.ts')

type Deps = Parameters<typeof deviceAppsLocalChannels>[0] & object

function world(over: Partial<Deps> = {}) {
  const asked: string[] = []
  const opened: string[] = []
  const deps: Deps = {
    bundleRoot: () => '/bundle',
    deviceId: () => 'mac-1',
    readAccess: async () => ({ calendar: 'not_determined', notes: 'denied' }),
    requestAccess: async (_root, app) => {
      asked.push(app)

      return 'authorized'
    },
    inFront: () => true,
    openExternal: async (url) => {
      opened.push(url)
    },
    platform: () => 'darwin',
    ...over,
  }

  return { channels: deviceAppsLocalChannels(deps), asked, opened }
}

test('this Mac: its device id and what macOS says, read without asking', async () => {
  const { channels, asked } = world()

  assert.deepEqual(await channels['agent:mexericaDeviceAppsThisMac'](), {
    deviceId: 'mac-1',
    apps: { calendar: 'not_determined', notes: 'denied' },
  })
  assert.deepEqual(asked, [])
})

test('Windows, Linux or no runtime yet: no "This Mac", no prompt, no settings', async () => {
  for (const over of [
    { platform: () => 'win32' as const },
    { platform: () => 'linux' as const },
    { bundleRoot: () => null },
  ]) {
    const { channels, asked, opened } = world(over)

    assert.equal(await channels['agent:mexericaDeviceAppsThisMac'](), null)
    assert.equal(
      await channels['agent:mexericaDeviceAppsRequestAccess']({ sender: {} }, 'calendar'),
      'unsupported',
    )
    if (over.bundleRoot === undefined)
      assert.equal(await channels['agent:mexericaDeviceAppsOpenSettings'](null, 'calendar'), false)
    assert.deepEqual(asked, [])
    assert.deepEqual(opened, [])
  }
})

test("macOS's prompt only for a window in front, and only for apps that have one", async () => {
  const behind = world({ inFront: () => false })

  assert.equal(
    await behind.channels['agent:mexericaDeviceAppsRequestAccess']({ sender: {} }, 'calendar'),
    'not_in_front',
  )
  assert.deepEqual(behind.asked, [])

  const front = world()

  assert.equal(
    await front.channels['agent:mexericaDeviceAppsRequestAccess']({ sender: {} }, 'location'),
    'unsupported',
  )
  assert.equal(
    await front.channels['agent:mexericaDeviceAppsRequestAccess']({ sender: {} }, 'contacts'),
    'authorized',
  )
  assert.deepEqual(front.asked, ['contacts'])
})

test("Open Settings goes to that app's privacy pane", async () => {
  const { channels, opened } = world()

  assert.equal(await channels['agent:mexericaDeviceAppsOpenSettings'](null, 'notes'), true)
  assert.equal(await channels['agent:mexericaDeviceAppsOpenSettings'](null, 'mail'), false)
  assert.deepEqual(opened, [SETTINGS_PANES.notes])
  assert.ok(opened[0]?.startsWith('x-apple.systempreferences:'))
})
