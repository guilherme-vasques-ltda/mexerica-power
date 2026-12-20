import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'bun:test'

import { composerSendKeyRow } from '../src/mexerica/composer-send-option'
import { setLocale } from '../src/shared/i18n'

type Store = Record<string, unknown>

class FakeElement {
  className = ''
  id = ''
  type = ''
  checked = false
  private text = ''
  private children: FakeElement[] = []
  private attributes: Record<string, string> = {}
  private listeners: Record<string, () => unknown> = {}

  get textContent(): string {
    return this.text + this.children.map((child) => child.textContent).join('')
  }
  set textContent(value: string) {
    this.text = value
  }
  append(...nodes: FakeElement[]) {
    this.children.push(...nodes)
  }
  setAttribute(name: string, value: string) {
    this.attributes[name] = value
  }
  getAttribute(name: string): string | null {
    return this.attributes[name] ?? null
  }
  addEventListener(type: string, listener: () => unknown) {
    this.listeners[type] = listener
  }
  async fire(type: string) {
    await this.listeners[type]?.()
  }
  find(match: (node: FakeElement) => boolean): FakeElement | undefined {
    for (const child of this.children) {
      const found = match(child) ? child : child.find(match)

      if (found) return found
    }
  }
}

const row = (current: unknown, mac: boolean, onSaved: () => void = () => {}) =>
  composerSendKeyRow(current, mac, onSaved) as unknown as FakeElement
const inputOf = (element: FakeElement) =>
  element.find((node) => node.type === 'checkbox') as FakeElement
const byId = (element: FakeElement, id: string | null) => element.find((node) => node.id === id)
const g = globalThis as unknown as { chrome?: unknown; document?: unknown }
const previous = { chrome: g.chrome, document: g.document }
let store: Store = {}
let failWrites = false

beforeAll(() => {
  g.document = { createElement: () => new FakeElement() }
  g.chrome = {
    storage: {
      local: {
        get: async (key: string) => ({ [key]: store[key] }),
        set: async (patch: Store) => {
          if (failWrites) throw new Error('quota')
          store = { ...store, ...patch }
        },
      },
    },
  }
})

afterAll(() => {
  g.chrome = previous.chrome
  g.document = previous.document
})

beforeEach(() => {
  store = {}
  failWrites = false
  setLocale('en')
})

const savedMode = () =>
  (Object.values(store)[0] as { composerSendKeyMode?: string } | undefined)?.composerSendKeyMode

const change = async (input: FakeElement, checked: boolean) => {
  input.checked = checked
  await input.fire('change')
}

describe('composer send key option', () => {
  it('names the switch and shows the shortcut for each system', () => {
    const element = row(undefined, false)
    const input = inputOf(element)

    expect(input.checked).toBe(false)
    expect(byId(element, input.getAttribute('aria-labelledby'))?.textContent).toBe(
      'Enter starts a new line',
    )
    expect(byId(element, input.getAttribute('aria-describedby'))?.textContent).toBe(
      'Send with Ctrl+Enter. The shortcut never stops a reply in progress.',
    )
    expect(row('enter-for-newline', true).textContent).toContain('⌘ Enter')
    expect(inputOf(row('enter-for-newline', true)).checked).toBe(true)
  })

  it('reads an unknown stored value as the default', () => {
    expect(inputOf(row('corrupt', false)).checked).toBe(false)
  })

  it('saves both choices and confirms each one', async () => {
    let saved = 0
    const input = inputOf(row(undefined, false, () => saved++))

    await change(input, true)
    expect(savedMode()).toBe('enter-for-newline')
    await change(input, false)
    expect(savedMode()).toBe('enter-to-send')
    expect(saved).toBe(2)
  })

  it('puts the switch back when storage refuses the write', async () => {
    let saved = 0
    const input = inputOf(row(undefined, false, () => saved++))

    failWrites = true
    await change(input, true)
    expect(input.checked).toBe(false)
    expect(savedMode()).toBeUndefined()
    expect(saved).toBe(0)
  })

  it('translates the copy', () => {
    setLocale('pt-BR')
    expect(row(undefined, false).textContent).toContain('Enter começa uma nova linha')
  })
})
