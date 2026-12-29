import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { BotStorageOp, StoredFile } from '../files/contract'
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
  mediaStored: false,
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

const PICTURE = 'data:image/jpeg;base64,AQID'

let capabilities: WhatsappCapabilities | null = null
let number: WhatsappNumber = LINKED
let transcription: BotTranscription | null = null
let contactsPage: ContactsPage | null = null
let proposals: import('./drafts').Draft[] = []
let decision: WhatsappOp | undefined
let messagesPage: MessagesPage | null = null
let connected = true
const calls: WhatsappOp['kind'][] = []
let mediaFiles: StoredFile[] = []
const storageOps: BotStorageOp[] = []
const bytesRead: string[] = []

const unsubscribe = () => null
const dom = new Window()

Object.defineProperty(dom.HTMLElement.prototype, 'animate', { value: undefined })
Object.defineProperty(dom, 'api', {
  value: {
    mexericaWhatsappCapabilities: async () => capabilities,
    mexericaComponents: async () => [{ id: 'whatsapp-bridge', installed: '0.1.0' }],
    onMexericaComponents: () => unsubscribe,
    mexericaWhatsapp: async (_team: string, _bot: string, op: WhatsappOp) => {
      calls.push(op.kind)

      if (op.kind === 'readContact' && !connected) throw new Error('fetch failed')
      if (op.kind === 'contacts') return contactsPage
      if (op.kind === 'drafts') return proposals
      if (op.kind === 'reviewDraft') {
        proposals = proposals.map((row) => ({ ...row, valid: true, revision: row.revision + 1 }))

        return 'reviewed'
      }
      if (op.kind === 'sendDraft' || op.kind === 'discardDraft') {
        decision = op
        proposals = []

        return op.kind === 'sendDraft' ? 'sent' : 'discarded'
      }
      if (op.kind === 'messages') return messagesPage
      if (op.kind === 'readContact') return contactsPage?.contacts[0]
      if (op.kind === 'picture') return op.contactId === 'a'.repeat(24) ? PICTURE : null
      if (op.kind === 'markContact') return { ...contactsPage?.contacts[0], marked: op.marked }

      return op.kind === 'transcription' ? transcription : number
    },
    mexericaBotStorage: async (_team: string, _bot: string, op: BotStorageOp) => {
      storageOps.push(op)
      if (op.kind === 'list') return { files: mediaFiles, folders: [], canWrite: true }
      if (op.kind !== 'removeWhatsappMedia') return null
      const gone = mediaFiles.filter((file) => op.fileIds.includes(file.id))

      mediaFiles = mediaFiles.filter((file) => !op.fileIds.includes(file.id))

      return {
        removed: op.fileIds,
        failed: [],
        freedBytes: gone.reduce((sum, file) => sum + file.size, 0),
      }
    },
    mexericaBotStorageBytes: async (_team: string, _bot: string, fileId: string) => {
      bytesRead.push(fileId)

      return new Uint8Array([1, 2, 3])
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

const { onlineManager } = await import('@tanstack/react-query')
const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../lib/query/client')
const { CurrentUserContext } = await import('../../hooks/useCurrentUser')
const { BotWhatsappSection } = await import('./WhatsappSection')
const { BotWhatsappPane } = await import('./WhatsappPane')
const { closeWhatsappPane } = await import('./pane-state')
const { setPluginComponents } = await import('../plugins/use-plugin-components')

const viewer = { id: 'viewer', name: 'Test', username: 'test', email: '' }
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 50)))

async function render(owned = true, onShowChat?: () => void) {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(async () =>
    root.render(
      <CurrentUserContext value={viewer}>
        <BotWhatsappSection teamId="team" bot="bot" owned={owned} onShowChat={onShowChat} />
        <BotWhatsappPane teamId="team" bot="bot" owned={owned} />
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
      closeWhatsappPane('bot')
      await act(() => root.unmount())
      container.remove()
      queryClient.clear()
      calls.length = 0
      storageOps.length = 0
      bytesRead.length = 0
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

test('without the WhatsApp plugin installed on this computer, the Bot panel shows no WhatsApp', async () => {
  capabilities = OFFER
  number = LINKED
  setPluginComponents([{ id: 'whatsapp-bridge', latest: '0.1.0' }])
  const view = await render()

  try {
    assert.equal(view.container.innerHTML, '')
    assert.deepEqual(calls, [])
  } finally {
    setPluginComponents([{ id: 'whatsapp-bridge', installed: '0.1.0' }])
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

    assert.match(text, /When the Agent wakes/u)
    assert.match(text, /Disconnect/u)
    assert.doesNotMatch(text, /could not answer/u)
    assert.doesNotMatch(text, /Transcribe audio/u)
    assert.ok(!calls.includes('transcription'))
  } finally {
    await view.unmount()
  }
})

test('from the Bot editor, the row opens the panel and brings its chat to view, once', async () => {
  capabilities = OFFER
  number = LINKED
  let shown = 0
  const view = await render(true, () => {
    shown += 1
  })

  try {
    assert.equal(shown, 0)
    await view.open()
    assert.equal(shown, 1)
    assert.match(view.container.textContent ?? '', /When the Agent wakes/u)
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
    assert.match(view.container.textContent ?? '', /Update this Agent's AI/u)
    await view.open()
    const text = view.container.textContent ?? ''

    assert.match(text, /The Agent could not answer on WhatsApp/u)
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
    assert.doesNotMatch(text, /When the Agent wakes/u)
  } finally {
    await view.unmount()
  }
})

test('the person sees how long messages are kept, and what happens while none is picked', async () => {
  const kept = { ...LINKED.settings, retentionDays: 30 }
  const choice = { ...OFFER, retentionDays: [7, 30, 90] }

  for (const [offer, settings, shown, hidden] of [
    [
      { ...choice, host: true },
      { ...kept, retentionChosen: false },
      /Not chosen yet.*they leave the app after 90 days/u,
      /30 days/u,
    ],
    [
      { ...choice, host: true },
      { ...kept, retentionChosen: true },
      /30 days.*also deleted from the Agent's computer/u,
      /Not chosen yet/u,
    ],
    // The server keeps the messages: nothing is said about a computer.
    [choice, { ...kept, retentionChosen: true }, /30 days/u, /Agent's computer/u],
    [OFFER, LINKED.settings, /When the Agent wakes/u, /Keep received messages for/u],
  ] as const) {
    capabilities = offer
    number = { ...LINKED, settings }
    const view = await render()

    try {
      await view.open()
      const text = view.container.textContent ?? ''

      assert.match(text, shown)
      assert.doesNotMatch(text, hidden)
    } finally {
      await view.unmount()
    }
  }
})

test('with the bridge on the bot computer, a runtime without it explains instead of linking', async () => {
  capabilities = { ...OFFER, host: true }
  const off: WhatsappNumber = { ...LINKED, state: 'off', maskedNumber: null }

  for (const [hostReady, missing] of [
    [false, true],
    [true, false],
    [undefined, false],
  ] as const) {
    number = hostReady === undefined ? off : { ...off, hostReady }
    const view = await render()

    try {
      await view.open()
      const text = view.container.textContent ?? ''

      if (missing) {
        assert.match(text, /WhatsApp needs a computer with Mexerica Desktop/u)
        assert.match(text, /never on the server/u)
        assert.match(text, /Change it in AI/u)
        assert.doesNotMatch(text, /Link with QR code/u)
      } else {
        assert.doesNotMatch(text, /WhatsApp needs a computer/u)
        assert.match(text, /Link with QR code/u)
      }
    } finally {
      await view.unmount()
    }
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
      '[aria-label="Wakes the Agent: Ana"]',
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

test('contacts show their picture when the server offers it, else initials; an older server is not asked', async () => {
  const ana = {
    id: 'a'.repeat(24),
    name: 'Ana',
    maskedNumber: '+55 •• ••••-••50',
    group: false,
    marked: false,
    unread: 0,
    lastAt: null,
    last: null,
  }

  number = LINKED
  contactsPage = { contacts: [ana, { ...ana, id: 'b'.repeat(24), name: 'Bia' }], next: null }
  for (const pictures of [true, false]) {
    capabilities = { ...OFFER, contacts: true, pictures }
    const view = await render()

    try {
      await view.open()
      await settle()
      const images = [...view.container.querySelectorAll('img')]

      if (pictures) {
        assert.ok(images.some((img) => img.getAttribute('alt') === 'Ana'))
        assert.ok(images.every((img) => img.getAttribute('src') === PICTURE))
        assert.ok(!images.some((img) => img.getAttribute('alt') === 'Bia'))
        assert.match(view.container.textContent ?? '', /BIBia/u)
      } else {
        assert.equal(images.length, 0)
        assert.ok(!calls.includes('picture'))
      }
    } finally {
      await view.unmount()
    }
  }
  contactsPage = null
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

  proposals = [
    {
      id: 'f'.repeat(24),
      revision: 2,
      account: '***123',
      reference: 'd'.repeat(24),
      text: 'Hello',
      valid: false,
    },
  ]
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

    assert.match(text, /Agent: Até amanhã/u)
    assert.match(text, /Choose a conversation/u)
    const search = view.container.querySelector<HTMLInputElement>('input[type="search"]')

    assert.ok(search)
    await act(async () => {
      const set = Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')?.set

      set?.call(search, 'bia')
      search.dispatchEvent(new dom.Event('input', { bubbles: true }) as unknown as Event)
    })
    text = view.container.textContent ?? ''
    assert.doesNotMatch(text, /Agent: Até amanhã/u)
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
    const field = view.container.querySelector('textarea')

    assert.ok(field)
    assert.equal(field.value, 'Hello')
    assert.match(text, /\*\*\*123/u)
    const buttons = [...view.container.querySelectorAll('button')]

    assert.ok(!buttons.some((b) => b.textContent === 'Send'))
    await act(async () => buttons.find((b) => b.textContent === 'Review again')?.click())
    await settle()
    assert.ok(!calls.includes('sendDraft'))
    assert.ok(calls.includes('reviewDraft'))
    await act(async () => {
      Object.getOwnPropertyDescriptor(dom.HTMLTextAreaElement.prototype, 'value')?.set?.call(
        field,
        'Edited',
      )
      field.dispatchEvent(new dom.Event('input', { bubbles: true }) as unknown as Event)
    })
    await act(async () =>
      [...view.container.querySelectorAll('button')].find((b) => b.textContent === 'Send')?.click(),
    )
    await settle()
    assert.deepEqual(decision, {
      kind: 'sendDraft',
      id: 'f'.repeat(24),
      revision: 3,
      text: 'Edited',
    })
    assert.equal(view.container.querySelector('textarea'), null)
    assert.ok(calls.includes('messages'))
    assert.ok(calls.includes('readContact'))
    assert.ok(!calls.some((kind) => kind === 'markContact'))
  } finally {
    await view.unmount()
    contactsPage = null
    messagesPage = null
  }
})

test('a group draft identifies the chat, never the participant, and shows new context', async () => {
  capabilities = { ...OFFER, contacts: true }
  number = LINKED
  const at = new Date().toISOString()
  const groupCode = 'F0ACAD1234'
  const reference = 'd'.repeat(24)
  const latest = 'e'.repeat(24)
  const group = {
    id: 'a'.repeat(24),
    name: null,
    maskedNumber: null,
    marked: true,
    group: true,
    groupCode,
    unread: 0,
    lastAt: at,
    last: null,
  }
  const msg = {
    by: 'contact' as const,
    unconfirmed: false,
    kind: 'text' as const,
    at,
    media: null,
    transcript: null,
    stored: null,
    senderName: 'Author',
  }
  const draft = {
    id: 'f'.repeat(24),
    revision: 1,
    account: '***123',
    reference,
    latest,
    groupCode,
    text: 'Answer',
    valid: true,
  }

  contactsPage = { contacts: [group], next: null }
  messagesPage = {
    messages: [
      { ...msg, id: latest, text: 'Update' },
      { ...msg, id: reference, text: 'Question' },
    ],
    next: null,
  }
  proposals = [draft, { ...draft, id: 'b'.repeat(24), groupCode: '0000000000' }]
  const view = await render()

  try {
    await act(async () =>
      [...view.container.querySelectorAll('button')]
        .find((b) => b.textContent?.includes('Conversations'))
        ?.click(),
    )
    await settle()
    await act(async () => view.container.querySelector<HTMLButtonElement>('li button')?.click())
    await settle()
    const buttons = [...view.container.querySelectorAll('button')].filter(
      (b) => b.textContent === 'Send',
    )
    const card = buttons[0]?.closest('article')

    assert.equal(buttons[0]?.disabled, false)
    assert.equal(buttons[1]?.disabled, true)
    assert.match(card?.textContent ?? '', /Group #F0ACAD1234/u)
    assert.doesNotMatch(card?.querySelector('p')?.textContent ?? '', /Author/u)
    assert.match(card?.textContent ?? '', /Question.*Latest.*Update/u)
  } finally {
    await view.unmount()
    contactsPage = null
    messagesPage = null
    proposals = []
  }
})

test('Conversations: one opened without a connection is marked read once it returns, if still open', async () => {
  capabilities = { ...OFFER, contacts: true }
  number = LINKED
  const ana = {
    id: 'a'.repeat(24),
    name: 'Ana',
    maskedNumber: null,
    group: false,
    marked: true,
    unread: 2,
    lastAt: new Date().toISOString(),
    last: null,
  }

  contactsPage = { contacts: [ana], next: null }
  messagesPage = { messages: [], next: null }
  const reads = () => calls.filter((kind) => kind === 'readContact').length
  const connect = (on: boolean) =>
    act(async () => {
      connected = on
      onlineManager.setOnline(on)
    })

  try {
    for (const stays of [true, false]) {
      const view = await render()
      const press = async (text: string) => {
        const button = [...view.container.querySelectorAll('button')].find((b) =>
          b.textContent?.includes(text),
        )

        await act(async () => button?.click())
        await settle()
      }

      await press('Conversations')
      await connect(false)
      await press('Ana')
      assert.equal(reads(), 1)
      if (!stays) {
        await act(async () => closeWhatsappPane('bot'))
        // The panel leaves the page once its closing motion ends.
        await act(() => new Promise((resolve) => setTimeout(resolve, 400)))
      }
      await connect(true)
      await settle()
      // Closed before the connection returned, nothing is sent later on its behalf.
      assert.equal(reads(), stays ? 2 : 1)
      await view.unmount()
    }
  } finally {
    await connect(true)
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

test('Media: a saved photo shows from the bot storage; the Media tab removes only what was chosen, after the warning', async () => {
  capabilities = { ...OFFER, contacts: true, mediaStored: true }
  number = LINKED
  const at = new Date().toISOString()
  const old = new Date(Date.now() - 40 * 24 * 60 * 60 * 1000).toISOString()
  const ana = {
    id: 'a'.repeat(24),
    name: 'Ana',
    maskedNumber: '+55 •• ••••-••50',
    group: false,
    marked: true,
    unread: 0,
    lastAt: at,
    last: null,
  }
  const file = (id: string, contentType: string, size: number, when: string): StoredFile => ({
    id,
    folder: 'whatsapp',
    name: `${id}.bin`,
    size,
    contentType,
    state: 'ready',
    origin: 'whatsapp',
    createdAt: when,
    updatedAt: when,
    whatsapp: { messageId: 'm', contactId: ana.id, at: when },
  })

  mediaFiles = [
    file('photo', 'image/jpeg', 2_000_000, at),
    file('voice', 'audio/ogg; codecs=opus', 500_000, at),
    file('report', 'application/pdf', 1_000_000, old),
  ]
  contactsPage = { contacts: [ana], next: null }
  messagesPage = {
    messages: [
      {
        id: 'c'.repeat(24),
        by: 'contact',
        unconfirmed: false,
        kind: 'other',
        text: null,
        senderName: null,
        at,
        media: { type: 'image', seconds: null },
        transcript: null,
        stored: {
          state: 'saved',
          fileId: 'photo',
          name: 'photo.jpg',
          size: 2_000_000,
          contentType: 'image/jpeg',
        },
      },
      {
        id: 'd'.repeat(24),
        by: 'contact',
        unconfirmed: false,
        kind: 'other',
        text: null,
        senderName: null,
        at,
        media: { type: 'video', seconds: 3 },
        transcript: null,
        stored: { state: 'removed', fileId: null, name: null, size: null, contentType: null },
      },
    ],
    next: null,
  }
  const view = await render()
  const button = (label: RegExp) =>
    [...dom.document.body.querySelectorAll('button')].find((b) =>
      label.test(b.textContent ?? ''),
    ) as HTMLButtonElement | undefined
  const click = async (target: { click(): void } | null | undefined) => {
    assert.ok(target)
    await act(async () => target.click())
    await settle()
  }

  try {
    await click(button(/^Conversations/u))
    await click(
      [...view.container.querySelectorAll('li button')].find((b) => b.textContent?.includes('Ana')),
    )
    let text = view.container.textContent ?? ''

    assert.ok(view.container.querySelector('img[alt="photo.jpg"]'))
    assert.deepEqual(bytesRead, ['photo'])
    assert.match(text, /Video · 0:03 · Media removed from this storage/u)
    assert.doesNotMatch(text, /Photo · Media/u)

    await click(button(/^Media$/u))
    text = view.container.textContent ?? ''
    assert.match(text, /until you delete them here/u)
    assert.match(
      view.container.querySelector('[data-testid="media-total"]')?.textContent ?? '',
      /3 files · 3\.5 MB/u,
    )
    assert.ok(!storageOps.some((op) => op.kind === 'removeWhatsappMedia'))

    await click(button(/^Documents$/u))
    await click(button(/^Select all$/u))
    assert.match(view.container.textContent ?? '', /1 selected · 1 MB/u)
    await click(button(/^Remove$/u))
    const warning = dom.document.body.textContent ?? ''

    assert.match(warning, /only from the Agent's storage/u)
    assert.match(warning, /not from WhatsApp on the phone/u)
    assert.ok(!storageOps.some((op) => op.kind === 'removeWhatsappMedia'))
    const buttons = [...dom.document.body.querySelectorAll('button')].filter(
      (b) => b.textContent === 'Remove',
    )

    await click(buttons.at(-1))
    assert.deepEqual(
      storageOps.filter((op) => op.kind === 'removeWhatsappMedia'),
      [{ kind: 'removeWhatsappMedia', fileIds: ['report'] }],
    )
    await click(button(/^All$/u))
    assert.match(
      view.container.querySelector('[data-testid="media-total"]')?.textContent ?? '',
      /2 files · 2\.5 MB/u,
    )
  } finally {
    await view.unmount()
    contactsPage = null
    messagesPage = null
    mediaFiles = []
  }
})
