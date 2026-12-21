import assert from 'node:assert/strict'
import test from 'node:test'
import { setImmediate } from 'node:timers/promises'

test('unavailable secure storage clears the field and stops further writes until the window closes', async (t) => {
  const calls: string[] = []
  const notice = 'fixture-storage-message'
  const controls = new Map<string, ReturnType<typeof control>>()
  const domReady = control()
  let focused = ''

  function control(name?: string) {
    const listeners = new Map<string, (event: object) => void>()
    const attributes = new Map<string, string>()

    return {
      value: '',
      type: 'password',
      disabled: false,
      readOnly: false,
      textContent: '',
      dataset: { storageUnavailable: notice },
      attributes,
      focus() {
        focused = name ?? ''
      },
      setAttribute: (key: string, value: string) => attributes.set(key, value),
      removeAttribute: (key: string) => attributes.delete(key),
      addEventListener: (type: string, listener: (event: object) => void) =>
        listeners.set(type, listener),
      fire(type: string) {
        listeners.get(type)?.({ isTrusted: true, preventDefault: () => undefined })
      },
    }
  }

  const getElementById = (id: string) => {
    const existing = controls.get(id)

    if (existing) return existing
    const next = control(id)

    controls.set(id, next)

    return next
  }
  const globals = {
    addEventListener: domReady.addEventListener,
    document: {
      getElementById,
      querySelector: () => ({ getBoundingClientRect: () => ({ height: 200 }) }),
    },
    ResizeObserver: class {
      observe() {
        return undefined
      }
    },
  }

  for (const [key, value] of Object.entries(globals)) {
    Object.defineProperty(globalThis, key, { value, configurable: true })
    t.after(() => Reflect.deleteProperty(globalThis, key))
  }
  t.mock.module('electron', {
    namedExports: {
      ipcRenderer: {
        async invoke(_channel: string, action: string) {
          calls.push(action)

          if (action === 'test') return 'tested'
          if (action === 'save') return 'storageUnavailable'

          return null
        },
      },
    },
  })
  await import('./credential-preload.ts')
  domReady.fire('DOMContentLoaded')
  const field = getElementById('key')
  const status = getElementById('status')

  field.value = 'fictional-key'
  field.fire('input')
  getElementById('credential').fire('submit')
  await setImmediate()

  assert.equal(field.value, '')
  assert.equal(field.type, 'password')
  assert.equal(field.readOnly, true)
  assert.equal(field.attributes.has('aria-invalid'), false)
  assert.equal(status.textContent, notice)
  assert.equal(focused, 'cancel')
  for (const id of ['save', 'test', 'paste', 'show', 'reuse', 'remove'])
    assert.equal(getElementById(id).disabled, true, id)

  getElementById('credential').fire('submit')
  getElementById('cancel').fire('click')
  assert.deepEqual(calls, ['ending', 'size', 'test', 'save', 'cancel'])
})
