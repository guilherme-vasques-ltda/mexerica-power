import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { before, mock, test } from 'node:test'

import type * as AppIcon from './app-icon.ts'

const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'app-icon-'))
const resources = '/Applications/Mexerica.app/Contents/Resources'
const dock: unknown[] = []
const listeners: Record<string, (event: unknown, win: unknown) => void> = {}
const fakeWindow = () => {
  const icons: unknown[] = []

  return { icons, setIcon: (icon: unknown) => icons.push(icon) }
}
const open = [fakeWindow(), fakeWindow()]

let icon: typeof AppIcon

before(async () => {
  mock.module('electron', {
    namedExports: {
      app: {
        getPath: () => userData,
        getAppPath: () => path.join(resources, 'app.asar'),
        isPackaged: true,
        on: (event: string, listener: (event: unknown, win: unknown) => void) => {
          listeners[event] = listener
        },
        dock: { setIcon: (image: unknown) => dock.push(image) },
      },
      BrowserWindow: { getAllWindows: () => open },
      nativeImage: { createEmpty: () => 'empty image' },
    },
  })
  Object.defineProperty(process, 'resourcesPath', { value: resources })
  icon = await import('./app-icon.ts')
})

const packaged = (id: string) => path.join(resources, 'app-icons', `${id}.png`)

test('the shipped icon is the default until a choice is saved', () => {
  assert.equal(icon.readAppIcon(), 'padrao')
  fs.writeFileSync(path.join(userData, 'app-icon.json'), JSON.stringify({ icon: 'B2' }))
  assert.equal(icon.readAppIcon(), 'padrao')
})

test('a choice is kept for the next launch and shown on the Dock', () => {
  Object.defineProperty(process, 'platform', { value: 'darwin' })
  icon.setAppIcon('icone-02-laranja-inteiro')
  assert.equal(icon.readAppIcon(), 'icone-02-laranja-inteiro')
  assert.deepEqual(dock, [packaged('icone-02-laranja-inteiro')])
})

test('only a listed id is accepted, never a path', () => {
  for (const bad of ['../../etc/passwd', path.join(os.homedir(), 'x.png'), 'A', 42, null]) {
    assert.throws(() => icon.setAppIcon(bad), /Invalid app icon/)
  }
  assert.equal(icon.readAppIcon(), 'icone-02-laranja-inteiro')
})

test('going back to the default hands the Dock back the bundle icon', () => {
  dock.length = 0
  icon.setAppIcon('padrao')
  assert.deepEqual(dock, ['empty image'])
  assert.equal(icon.readAppIcon(), 'padrao')
})

test('on Windows and Linux every window shows the choice, also those opened later', () => {
  Object.defineProperty(process, 'platform', { value: 'linux' })
  icon.setAppIcon('icone-19-berga')
  for (const win of open) assert.deepEqual(win.icons, [packaged('icone-19-berga')])
  const later = fakeWindow()

  listeners['browser-window-created']?.({}, later)
  assert.deepEqual(later.icons, [packaged('icone-19-berga')])
})
