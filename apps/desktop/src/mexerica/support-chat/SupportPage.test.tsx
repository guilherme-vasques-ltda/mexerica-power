import assert from 'node:assert/strict'

import { beforeEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement, useState } from 'react'

import type {
  SupportDraft,
  SupportTicket,
  SupportTicketRow,
} from '../../../shared/mexerica/support-chat'

const ID = '6b140ad20bb2753991bd2a6e'
const calls: { name: string; args: unknown[] }[] = []
let ready = true
/** Drafts outlive a page, so each test is someone else. */
let person = ''
let people = 0
let release: (() => void) | null = null
let failing = false
let tickets: SupportTicket[] = []

mock.module('../../components/ui/toast', () => ({
  toast: {
    error: () => {},
    apiError: (...args: unknown[]) => calls.push({ name: 'apiError', args }),
    success: () => {},
  },
}))

const at = '2026-12-24T12:00:00.000Z'
const answered = (): SupportTicket => ({
  id: ID,
  title: 'The chat froze',
  status: 'in_review',
  updatedAt: at,
  unread: true,
  truncated: false,
  messages: [
    { id: ID, from: 'person', text: 'The chat froze', at },
    { id: '6b140ad20bb2753991bd2a6f', from: 'team', text: 'Please update the app', at },
  ],
})
const drafts = (name: string) =>
  calls.filter((call) => call.name === name).map((call) => call.args.at(-1) as SupportDraft)

const windowApi = {
  mexericaSupportChatReady: async () => ready,
  mexericaSupportTickets: async (): Promise<SupportTicketRow[]> => {
    calls.push({ name: 'list', args: [] })

    return tickets
  },
  mexericaSupportTicket: async (id: string) => tickets.find((ticket) => ticket.id === id),
  mexericaSupportTicketOpen: async (draft: SupportDraft) => {
    calls.push({ name: 'open', args: [draft] })
    if (release)
      await new Promise<void>((resolve) => {
        release = resolve
      })
    if (failing) throw new Error('offline')
    tickets = [
      {
        ...answered(),
        unread: false,
        messages: [{ id: ID, from: 'person', text: draft.text, at }],
      },
    ]

    return tickets[0]
  },
  mexericaSupportTicketWrite: async (...args: unknown[]) => {
    calls.push({ name: 'write', args })

    return tickets[0]
  },
  mexericaSupportTicketSeen: async (...args: unknown[]) => {
    calls.push({ name: 'seen', args })
  },
}

const { SupportRow } = await import('./SupportRow')
const { SupportPage } = await import('./SupportPage')
const { queryClient } = await import('../../lib/query/client')

function setUpDom() {
  const dom = new Window()
  const values = {
    window: Object.assign(dom, { api: windowApi }),
    document: dom.document,
    HTMLElement: dom.HTMLElement,
    Element: dom.Element,
    Node: dom.Node,
    HTMLInputElement: dom.HTMLInputElement,
    HTMLTextAreaElement: dom.HTMLTextAreaElement,
    getComputedStyle: dom.getComputedStyle.bind(dom),
    requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
    cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
    IS_REACT_ACT_ENVIRONMENT: true,
  }

  for (const [key, value] of Object.entries(values))
    Object.defineProperty(globalThis, key, { configurable: true, value })

  return dom
}

const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20))
  })

async function render() {
  const dom = setUpDom()
  const { createRoot } = await import('react-dom/client')
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  const Help = () => {
    const [open, setOpen] = useState(false)

    return open
      ? createElement(SupportPage, { userId: person, onBack: () => setOpen(false) })
      : createElement(SupportRow, {
          userId: person,
          className: 'row',
          focused: false,
          onOpen: () => setOpen(true),
        })
  }

  await act(() => root.render(createElement(Help)))
  // First whether the server has the support chat, then the conversations.
  await settle()
  await settle()
  const text = () => dom.document.body.textContent ?? ''
  const click = async (label: string) => {
    const button = [...dom.document.querySelectorAll('button')].find((entry) =>
      entry.textContent?.includes(label),
    )

    assert.ok(button, `no button ${label} in: ${text()}`)
    await act(async () => button.click())
    await settle()
  }
  const type = async (value: string) => {
    const field = dom.document.querySelector('textarea')!
    const set = Object.getOwnPropertyDescriptor(dom.HTMLTextAreaElement.prototype, 'value')!.set!

    await act(async () => {
      set.call(field, value)
      field.dispatchEvent(new dom.Event('input', { bubbles: true }))
    })
  }

  return { text, click, type, end: () => act(() => root.unmount()) }
}

beforeEach(() => {
  calls.length = 0
  ready = true
  people += 1
  person = `person-${String(people)}`
  release = null
  failing = false
  tickets = []
  queryClient.clear()
})

test('a server without the support chat shows nothing and is asked for no conversation', async () => {
  ready = false
  const view = await render()

  assert.equal(view.text(), '')
  assert.deepEqual(calls, [])
  await view.end()
})

test('the answer is marked in Settings, read in the conversation and then marked seen', async () => {
  tickets = [answered()]
  const view = await render()

  assert.match(view.text(), /New answer/)
  await view.click('Open')
  await view.click('The chat froze')
  assert.match(view.text(), /Mexerica team/)
  assert.match(view.text(), /Please update the app/)
  assert.deepEqual(calls.find((call) => call.name === 'seen')?.args, [ID])
  await view.end()
})

test('a failed send keeps the text, and sending again carries the same id', async () => {
  const view = await render()

  await view.click('Open')
  assert.match(view.text(), /No conversations yet/)
  await view.click('New conversation')
  await view.type('It froze')
  failing = true
  await view.click('Send message')
  assert.equal(calls.filter((call) => call.name === 'apiError').length, 1)
  failing = false
  await view.click('Send message')
  const sent = drafts('open')

  assert.equal(sent.length, 2)
  assert.deepEqual(sent[0], sent[1])
  assert.equal(sent[0]?.text, 'It froze')
  assert.match(view.text(), /It froze/)

  await view.type('More detail')
  await view.click('Send message')
  assert.equal(calls.find((call) => call.name === 'write')?.args[0], ID)
  assert.notEqual(drafts('write')[0]?.clientId, sent[0]?.clientId)
  await view.end()
})

test('a send that fails after the person left says so, and the text is still there', async () => {
  const view = await render()

  await view.click('Open')
  await view.click('New conversation')
  await view.type('It froze again')
  failing = true
  release = () => {}
  await view.click('Send message')
  await view.click('Support')
  assert.match(view.text(), /No conversations yet/)
  await act(async () => release?.())
  await settle()
  assert.equal(calls.filter((call) => call.name === 'apiError').length, 1)
  assert.deepEqual(calls.find((call) => call.name === 'apiError')?.args[2], {
    fallback: 'Check your connection and try again.',
  })
  release = null
  failing = false
  await view.click('New conversation')
  await view.click('Send message')
  assert.deepEqual(drafts('open')[0], drafts('open')[1])
  await view.end()
})
