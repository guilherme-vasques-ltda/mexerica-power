import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { WhatsappOp } from './client'
import type { ContactsPage } from './contacts'
import type { BotTranscription, WhatsappCapabilities, WhatsappNumber } from './contract'
import type { MessagesPage } from './messages'
import type { ReactNode } from 'react'

const OFFER: WhatsappCapabilities = {
  riskNoticeVersion: 1,
  pairing: ['qr', 'code'],
  wake: ['on-demand', 'each-message', 'interval'],
  power: ['view', 'reply-direct', 'reply-groups'],
  sendModes: ['ask', 'auto'],
  intervalMinutes: { min: 15, max: 1440 },
  disconnectLocal: true,
  contacts: false,
  transcription: null,
}
const WITH_TRANSCRIPTION: WhatsappCapabilities = {
  ...OFFER,
  transcription: { media: ['audio', 'video'], contacts: ['marked', 'all'] },
}
const LINKED: WhatsappNumber = {
  state: 'connected',
  maskedNumber: '+55 •• ••••-••50',
  pairedAt: '2026-12-01T10:00:00.000Z',
  settings: { wake: 'on-demand', intervalMinutes: 60, power: 'view', sendMode: 'ask' },
  riskAccepted: true,
  turnRefusal: null,
}

let capabilities: WhatsappCapabilities | null = null
let number: WhatsappNumber = LINKED
let transcription: BotTranscription | null = null
let contactsPage: ContactsPage | null = null
let messagesPage: MessagesPage | null = null
const calls: WhatsappOp['kind'][] = []

const unsubscribe = () => null
const dom = new Window()

Object.defineProperty(dom.HTMLElement.prototype, 'animate', { value: undefined })
Object.defineProperty(dom, 'api', {
  value: {
    mexericaWhatsappCapabilities: async () => capabilities,
    mexericaWhatsapp: async (_team: string, _bot: string, op: WhatsappOp) => {
      calls.push(op.kind)

      if (op.kind === 'contacts') return contactsPage
      if (op.kind === 'messages') return messagesPage
      if (op.kind === 'readContact') return contactsPage?.contacts[0]
      if (op.kind === 'markContact') return { ...contactsPage?.contacts[0], marked: op.marked }

      return op.kind === 'transcription' ? transcription : number
    },
    mexericaWhatsappPairStart: () => Promise.resolve(),
    mexericaWhatsappPairStop: () => Promise.resolve(),
    onMexericaWhatsappPairing: () => unsubscribe,
  },
})
mock.module('posthog-js', () => ({ default: {} }))
mock.module('../../components/Modal', () => ({
  Modal: ({ open, children }: { open: boolean; children: ReactNode }) => (open ? children : null),
}))

for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  navigator: dom.navigator,
  HTMLElement: dom.HTMLElement,
  Element: dom.Element,
  Node: dom.Node,
  ResizeObserver: dom.ResizeObserver,
  MutationObserver: dom.MutationObserver,
  getComputedStyle: (element: Element) => dom.getComputedStyle(element as never),
  requestAnimationFrame: (callback: FrameRequestCallback) => dom.requestAnimationFrame(callback),
  cancelAnimationFrame: (id: number) => dom.cancelAnimationFrame(id),
  IS_REACT_ACT_ENVIRONMENT: true,
})) {
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
}

const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../lib/query/client')
const { CurrentUserContext } = await import('../../hooks/useCurrentUser')
const { BotWhatsappSection } = await import('./WhatsappSection')

const viewer = { id: 'viewer', name: 'Test', username: 'test', email: '' }
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 50)))

async function render(owned = true) {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(async () =>
    root.render(
      <CurrentUserContext value={viewer}>
        <BotWhatsappSection teamId="team" bot="bot" owned={owned} />
      </CurrentUserContext>,
    ),
  )
  await settle()

  return {
    container,
    open: async () => {
      const row = [...container.querySelectorAll('button')].find((b) =>
        b.textContent?.includes('WhatsApp'),
      )

      await act(async () => row?.click())
      await settle()
    },
    unmount: async () => {
      await act(() => root.unmount())
      container.remove()
      queryClient.clear()
      calls.length = 0
    },
  }
}

test('a server without WhatsApp (old, or the area off) shows nothing and asks nothing', async () => {
  capabilities = null
  const view = await render()

  try {
    assert.equal(view.container.innerHTML, '')
    assert.deepEqual(calls, [])
  } finally {
    await view.unmount()
  }
})

test("someone else's Bot shows nothing, even with WhatsApp on", async () => {
  capabilities = OFFER
  const view = await render(false)

  try {
    assert.equal(view.container.innerHTML, '')
    assert.deepEqual(calls, [])
  } finally {
    await view.unmount()
  }
})

test('a server before turnRefusal and without the transcription offer: no warning, no switches', async () => {
  capabilities = OFFER
  number = LINKED
  transcription = null
  const view = await render()

  try {
    assert.match(view.container.textContent ?? '', /\+55 •• ••••-••50/u)
    await view.open()
    const text = view.container.textContent ?? ''

    assert.match(text, /When the bot wakes/u)
    assert.match(text, /Disconnect/u)
    assert.doesNotMatch(text, /could not answer/u)
    assert.doesNotMatch(text, /Transcribe audio/u)
    assert.ok(!calls.includes('transcription'))
  } finally {
    await view.unmount()
  }
})

test('a turn refusal is named by its reason; without a key the switches show but stay off', async () => {
  capabilities = WITH_TRANSCRIPTION
  number = {
    ...LINKED,
    turnRefusal: { reason: 'runtime_outdated', at: '2026-12-05T10:00:00.000Z' },
  }
  transcription = { audio: true, video: false, contacts: 'marked', ready: false, pending: false }
  const view = await render()

  try {
    assert.match(view.container.textContent ?? '', /Update this bot's runtime/u)
    await view.open()
    const text = view.container.textContent ?? ''

    assert.match(text, /The bot could not answer on WhatsApp/u)
    assert.match(text, /Transcribe audio/u)
    assert.match(text, /Transcribe videos/u)
    assert.match(text, /Whose messages to transcribe/u)
    assert.match(text, /Set up your transcription key/u)
    assert.match(text, /deleted there within 7 days/u)
    const switches = [...view.container.querySelectorAll<HTMLButtonElement>('[role="switch"]')]

    assert.equal(switches.length, 2)
    assert.ok(switches.every((s) => s.disabled))
  } finally {
    await view.unmount()
  }
})

test('an offer whose bot route answers 404 shows no transcription; pending says so', async () => {
  capabilities = WITH_TRANSCRIPTION
  number = LINKED
  transcription = null
  let view = await render()

  try {
    await view.open()
    assert.ok(calls.includes('transcription'))
    assert.doesNotMatch(view.container.textContent ?? '', /Transcribe audio/u)
  } finally {
    await view.unmount()
  }
  transcription = { audio: true, video: true, contacts: 'all', ready: true, pending: true }
  view = await render()
  try {
    await view.open()
    const text = view.container.textContent ?? ''

    assert.match(text, /Applying to WhatsApp…/u)
    assert.ok(
      [...view.container.querySelectorAll<HTMLButtonElement>('[role="switch"]')].every(
        (s) => !s.disabled,
      ),
    )
  } finally {
    await view.unmount()
  }
})

test('before the notice is accepted, only the notice shows', async () => {
  capabilities = OFFER
  number = { ...LINKED, state: 'off', maskedNumber: null, riskAccepted: false }
  const view = await render()

  try {
    await view.open()
    const text = view.container.textContent ?? ''

    assert.match(text, /I understand, continue/u)
    assert.doesNotMatch(text, /Link with QR code/u)
    assert.doesNotMatch(text, /When the bot wakes/u)
  } finally {
    await view.unmount()
  }
})

test('contacts: none yet says how one appears; a listed one is marked with its switch', async () => {
  capabilities = { ...OFFER, contacts: true }
  number = LINKED
  contactsPage = { contacts: [], next: null }
  let view = await render()

  try {
    await view.open()
    assert.match(view.container.textContent ?? '', /after sending a message to this number/u)
  } finally {
    await view.unmount()
  }
  const ana = {
    id: 'a'.repeat(24),
    name: 'Ana',
    maskedNumber: '+55 •• ••••-••50',
    group: false,
    unread: 0,
    lastAt: null,
    last: null,
  }

  contactsPage = { contacts: [{ ...ana, marked: false }], next: null }
  view = await render()
  try {
    await view.open()
    const toggle = view.container.querySelector<HTMLButtonElement>(
      '[aria-label="Wakes the bot: Ana"]',
    )

    assert.ok(toggle)
    await act(async () => {
      toggle.click()
      await Promise.resolve()
    })
    assert.ok(calls.includes('markContact'))
  } finally {
    await view.unmount()
  }
})

test('Conversations: the owner reads a chat, plain, marked read on opening; search filters the list', async () => {
  capabilities = { ...OFFER, contacts: true }
  number = LINKED
  const at = new Date().toISOString()
  const ana = {
    id: 'a'.repeat(24),
    name: 'Ana',
    maskedNumber: '+55 •• ••••-••50',
    group: false,
    marked: true,
    unread: 2,
    lastAt: at,
    last: { by: 'bot' as const, text: 'Até amanhã', media: null },
  }
  const bia = { ...ana, id: 'b'.repeat(24), name: 'Bia', unread: 0, last: null }
  const message = {
    by: 'contact' as const,
    unconfirmed: false,
    kind: 'text' as const,
    senderName: null,
    at,
    media: null,
    transcript: null,
    stored: null,
  }

  contactsPage = { contacts: [ana, bia], next: null }
  messagesPage = {
    messages: [
      { ...message, id: 'c'.repeat(24), by: 'bot', unconfirmed: true, text: 'Até amanhã' },
      { ...message, id: 'd'.repeat(24), text: 'veja https://exemplo.test' },
      {
        ...message,
        id: 'e'.repeat(24),
        kind: 'other',
        text: null,
        media: { type: 'audio', seconds: 65 },
        transcript: 'Bom dia',
      },
    ],
    next: null,
  }
  const view = await render()

  try {
    const row = [...view.container.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Conversations'),
    )

    assert.match(row?.textContent ?? '', /2 unread/u)
    await act(async () => row?.click())
    await settle()
    let text = view.container.textContent ?? ''

    assert.match(text, /Bot: Até amanhã/u)
    assert.match(text, /Choose a conversation/u)
    const search = view.container.querySelector<HTMLInputElement>('input[type="search"]')

    assert.ok(search)
    await act(async () => {
      const set = Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')?.set

      set?.call(search, 'bia')
      search.dispatchEvent(new dom.Event('input', { bubbles: true }) as unknown as Event)
    })
    text = view.container.textContent ?? ''
    assert.doesNotMatch(text, /Bot: Até amanhã/u)
    assert.match(text, /Bia/u)
    await act(async () => {
      const set = Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')?.set

      set?.call(search, '')
      search.dispatchEvent(new dom.Event('input', { bubbles: true }) as unknown as Event)
    })
    const open = [...view.container.querySelectorAll('li button')].find((b) =>
      b.textContent?.includes('Ana'),
    ) as HTMLButtonElement | undefined

    await act(async () => open?.click())
    await settle()
    text = view.container.textContent ?? ''
    assert.match(text, /Only you see these messages/u)
    assert.match(text, /Not confirmed as sent/u)
    assert.match(text, /Voice message · 1:05 · Media not saved/u)
    assert.match(text, /Transcript: Bom dia/u)
    assert.equal(view.container.querySelector('a[href]'), null)
    assert.ok(calls.includes('messages'))
    assert.ok(calls.includes('readContact'))
    assert.ok(!calls.some((kind) => kind === 'markContact'))
  } finally {
    await view.unmount()
    contactsPage = null
    messagesPage = null
  }
})

test('Conversations stays hidden on a server without the contact routes, or with the number off', async () => {
  capabilities = OFFER
  number = LINKED
  let view = await render()

  try {
    assert.doesNotMatch(view.container.textContent ?? '', /Conversations/u)
  } finally {
    await view.unmount()
  }
  capabilities = { ...OFFER, contacts: true }
  number = { ...LINKED, state: 'off' }
  view = await render()
  try {
    assert.doesNotMatch(view.container.textContent ?? '', /Conversations/u)
    assert.ok(!calls.includes('contacts'))
  } finally {
    await view.unmount()
  }
})
