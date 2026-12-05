import assert from 'node:assert/strict'
import { before, beforeEach, mock, test } from 'node:test'

import type * as TrayModule from './tray.ts'

type Item = { label?: string; type?: string; click?: () => void }

const made: FakeTray[] = []
let quits = 0

class FakeTray {
  image: unknown
  tooltip = ''
  menu: Item[] = []
  listeners: Record<string, () => void> = {}
  constructor(image: unknown) {
    this.image = image
    made.push(this)
  }
  setToolTip(text: string) {
    this.tooltip = text
  }
  setContextMenu(menu: Item[]) {
    this.menu = menu
  }
  setImage(image: unknown) {
    this.image = image
  }
  on(event: string, listener: () => void) {
    this.listeners[event] = listener
  }
}

const fakeImage = (size = 0): Record<string, unknown> => ({
  isEmpty: () => false,
  resize: ({ width }: { width: number }) => fakeImage(width),
  toPNG: () => Buffer.from([size]),
  addRepresentation: () => {},
  size,
})

let tray: typeof TrayModule
const platform = Object.getOwnPropertyDescriptor(process, 'platform')!
const onPlatform = (value: NodeJS.Platform) =>
  Object.defineProperty(process, 'platform', { ...platform, value })

before(async () => {
  mock.module('electron', {
    namedExports: {
      app: {
        getPath: () => '/nonexistent',
        getAppPath: () => '/nonexistent/app.asar',
        isPackaged: false,
        quit: () => {
          quits += 1
        },
        on: () => {},
        getPreferredSystemLanguages: () => ['en'],
      },
      BrowserWindow: { getAllWindows: () => [] },
      Menu: { buildFromTemplate: (items: Item[]) => items },
      nativeImage: { createFromPath: () => fakeImage(1024), createEmpty: () => fakeImage() },
      Tray: FakeTray,
    },
  })
  tray = await import('./tray.ts')
})

beforeEach(() => {
  made.length = 0
  quits = 0
})

test('on a Mac closing the last window hides the app, with no tray', async () => {
  onPlatform('darwin')
  await tray.installTray(() => {})
  assert.equal(made.length, 0)
  assert.equal(tray.closeHidesLastWindow(), true)
})

test('on Linux with no tray host the app keeps quitting on close', async () => {
  onPlatform('linux')
  await tray.installTray(
    () => {},
    async () => false,
  )
  assert.equal(made.length, 0)
  assert.equal(tray.closeHidesLastWindow(), false)
})

test('with a tray, close hides the app; the menu opens it and quits for real', async () => {
  onPlatform('linux')
  let shown = 0
  const show = () => {
    shown += 1
  }

  await tray.installTray(show, async () => true)
  assert.equal(made.length, 1)
  assert.equal(tray.closeHidesLastWindow(), true)
  const [icon] = made

  assert.equal(icon.tooltip, 'Mexerica')
  assert.deepEqual(
    icon.menu.map((item) => item.label ?? item.type),
    ['Open Mexerica', 'separator', 'Quit Mexerica'],
  )
  icon.menu[0].click?.()
  icon.listeners.click?.()
  assert.equal(shown, 2)
  icon.menu[2].click?.()
  assert.equal(quits, 1)

  await tray.installTray(show, async () => true)
  assert.equal(made.length, 1, 'a second install keeps the one icon')
  onPlatform(platform.value as NodeJS.Platform)
})
