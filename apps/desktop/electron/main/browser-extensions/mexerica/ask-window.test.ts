import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

import { markAuxiliaryWindow } from '../../mexerica/auxiliary-windows.ts'

const pill = { id: 1, once: () => undefined }
const main = { id: 2 }
const windows: { focused: unknown; all: unknown[] } = { focused: null, all: [pill, main] }
const asked: unknown[] = []

mock.module('electron', {
  namedExports: {
    BrowserWindow: { getAllWindows: () => windows.all, getFocusedWindow: () => windows.focused },
    app: {},
    net: {},
    session: {},
  },
})
mock.module('../../../app-dialog.ts', {
  namedExports: { showAppDialog: (win: unknown) => asked.push(win) },
})
const { confirm } = await import('../manage.ts')

test("a question about an extension opens in the app's window, never in Skyberga's pill", () => {
  const ask = () => confirm('title', 'message', [], 'yes', new AbortController().signal)

  markAuxiliaryWindow(pill as never)
  void ask()
  windows.focused = pill
  void ask()
  windows.all = [pill]
  void ask()
  assert.deepEqual(asked, [main, main, null])
})
