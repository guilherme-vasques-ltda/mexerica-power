import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { ChatCaptain, ChatLine } from './captain-chat-client'

const dom = new Window()

for (const key of Object.getOwnPropertyNames(dom)) {
  if (!(key in globalThis))
    Object.defineProperty(globalThis, key, {
      configurable: true,
      writable: true,
      value: Reflect.get(dom, key),
    })
}
Object.defineProperty(globalThis, 'window', { configurable: true, writable: true, value: dom })
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: dom.navigator })
dom.localStorage.setItem('nuphos.locale', 'en')
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
const { createRoot } = await import('react-dom/client')

const calls: unknown[][] = []
let failSends = 0
let c2Waiting = false
const captains: ChatCaptain[] = [
  { id: 'c1', name: 'Powers', face: '🍊', status: 'working', needsYou: true, ask: 'Can I merge?' },
  { id: 'c2', name: 'Docs', status: 'idle', needsYou: false },
]
const lines: ChatLine[] = [
  { id: 'm1', from: 'person', author: 'Guilherme', text: 'Status?', at: null },
  { id: 'm2', from: 'captain', text: 'Open https://evil.test now', at: null },
]
const real = await import('./captain-chat-client')

mock.module('../../hooks/useCurrentUser', () => ({ useCurrentUser: () => ({ id: 'me' }) }))
mock.module('../../components/ui/select', () => ({
  AppSelect: (props: {
    ariaLabel: string
    value: string
    options: { value: string; label: string }[]
    onValueChange: (value: string) => void
  }) =>
    createElement(
      'select',
      {
        'aria-label': props.ariaLabel,
        value: props.value,
        onChange: (event: { target: { value: string } }) => props.onValueChange(event.target.value),
      },
      props.options.map((o) => createElement('option', { key: o.value, value: o.value }, o.label)),
    ),
}))
mock.module('./captain-chat-client', () => ({
  ...real,
  readCaptains: async () => captains,
  readCaptainChat: async (_t: string, _c: string, id: string, at: Record<string, string> = {}) => {
    calls.push(['read', id, at])

    return {
      messages: id === 'c1' ? lines : id === 'c2' && c2Waiting ? [lines[0]!] : [],
      older: null,
      newer: null,
      partial: false,
    }
  },
  sendToCaptain: async (...args: unknown[]) => {
    calls.push(['send', ...args.slice(2)])
    if (failSends-- > 0) throw new Error('network')
  },
  stopCaptain: async (...args: unknown[]) => {
    calls.push(['stop', ...args.slice(2)])
  },
}))
const { CaptainChat } = await import('./CaptainChat')

async function open(draft = '') {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(async () => {
    root.render(
      createElement(CaptainChat, {
        teamId: 'team',
        connectionId: 'conn',
        draft,
        onClose: () => {},
      }),
    )
  })
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20))
  })
  const button = (label: string) =>
    [...container.querySelectorAll('button')].find((b) => b.textContent === label)
  const typeIn = async (value: string) => {
    const box = container.querySelector('textarea')!

    await act(() => {
      Object.getOwnPropertyDescriptor(dom.HTMLTextAreaElement.prototype, 'value')!.set!.call(
        box,
        value,
      )
      box.dispatchEvent(new dom.Event('input', { bubbles: true }) as never)
    })
  }

  return {
    container,
    button,
    typeIn,
    click: async (label: string) => {
      await act(async () => button(label)!.click())
    },
    close: async () => {
      await act(() => root.unmount())
      container.remove()
    },
  }
}

test('the captain that waits comes first, its question on top, and messages as plain text', async () => {
  calls.length = 0
  const view = await open()

  try {
    const text = view.container.textContent ?? ''

    assert.match(text, /Can I merge\?/)
    assert.match(text, /GuilhermeStatus\?/)
    assert.match(text, /PowersOpen https:\/\/evil\.test now/)
    assert.equal(view.container.querySelector('a'), null)
    assert.deepEqual(calls[0], ['read', 'c1', {}])
  } finally {
    await view.close()
  }
})

test('a message goes out only after the text and the captain are checked, once per key', async () => {
  calls.length = 0
  failSends = 1
  const view = await open('About “Menu”: ')

  try {
    assert.equal(view.container.querySelector('textarea')?.value, 'About “Menu”: ')
    await view.typeIn('  Ship it  ')
    await view.click('Review')
    assert.equal(calls.filter((c) => c[0] === 'send').length, 0)
    assert.match(view.container.textContent ?? '', /Send to Powers:Ship it/)
    await view.click('Send')
    assert.match(view.container.textContent ?? '', /will not be sent twice/)
    await view.click('Send')
    const sends = calls.filter((c) => c[0] === 'send')

    assert.equal(sends.length, 2)
    assert.deepEqual(sends[0]?.slice(1, 3), ['c1', 'Ship it'])
    assert.equal(sends[0]?.[3], sends[1]?.[3])
    assert.equal(view.container.querySelector('textarea')?.value, '')
  } finally {
    failSends = 0
    await view.close()
  }
})

test('stopping the reply asks first; drafts stay with their captain', async () => {
  calls.length = 0
  const view = await open()

  try {
    await view.click('Stop the reply')
    assert.equal(calls.filter((c) => c[0] === 'stop').length, 0)
    assert.match(view.container.textContent ?? '', /Its crew keeps working/)
    const confirm = view.container.querySelector('[role="group"] button') as unknown as {
      click: () => void
    }

    await act(async () => confirm.click())
    assert.deepEqual(
      calls.filter((c) => c[0] === 'stop'),
      [['stop', 'c1']],
    )
    await view.typeIn('For Powers')
    const select = view.container.querySelector('select')!

    select.value = 'c2'
    await act(async () => {
      select.dispatchEvent(new dom.Event('change', { bubbles: true }) as never)
    })
    assert.equal(view.container.querySelector('textarea')?.value, '')
    assert.equal(view.button('Stop the reply'), undefined)
    select.value = 'c1'
    await act(async () => {
      select.dispatchEvent(new dom.Event('change', { bubbles: true }) as never)
    })
    assert.equal(view.container.querySelector('textarea')?.value, 'For Powers')
  } finally {
    await view.close()
  }
})

test('stop shows while the captain works on the person’s last message, even before its status says so', async () => {
  calls.length = 0
  c2Waiting = true
  const view = await open()

  try {
    const select = view.container.querySelector('select')!

    select.value = 'c2'
    await act(async () => {
      select.dispatchEvent(new dom.Event('change', { bubbles: true }) as never)
    })
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20))
    })
    assert.ok(view.button('Stop the reply'))
  } finally {
    c2Waiting = false
    await view.close()
  }
})
