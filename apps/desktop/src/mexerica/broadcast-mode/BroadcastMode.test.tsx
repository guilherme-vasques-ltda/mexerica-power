import assert from 'node:assert/strict'

import { afterEach, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  localStorage: dom.localStorage,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const { createRoot } = await import('react-dom/client')
const { setStorageAccount } = await import('../../app/accountStorage')
const { BROADCAST_MODE_STORAGE_KEY, getBroadcastMode, setBroadcastMode, toggleBroadcastMode } =
  await import('./broadcastStore')
const { BroadcastModeSetting } = await import('./BroadcastModeSetting')
const { BroadcastModeHost } = await import('./BroadcastModeHost')
const { broadcastTermsKey, keepBroadcastTermsOf, saveBroadcastTerms, setBroadcastTermsDraft } =
  await import('./broadcastTermsStore')
const { toastManager } = await import('../../components/ui/toast')
const { signOutLocally } = await import('../../app/signOutLocally')

afterEach(() => {
  setBroadcastMode(false)
  setStorageAccount(null)
  dom.localStorage.clear()
  dom.document.body.innerHTML = ''
  dom.document.documentElement.removeAttribute('data-broadcast-mode')
  delete (dom as unknown as { api?: unknown }).api
})

test('custom terms are editable by label, leave the DOM while sharing, and return when turned off', async () => {
  setStorageAccount('profile-a@example.invalid')
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() => root.render(createElement(BroadcastModeSetting)))
  const editor = container.querySelector('textarea')!
  const label = container.querySelector('label')!
  const setValue = Object.getOwnPropertyDescriptor(dom.HTMLTextAreaElement.prototype, 'value')!.set!

  assert.equal(label.htmlFor, editor.id)
  assert.ok(dom.document.getElementById(editor.getAttribute('aria-describedby')!))
  await act(() => {
    setValue.call(editor, '  Aster North\nASTER NORTH  ')
    editor.dispatchEvent(new dom.Event('input', { bubbles: true }))
  })
  await act(() => container.querySelector('button[type="submit"]')!.click())
  assert.equal(dom.localStorage.getItem(broadcastTermsKey()!), 'Aster North')
  assert.equal(editor.value, 'Aster North')

  await act(() => setBroadcastMode(true))
  assert.equal(container.querySelector('textarea'), null)
  assert.doesNotMatch(container.textContent!, /Aster North/)
  assert.match(container.textContent!, /Turn off broadcast mode to view or edit your list/)
  assert.equal(saveBroadcastTerms(broadcastTermsKey()!, 'Replacement'), 'failed')

  await act(() => setBroadcastMode(false))
  assert.equal(container.querySelector('textarea')!.value, 'Aster North')
  await act(() => root.unmount())
})

async function openSettings() {
  const page = dom.document.createElement('div')

  dom.document.body.append(page)
  const root = createRoot(page as unknown as HTMLElement)

  await act(() =>
    root.render([
      createElement(BroadcastModeSetting, { key: 'setting' }),
      createElement(BroadcastModeHost, { key: 'host' }),
    ]),
  )

  return {
    page,
    editor: () => page.querySelector('textarea'),
    close: () => act(() => root.unmount()),
    type: (text: string) =>
      act(() => {
        const editor = page.querySelector('textarea')!

        Object.getOwnPropertyDescriptor(dom.HTMLTextAreaElement.prototype, 'value')!.set!.call(
          editor,
          text,
        )
        editor.dispatchEvent(new dom.Event('input', { bubbles: true }))
      }),
  }
}

const otherWindow = (value: string | null) => {
  if (value) dom.localStorage.setItem(BROADCAST_MODE_STORAGE_KEY, value)
  else dom.localStorage.removeItem(BROADCAST_MODE_STORAGE_KEY)
  dom.dispatchEvent(
    new dom.StorageEvent('storage', { key: BROADCAST_MODE_STORAGE_KEY, newValue: value }),
  )
}

test('turning the mode on from anywhere saves the unsaved list and covers it', async () => {
  let shortcut: (action: string) => void = () => {}

  const onAppShortcut = (listener: typeof shortcut) => {
    shortcut = listener

    return () => {}
  }

  Object.assign(dom, { api: { onAppShortcut } })
  setStorageAccount('draft@example.invalid')
  const name = dom.document.createElement('p')

  name.textContent = 'Aster North'
  dom.document.body.append(name)
  const settings = await openSettings()
  const ways = {
    switch: () => settings.page.querySelector<HTMLElement>('[role="switch"]')!.click(),
    'shortcut and menu': () => shortcut('toggle-broadcast-mode'),
    palette: () => toggleBroadcastMode(),
    'another window': () => otherWindow('1'),
  }

  for (const [way, turnOn] of Object.entries(ways)) {
    await settings.type('Aster North')
    await act(turnOn)
    assert.equal(getBroadcastMode(), true, way)
    assert.equal(dom.localStorage.getItem(broadcastTermsKey()!), 'Aster North', way)
    assert.equal(name.hasAttribute('data-broadcast-mask'), true, way)
    assert.equal(settings.editor(), null, way)
    await act(() => setBroadcastMode(false))
    await act(() => saveBroadcastTerms(broadcastTermsKey()!, ''))
  }
  await settings.close()
})

test('an invalid unsaved list does not stop the mode, warns, and comes back afterwards', async () => {
  setStorageAccount('invalid@example.invalid')
  saveBroadcastTerms(broadcastTermsKey()!, 'Oval South')
  const notices: string[] = []
  const stop = toastManager[' subscribe'](({ options }) => notices.push(String(options.title)))
  const settings = await openSettings()
  const invalid = `Aster North\n${'x'.repeat(121)}`

  await settings.type(invalid)
  await act(() => setBroadcastMode(true))
  assert.equal(getBroadcastMode(), true)
  assert.deepEqual(notices, ['Your new terms are not hidden yet'])
  assert.equal(dom.localStorage.getItem(broadcastTermsKey()!), 'Oval South')
  assert.doesNotMatch(settings.page.innerHTML, /Aster North/)
  await settings.close()

  const reopened = await openSettings()

  assert.doesNotMatch(reopened.page.innerHTML, /Aster North/)
  await act(() => setBroadcastMode(false))
  assert.equal(reopened.editor()!.value, invalid)
  await reopened.type('Oval South')
  await act(() => saveBroadcastTerms(broadcastTermsKey()!, 'Oval South'))
  await reopened.close()
  stop()
})

test('signing out erases the list, keeps it covering until the reload, and restores it on failure', async () => {
  const user = { id: 'a' } as Parameters<ReturnType<typeof signOutLocally>>[0]

  setStorageAccount('b@example.invalid')
  const keyB = broadcastTermsKey()!

  saveBroadcastTerms(keyB, 'Oval South')
  setStorageAccount('a@example.invalid')
  const keyA = broadcastTermsKey()!

  saveBroadcastTerms(keyA, 'Aster North')
  const name = dom.document.createElement('p')

  name.textContent = 'Aster North'
  dom.document.body.append(name)
  const settings = await openSettings()

  await act(() => setBroadcastMode(true))
  let undo = signOutLocally()

  await act(() => dom.dispatchEvent(new dom.StorageEvent('storage', { key: keyA })))
  assert.equal(dom.localStorage.getItem(keyA), null)
  assert.equal(dom.localStorage.getItem(keyB), 'Oval South')
  assert.equal(name.hasAttribute('data-broadcast-mask'), true)
  await act(() => undo(user))
  assert.equal(dom.localStorage.getItem(keyA), 'Aster North')

  undo = signOutLocally(true)
  assert.deepEqual(
    [keyA, keyB].map((key) => dom.localStorage.getItem(key)),
    [null, null],
  )
  await act(() => undo(user))
  assert.equal(dom.localStorage.getItem(keyB), 'Oval South')
  await settings.close()
})

test('the list of an account no longer signed in here is erased, and nothing else', () => {
  const terms = ['a', 'b', 'c'].map((id) => {
    setStorageAccount(`${id}@example.invalid`)
    const key = broadcastTermsKey()!

    saveBroadcastTerms(key, 'Aster North')

    return key
  })

  dom.localStorage.setItem('other-setting@c@example.invalid', 'kept')
  keepBroadcastTermsOf(['a@example.invalid', 'b@example.invalid'])
  assert.deepEqual(
    terms.map((key) => dom.localStorage.getItem(key)),
    ['Aster North', 'Aster North', null],
  )
  assert.equal(dom.localStorage.getItem('other-setting@c@example.invalid'), 'kept')
})

test('an unsaved list is not written back when the mode is turned on after signing out', async () => {
  const user = { id: 'a' } as Parameters<ReturnType<typeof signOutLocally>>[0]

  setStorageAccount('a@example.invalid')
  const key = broadcastTermsKey()!

  setBroadcastTermsDraft(key, 'Aster North')
  const undo = signOutLocally()

  setBroadcastMode(true)
  assert.equal(dom.localStorage.getItem(key), null)
  setBroadcastMode(false)
  undo(user)
  setBroadcastMode(true)
  assert.equal(dom.localStorage.getItem(key), 'Aster North')
})

test('an open window refreshes the current profile masks when another window saves', async () => {
  setStorageAccount('same-user@backend-a.example.invalid')
  const profileA = broadcastTermsKey()!

  assert.equal(saveBroadcastTerms(profileA, 'Aster North'), 'saved')
  setStorageAccount('same-user@backend-b.example.invalid')
  const profileB = broadcastTermsKey()!

  assert.equal(saveBroadcastTerms(profileB, 'Oval South'), 'saved')
  setStorageAccount('same-user@backend-a.example.invalid')
  assert.equal(saveBroadcastTerms(profileA, 'x'.repeat(121)), 'invalid')
  setBroadcastMode(true)

  const container = dom.document.createElement('div')

  container.innerHTML =
    '<p id="aster">Aster North</p><p id="oval">Oval South</p><input value="Oval South" />'
  dom.document.body.append(container)
  const host = dom.document.createElement('div')

  dom.document.body.append(host)
  const root = createRoot(host as unknown as HTMLElement)

  await act(() => root.render(createElement(BroadcastModeHost)))
  const masked = (selector: string) =>
    container.querySelector(selector)?.hasAttribute('data-broadcast-mask')

  assert.equal(masked('#aster'), true)
  assert.equal(masked('#oval'), false)
  assert.equal(masked('input'), false)

  await act(() => {
    dom.localStorage.setItem(profileA, 'Oval South')
    dom.dispatchEvent(new dom.StorageEvent('storage', { key: profileA, newValue: 'Oval South' }))
  })
  assert.equal(masked('#aster'), false)
  assert.equal(masked('#oval'), true)
  assert.equal(masked('input'), true)
  assert.equal(container.querySelector('input')?.value, 'Oval South')

  await act(() => {
    dom.localStorage.setItem(profileA, 'Aster North')
    dom.dispatchEvent(new dom.StorageEvent('storage', { key: profileA, newValue: 'Aster North' }))
    setStorageAccount('same-user@backend-b.example.invalid')
  })
  assert.equal(masked('#aster'), false)
  assert.equal(masked('#oval'), true)
  await act(() => setStorageAccount(null))
  assert.equal(masked('#aster'), false)
  assert.equal(masked('#oval'), false)
  await act(() => root.unmount())
})

test('settings switch toggles broadcast mode, persists in localStorage, and leaves values intact', async () => {
  const container = dom.document.createElement('div')
  const field = dom.document.createElement('input')

  field.type = 'text'
  field.value = 'alice@example.com'
  dom.document.body.append(field, container)

  const root = createRoot(container as unknown as HTMLElement)

  await act(() =>
    root.render(
      createElement(
        'div',
        null,
        createElement(BroadcastModeSetting),
        createElement(BroadcastModeHost),
      ),
    ),
  )

  const toggle = container.querySelector('[role="switch"]') as HTMLButtonElement | null

  assert.ok(toggle)
  assert.equal(toggle.getAttribute('aria-checked'), 'false')
  assert.equal(container.querySelector('[role="status"]'), null)

  await act(() => {
    toggle.click()
  })

  assert.equal(getBroadcastMode(), true)
  assert.equal(dom.localStorage.getItem(BROADCAST_MODE_STORAGE_KEY), '1')
  assert.equal(toggle.getAttribute('aria-checked'), 'true')
  assert.equal(dom.document.documentElement.getAttribute('data-broadcast-mode'), 'on')
  assert.equal(field.hasAttribute('data-broadcast-mask'), true)
  assert.equal(field.value, 'alice@example.com')

  const pill = container.querySelector('[role="status"]')

  assert.ok(pill)
  assert.match(pill.textContent ?? '', /Broadcast mode on/)

  const turnOff = pill.querySelector('button')

  assert.ok(turnOff)
  await act(() => {
    turnOff.click()
  })

  assert.equal(getBroadcastMode(), false)
  assert.equal(dom.localStorage.getItem(BROADCAST_MODE_STORAGE_KEY), null)
  assert.equal(dom.document.documentElement.hasAttribute('data-broadcast-mode'), false)
  assert.equal(field.hasAttribute('data-broadcast-mask'), false)
  assert.equal(field.value, 'alice@example.com')

  await act(() => root.unmount())
})

test('BroadcastModeHost toggles on toggle-broadcast-mode app shortcut', async () => {
  let handler: ((action: string) => void) | undefined

  Object.assign(dom, {
    api: {
      onAppShortcut: (cb: (action: string) => void) => {
        handler = cb

        return () => {
          handler = undefined
        }
      },
    },
  })

  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() => root.render(createElement(BroadcastModeHost)))
  assert.ok(handler)

  await act(() => {
    handler?.('toggle-broadcast-mode')
  })
  assert.equal(getBroadcastMode(), true)
  assert.ok(container.querySelector('[role="status"]'))

  await act(() => {
    handler?.('toggle-broadcast-mode')
  })
  assert.equal(getBroadcastMode(), false)
  assert.equal(container.querySelector('[role="status"]'), null)

  await act(() => root.unmount())
  assert.equal(handler, undefined)
})
