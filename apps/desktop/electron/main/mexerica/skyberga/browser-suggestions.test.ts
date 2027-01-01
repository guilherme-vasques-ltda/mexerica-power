// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { sightOf } from './window-view.ts'

import type { AxSnapshot } from './ax-resolver.ts'

type Extra = { role: string; label: string; inPage?: boolean }

const WINDOW = 0
const PAGE = 1

/** A form in a browser, with a list of one item more, in the page or outside it. */
function form(extra?: Extra, more: Partial<AxSnapshot> = {}) {
  const node = (index: number, role: string, label: string, parent_index: number | null) => ({
    index,
    role,
    label,
    parent_index,
  })
  const nodes = [
    node(WINDOW, 'AXWindow', 'Shop', null),
    node(PAGE, 'AXWebArea', 'Shop', WINDOW),
    node(2, 'AXTextField', 'City', PAGE),
    ...(extra
      ? [
          node(3, extra.role, extra.label, extra.inPage ? PAGE : WINDOW),
          node(4, 'AXStaticText', 'Recife', 3),
        ]
      : []),
  ]

  return sightOf({
    snapshot_id: 'one',
    pid: 7,
    window_id: 9,
    surfaceIdentity: 'same',
    appName: 'Google Chrome',
    bundleId: 'com.google.Chrome',
    windowTitle: 'Shop',
    site: 'https://shop.example',
    nodes,
    ...more,
  } as unknown as AxSnapshot)
}
const list = { role: 'AXList', label: 'Autofill' }
const same = (a: ReturnType<typeof form>, b: ReturnType<typeof form>) => [
  a.content === b.content,
  a.around === b.around,
]

test('the list a browser offers to fill a field with does not make another page', () => {
  assert.deepEqual(same(form(), form(list)), [true, true])
})

test('a list in the page, or in an app, and another text by the page still do', () => {
  const app = { appName: 'Messenger', bundleId: 'com.example.messenger', site: undefined }

  assert.deepEqual(same(form(), form({ ...list, inPage: true })), [false, false])
  assert.deepEqual(same(form(undefined, app), form(list, app)), [false, false])
  assert.deepEqual(same(form(), form({ role: 'AXGroup', label: 'Notice' })), [false, false])
})
