import assert from 'node:assert/strict'

import { beforeEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { SettingProposal } from './contract'

const ID = '6b140ad20bb2753991bd2a6e'
const calls: { name: string; args: unknown[] }[] = []
let capabilities = { chatSettings: 1 }
let proposal: SettingProposal
let failing = false

mock.module('../../components/ui/toast', () => ({
  toast: {
    error: () => {},
    apiError: (...args: unknown[]) => calls.push({ name: 'apiError', args }),
    success: () => {},
  },
}))

const windowApi = {
  mexericaChatSettingsCapabilities: async () => capabilities,
  mexericaSettingProposal: async (...args: unknown[]) => {
    calls.push({ name: 'proposal', args })

    return proposal
  },
  mexericaDecideSettingProposal: async (...args: unknown[]) => {
    calls.push({ name: 'decide', args })
    if (failing) throw new Error('offline')

    return { ...proposal, status: args[1] === 'approve' ? 'done' : 'refused' }
  },
}

const { ChatSettingsOr } = await import('./ChatSettingsCard')
const { CardConversationContext } = await import('../../components/agent/panel/connectCardContext')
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

async function render(sessionId = 'chat') {
  const dom = setUpDom()
  const { createRoot } = await import('react-dom/client')
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() =>
    root.render(
      createElement(
        CardConversationContext.Provider,
        { value: { teamId: 'team', sessionId } },
        createElement(ChatSettingsOr, {
          proposalId: ID,
          requestId: 'req-1',
          question: 'Rename this Bot?',
          fallback: createElement('p', null, 'plain question'),
        }),
      ),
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
  capabilities = { chatSettings: 1 }
  failing = false
  proposal = {
    id: ID,
    sessionId: 'chat',
    setting: 'bot.name',
    label: 'Bot name',
    target: 'Writer',
    before: 'Writer',
    after: 'Editor',
    status: 'open',
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
  }
})

test('shows exactly what changes, and only Authorize runs it, for this card', async () => {
  const card = await render()

  assert.match(card.text(), /Before.*Writer.*After.*Editor/)
  await card.click('Authorize')
  assert.deepEqual(calls.find((c) => c.name === 'decide')?.args, [
    ID,
    'approve',
    { sessionId: 'chat', requestId: 'req-1' },
    'en',
  ])
  assert.match(card.text(), /Done\. The setting was changed\./)
  assert.doesNotMatch(card.text(), /Authorize/)
})

test('keeping it as is refuses the proposal and changes nothing', async () => {
  const card = await render()

  await card.click('Keep as it is')
  assert.equal(calls.find((c) => c.name === 'decide')?.args[1], 'refuse')
  assert.match(card.text(), /Nothing changed/)
})

test('a server that does not announce the card keeps the plain question', async () => {
  capabilities = { chatSettings: 0 }
  const card = await render()

  assert.equal(card.text(), 'plain question')
  assert.equal(calls.filter((c) => c.name === 'proposal').length, 0)
})

test('a proposal from another conversation is never drawn here', async () => {
  const card = await render('other')

  assert.equal(card.text(), 'plain question')
})

test('an expired proposal cannot be authorized', async () => {
  proposal = { ...proposal, expiresAt: new Date(Date.now() - 1000).toISOString() }
  const card = await render()

  assert.match(card.text(), /expired/)
  assert.doesNotMatch(card.text(), /Authorize/)
})

test('a decision that fails to save says so and leaves the card open', async () => {
  failing = true
  const card = await render()

  await card.click('Authorize')
  assert.ok(calls.some((c) => c.name === 'apiError'))
  assert.match(card.text(), /Authorize/)
})

test('a change already running elsewhere shows no buttons', async () => {
  proposal = { ...proposal, status: 'executing' }
  const card = await render()

  assert.match(card.text(), /Making the change/)
  assert.doesNotMatch(card.text(), /Authorize|Keep as it is/)
})

test('the card follows what the server says, not what it first drew', async () => {
  const card = await render()

  await act(async () => {
    queryClient.setQueryData(['mexerica', 'chat-settings', 'proposal', ID], {
      ...proposal,
      status: 'done',
    })
    await new Promise((resolve) => setTimeout(resolve, 10))
  })
  assert.match(card.text(), /Done\. The setting was changed\./)
  assert.doesNotMatch(card.text(), /Authorize/)
})
