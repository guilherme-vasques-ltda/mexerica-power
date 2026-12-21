import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

mock.module('electron', {
  namedExports: { BrowserWindow: { fromWebContents: () => null }, shell: {}, app: {} },
})
mock.module('../app-dialog.ts', { namedExports: { showAppDialog: async () => false } })
mock.module('./device-apps.ts', {
  namedExports: { readDeviceAppsCapabilities: async () => ({ apps: [] }) },
})
mock.module('../main/device-identity.ts', {
  namedExports: { readDeviceIdentity: () => ({ deviceId: 'mac-1' }) },
})

const { deviceAppsLocalChannels, SETTINGS_PANES } = await import('./device-apps-local.ts')

type Deps = Parameters<typeof deviceAppsLocalChannels>[0] & object

function world(over: Partial<Deps> = {}) {
  const asked: string[] = []
  const opened: string[] = []
  const confirmed: string[] = []
  const read: string[] = []
  const released: { app: string; targets: string[]; on: boolean }[] = []
  const deps: Deps = {
    bundleRoot: () => '/bundle',
    deviceId: () => 'mac-1',
    readAccess: async () => ({
      calendar: 'not_determined',
      notes: 'denied',
      contacts: 'not_determined',
      reminders: 'authorized',
    }),
    requestAccess: async (_root, app) => {
      asked.push(app)

      return 'authorized'
    },
    readDestinations: async (_root, app) => {
      read.push(app)

      return { status: 'authorized', items: [] }
    },
    release: async (app, targets, on) => {
      released.push({ app, targets, on })

      return true
    },
    inFront: () => true,
    offered: async () => ['calendar', 'notes', 'contacts', 'reminders'],
    confirm: async (_sender, app) => {
      confirmed.push(app)

      return true
    },
    openExternal: async (url) => {
      opened.push(url)
    },
    platform: () => 'darwin',
    ...over,
  }

  return { channels: deviceAppsLocalChannels(deps), asked, opened, confirmed, read, released }
}

test('this Mac: its device id and what macOS says, read without asking', async () => {
  const { channels, asked } = world()

  assert.deepEqual(await channels['agent:mexericaDeviceAppsThisMac'](), {
    deviceId: 'mac-1',
    apps: {
      calendar: 'not_determined',
      notes: 'denied',
      contacts: 'not_determined',
      reminders: 'authorized',
    },
  })
  assert.deepEqual(asked, [])
})

test('Windows and Linux report unsupported, while a Mac without the runtime is unverified', async () => {
  for (const over of [
    { platform: () => 'win32' as const },
    { platform: () => 'linux' as const },
    { bundleRoot: () => null },
  ]) {
    const { channels, asked, opened } = world(over)

    assert.deepEqual(
      await channels['agent:mexericaDeviceAppsThisMac'](),
      over.bundleRoot ? null : { unsupported: true },
    )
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

test('a renderer calling alone never reaches the helper: the main process asks first', async () => {
  const refused = world({ confirm: async () => false })

  assert.equal(
    await refused.channels['agent:mexericaDeviceAppsRequestAccess']({ sender: {} }, 'calendar'),
    'cancelled',
  )
  assert.deepEqual(refused.asked, [])

  const yes = world()

  assert.equal(
    await yes.channels['agent:mexericaDeviceAppsRequestAccess']({ sender: {} }, 'calendar'),
    'authorized',
  )
  assert.deepEqual(yes.confirmed, ['calendar'])
  assert.deepEqual(yes.asked, ['calendar'])
})

test('no question and no prompt once macOS answered, or for an app the server does not offer', async () => {
  const { channels, asked, confirmed } = world({ offered: async () => ['calendar', 'notes'] })

  for (const app of ['notes', 'contacts', 'reminders']) {
    assert.notEqual(
      await channels['agent:mexericaDeviceAppsRequestAccess']({ sender: {} }, app),
      'authorized',
    )
  }
  assert.equal(
    await channels['agent:mexericaDeviceAppsRequestAccess']({ sender: {} }, 'notes'),
    'denied',
  )
  assert.deepEqual(confirmed, [])
  assert.deepEqual(asked, [])

  const off = world({ offered: async () => [] })

  assert.equal(
    await off.channels['agent:mexericaDeviceAppsRequestAccess']({ sender: {} }, 'calendar'),
    'unsupported',
  )
  assert.deepEqual(off.asked, [])
})

test('the window must still be in front after the question', async () => {
  let front = true
  const later = world({
    inFront: () => front,
    confirm: async () => {
      front = false

      return true
    },
  })

  assert.equal(
    await later.channels['agent:mexericaDeviceAppsRequestAccess']({ sender: {} }, 'calendar'),
    'not_in_front',
  )
  assert.deepEqual(later.asked, [])
})

test('the offer and macOS are read again after the question, before the helper', async () => {
  let offer = ['calendar', 'contacts']
  let contacts: 'not_determined' | 'authorized' = 'not_determined'
  const { channels, asked, confirmed } = world({
    offered: async () => offer,
    readAccess: async () => ({
      calendar: 'not_determined',
      notes: 'denied',
      contacts,
      reminders: 'authorized',
    }),
    confirm: async (_sender, app) => {
      confirmed.push(app)
      if (app === 'calendar') offer = ['contacts']
      if (app === 'contacts') contacts = 'authorized'

      return true
    },
  })
  const ask = (app: string) =>
    channels['agent:mexericaDeviceAppsRequestAccess']({ sender: {} }, app)

  assert.equal(await ask('calendar'), 'unsupported')
  assert.equal(await ask('contacts'), 'authorized')
  assert.deepEqual(confirmed, ['calendar', 'contacts'])
  assert.deepEqual(asked, [])
})

for (const lost of ['offered', 'readAccess'] as const)
  test(`focus lost while ${lost} is read again after the question: no prompt`, async () => {
    let front = true
    let reads = 0
    const blur = () => {
      reads += 1
      if (reads === 2) front = false
    }
    const { channels, asked } = world({
      inFront: () => front,
      offered: async () => {
        if (lost === 'offered') blur()

        return ['calendar']
      },
      readAccess: async () => {
        if (lost === 'readAccess') blur()

        return {
          calendar: 'not_determined',
          notes: 'denied',
          contacts: 'denied',
          reminders: 'denied',
        }
      },
    })

    assert.equal(
      await channels['agent:mexericaDeviceAppsRequestAccess']({ sender: {} }, 'calendar'),
      'not_in_front',
    )
    assert.deepEqual(asked, [])
  })

test('calendars, lists and Notes folders for the screen, only on a Mac', async () => {
  const { channels, read, asked } = world()

  assert.deepEqual(await channels['agent:mexericaDeviceAppsDestinations'](undefined, 'calendar'), {
    status: 'authorized',
    items: [],
  })
  assert.notEqual(await channels['agent:mexericaDeviceAppsDestinations'](undefined, 'notes'), null)
  assert.equal(await channels['agent:mexericaDeviceAppsDestinations'](undefined, 'contacts'), null)
  assert.deepEqual(read, ['calendar', 'notes'])
  assert.deepEqual(asked, [])
  const off = world({ platform: () => 'win32' })

  assert.equal(
    await off.channels['agent:mexericaDeviceAppsDestinations'](undefined, 'calendar'),
    null,
  )
  assert.deepEqual(off.read, [])
})

test('releasing takes one calendar, list or folder, or the default with the marker, and nothing else', async () => {
  const { channels, released } = world()
  const release = channels['agent:mexericaDeviceAppsRelease']

  assert.equal(await release(undefined, 'calendar', ['cal-1'], true), true)
  assert.equal(await release(undefined, 'reminders', ['default', 'list-1'], false), true)
  assert.equal(await release(undefined, 'notes', ['folder-1'], true), true)
  assert.equal(await release(undefined, 'contacts', ['c'], true), false)
  assert.equal(await release(undefined, 'calendar', [], true), false)
  assert.equal(await release(undefined, 'calendar', ['a', 'b', 'c'], true), false)
  assert.equal(await release(undefined, 'calendar', [''], true), false)
  assert.equal(await release(undefined, 'calendar', ['x'.repeat(301)], true), false)
  assert.equal(await release(undefined, 'calendar', [{ title: 'Casa' }], true), false)
  assert.equal(await release(undefined, 'calendar', ['cal-1'], 'yes'), false)
  assert.deepEqual(released, [
    { app: 'calendar', targets: ['cal-1'], on: true },
    { app: 'reminders', targets: ['default', 'list-1'], on: false },
    { app: 'notes', targets: ['folder-1'], on: true },
  ])
  const off = world({ platform: () => 'linux' })

  assert.equal(
    await off.channels['agent:mexericaDeviceAppsRelease'](undefined, 'calendar', ['cal-1'], true),
    false,
  )
})
