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

test('the memory Chrome adds to the name of a tab does not make another page', () => {
  const tab = { tab: 'one:1:1' }
  const named = (label: string, more: Partial<AxSnapshot>) =>
    form({ role: 'AXRadioButton', label }, more)
  const memory = 'Memory usage in Shop: 16 MB'

  assert.deepEqual(same(named('Shop', tab), named(memory, tab)), [true, true])
  // With no number to tell the tab by, its name still counts.
  assert.equal(named('Shop', {}).content === named('Cart', {}).content, false)
})

test('the button of Chrome to sign in, which goes back to a short name, does not make another page', () => {
  const tab = { tab: 'one:1:1' }
  const button = (label: string, more: Partial<AxSnapshot> = tab, inPage = false) =>
    form({ role: 'AXButton', label, inPage }, more)

  assert.deepEqual(same(button('Sign in to Chrome?'), button('You')), [true, true])
  // One more or one less is something that came up, or left.
  assert.equal(button('You').content === form(undefined, tab).content, false)
  // A button of the page, another tab, site or title, and a window with no number still count.
  assert.equal(button('Send', tab, true).content === button('Delete', tab, true).content, false)
  assert.equal(button('You', {}).content === button('Sign in to Chrome?', {}).content, false)
  for (const other of [{ site: 'https://other.example' }, { windowTitle: 'Cart' }])
    assert.equal(button('You').content === button('You', { ...tab, ...other }).content, false)
  assert.notEqual(button('You').tab, button('You', { tab: 'one:2:2' }).tab)
})

test('the offer of a browser to keep a password is not a page that asks for one', () => {
  const field = { role: 'AXSecureTextField', label: '' }

  assert.equal(form({ ...field, inPage: true }).secure, true)
  assert.equal(form(field).secure, false)
  assert.equal(form().secure, false)
  const nodes = [{ index: 0, parent_index: null, ...field }] as unknown as AxSnapshot['nodes']

  assert.equal(form(undefined, { nodes, site: undefined }).secure, true)
})
