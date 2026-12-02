// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { before, mock, test } from 'node:test'

const icons: string[] = []
const badges: string[] = []
let applyAppIcon: (icon: 'icone-01-laranja-close') => void
// Optional so the test fails at the assertion, not the call, where it does not exist yet.
let setDockBadge: ((count: unknown) => void) | undefined

before(async () => {
  mock.module('electron', {
    namedExports: {
      app: {
        getAppPath: () => '/Applications/Nuphos.app/Contents/Resources/app.asar',
        isPackaged: true,
        on: mock.fn(),
        dock: {
          setIcon: (icon: string) => icons.push(icon),
          setBadge: (badge: string) => badges.push(badge),
        },
      },
      BrowserWindow: { getAllWindows: () => [] },
      nativeImage: { createEmpty: () => 'empty' },
    },
  })
  Object.defineProperty(process, 'resourcesPath', {
    value: '/Applications/Nuphos.app/Contents/Resources',
  })
  ;({ applyAppIcon, setDockBadge } = await import('./app-icon.ts'))
})

// main.js is an ES module: a bare __dirname here threw at startup and no window opened.
test('sets the Dock icon from the packaged app icons', () => {
  Object.defineProperty(process, 'platform', { value: 'darwin' })
  applyAppIcon('icone-01-laranja-close')
  assert.deepEqual(icons, [
    '/Applications/Nuphos.app/Contents/Resources/app-icons/icone-01-laranja-close.png',
  ])
})

// The Dock showed no count at all, however much was unread.
test('shows the unread count on the Dock and clears it at zero', () => {
  Object.defineProperty(process, 'platform', { value: 'darwin' })
  badges.length = 0
  setDockBadge?.(3)
  setDockBadge?.(0)
  setDockBadge?.(1.5)
  assert.deepEqual(badges, ['3', '', ''])
})
