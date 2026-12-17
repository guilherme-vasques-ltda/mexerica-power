import assert from 'node:assert/strict'

import { beforeEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { SupportReport } from '../../../shared/mexerica/support'

const ID = '6b140ad20bb2753991bd2a6e'
const calls: { name: string; args: unknown[] }[] = []
let capabilities = { supportTickets: 1 }
let report: SupportReport
let failing = false

mock.module('../../components/ui/toast', () => ({
  toast: {
    error: () => {},
    apiError: (...args: unknown[]) => calls.push({ name: 'apiError', args }),
    success: () => {},
  },
}))

const windowApi = {
  mexericaSupportCapabilities: async () => capabilities,
  mexericaSupportFacts: async () => ({ client: 'mexerica-desktop/0.172.0', platform: 'macos' }),
  mexericaSupportReport: async () => report,
  mexericaSupportDecide: async (...args: unknown[]) => {
    calls.push({ name: 'decide', args })
    if (failing) throw new Error('too soon')

    return { ...report, status: args[1] === 'send' ? 'sent' : 'dismissed' }
  },
}

const { SupportReportToolPart } = await import('./SupportReportCard')
const { appName } = await import('../../../shared/mexerica/support')
const { queryClient } = await import('../../lib/query/client')

function setUpDom() {
  const dom = new Window()
  const values = {
    window: Object.assign(dom, { api: windowApi }),
    document: dom.document,
    HTMLElement: dom.HTMLElement,
    Element: dom.Element,
    Node: dom.Node,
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
    await new Promise((resolve) => setTimeout(resolve, 10))
  })

async function render() {
  const dom = setUpDom()
  const { createRoot } = await import('react-dom/client')
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() =>
    root.render(
      createElement(SupportReportToolPart, {
        part: { input: { mexericaSupportReport: { reportId: ID } } },
      }),
    ),
  )
  await settle()
  const click = async (label: string) => {
    const button = [...container.querySelectorAll('button')].find((b) =>
      b.textContent?.includes(label),
    )

    assert.ok(button, label)
    await act(async () => {
      button.click()
      await new Promise((resolve) => setTimeout(resolve, 10))
    })
  }

  return { text: () => container.textContent ?? '', click }
}

beforeEach(() => {
  queryClient.clear()
  calls.length = 0
  capabilities = { supportTickets: 1 }
  failing = false
  report = {
    id: ID,
    sessionId: 'chat-1',
    kind: 'bug',
    title: 'The chat froze',
    description: 'After sending, the chat stopped scrolling. Contact: [e-mail]',
    steps: '1. Open 2. Send',
    runtime: 'claude-code',
    status: 'proposed',
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
  }
})

test('shows exactly what leaves, with the app facts, and only Send sends it', async () => {
  const card = await render()

  assert.match(card.text(), /Send to the Mexerica team/)
  assert.match(card.text(), /The chat froze.*\[e-mail\].*1\. Open 2\. Send/)
  assert.match(card.text(), /Mexerica Desktop 0\.172\.0 · macOS/)
  assert.doesNotMatch(card.text(), /nuphos|composio/i)
  assert.equal(calls.length, 0)
  await card.click('Send')
  assert.deepEqual(calls.find((c) => c.name === 'decide')?.args, [ID, 'send'])
  assert.match(card.text(), /Sent to the Mexerica team\./)
})

test('dismissing sends nothing', async () => {
  const card = await render()

  await card.click('Dismiss')
  assert.deepEqual(calls.find((c) => c.name === 'decide')?.args, [ID, 'dismiss'])
  assert.match(card.text(), /Nothing was sent/)
})

test('a refused send says so and keeps the card', async () => {
  failing = true
  const card = await render()

  await card.click('Send')
  assert.ok(calls.some((c) => c.name === 'apiError'))
})

test('an expired card offers nothing to press', async () => {
  report = { ...report, expiresAt: new Date(Date.now() - 1000).toISOString() }
  const card = await render()

  assert.match(card.text(), /This card expired/)
  assert.equal(card.text().includes('Dismiss'), false)
})

test('a server that does not take reports shows nothing', async () => {
  capabilities = { supportTickets: 0 }
  const card = await render()

  assert.equal(card.text(), '')
})

test('the app name reads as people say it', () => {
  assert.equal(appName('mexerica-desktop/0.172.0'), 'Mexerica Desktop 0.172.0')
  assert.equal(appName(null), null)
})
