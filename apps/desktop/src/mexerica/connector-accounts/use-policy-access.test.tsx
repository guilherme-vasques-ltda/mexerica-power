import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { ConnectionPolicyEntry } from '../connection-policy-contract'

const writes: unknown[] = []
const entry = (
  connection: string,
  source: ConnectionPolicyEntry['source'],
  applicableEffects: ConnectionPolicyEntry['applicableEffects'],
): ConnectionPolicyEntry => ({
  connection,
  source,
  service: 'demo',
  name: connection,
  account: null,
  reach: applicableEffects.length > 0 ? 'dispatch' : 'handout',
  applicableEffects,
  policy: { mode: 'unset', effects: [], revision: 3 },
})
const listed = [
  entry('composio:c1', 'composio', ['read', 'create', 'edit', 'delete']),
  entry('composio:c2', 'composio', []),
  entry('personal:p1', 'personal', []),
  {
    ...entry('composio:c3', 'composio', ['read', 'create', 'edit', 'delete']),
    policy: { mode: 'selected', effects: ['read', 'create'], revision: 5 },
  },
]

mock.module('../../api', () => ({
  api: {
    atlasConnectionPolicies: () => Promise.resolve({ version: 1, connections: listed }),
    atlasWriteConnectionPolicy: (_team: string, change: unknown) => {
      writes.push(change)

      return Promise.resolve({})
    },
  },
}))

mock.module('../../components/ui/toast', () => ({
  toast: { error: () => undefined, apiError: () => undefined, success: () => undefined },
}))

mock.module('../../components/sidebar/agentSessions', () => ({
  useAgentSessions: () => ({
    data: [{ sessionId: 'bot-ana', title: 'Ana', avatar: 'robot', isOwner: true }],
  }),
}))

mock.module('../../components/ConfirmDialog', () => ({
  ConfirmDialog: (props: { open: boolean; title: string; onConfirm: () => void }) =>
    props.open
      ? createElement(
          'div',
          { 'data-confirm': props.title },
          createElement('button', { type: 'button', onClick: props.onConfirm }, 'Confirm'),
        )
      : null,
}))

mock.module('../../components/channels/channelParts', () => ({
  ChatIcon: (props: { title: string }) => createElement('i', { 'data-face': props.title }),
}))

const { AccountsSection } = await import('./ConnectorAccountsPage')
const { useOwnBots } = await import('./use-own-bots')
const { usePolicyAccess } = await import('./use-policy-access')
const { queryClient } = await import('../../lib/query/client')

function Page() {
  const bots = useOwnBots('team')
  const access = usePolicyAccess('team', bots)

  return createElement(
    'div',
    null,
    createElement(AccountsSection, {
      smallLogo: null,
      bots,
      accounts: listed.map(({ connection }) => ({
        key: connection,
        name: connection,
        status: { text: 'Connected' },
        access: access.accessFor(connection),
      })),
    }),
    access.confirm,
  )
}

const wait = () => new Promise((resolve) => setTimeout(resolve, 20))

async function render() {
  const dom = new Window()
  const values = {
    window: dom,
    document: dom.document,
    HTMLElement: dom.HTMLElement,
    Element: dom.Element,
    Node: dom.Node,
    MutationObserver: dom.MutationObserver,
    getComputedStyle: dom.getComputedStyle.bind(dom),
    requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
    cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
    IS_REACT_ACT_ENVIRONMENT: true,
  }

  for (const [key, value] of Object.entries(values))
    Object.defineProperty(globalThis, key, { configurable: true, value })
  queryClient.clear()
  writes.length = 0
  const { createRoot } = await import('react-dom/client')
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() => root.render(createElement(Page)))
  await act(wait)
  const toggle = (name: string) =>
    dom.document.querySelector(`[role="switch"][aria-label="Allow Ana to use ${name}"]`)
  const click = async (element: unknown) => {
    assert.ok(element)
    await act(async () => {
      ;(element as HTMLElement).click()
      await wait()
    })
  }

  return { dom, toggle, click, unmount: () => act(() => root.unmount()) }
}

test('a Mexerica Plugins account starts closed; turning a Bot on writes read only, for that account', async () => {
  const view = await render()
  const row = view.toggle('composio:c1')

  assert.equal(row?.getAttribute('aria-checked'), 'false')
  assert.ok(row?.parentElement?.textContent?.includes('Cannot use'))
  await view.click(row)
  assert.deepEqual(writes, [
    {
      botId: 'bot-ana',
      connection: 'composio:c1',
      write: { mode: 'selected', effects: ['read'], revision: 3 },
    },
  ])
  await view.unmount()
})

test('an account without separate actions asks before allowing every action', async () => {
  const view = await render()

  await view.click(view.toggle('composio:c2'))
  assert.deepEqual(writes, [])
  const confirm = view.dom.document.querySelector('[data-confirm] button')

  assert.ok(
    confirm?.parentElement
      ?.getAttribute('data-confirm')
      ?.startsWith('Allow Ana to do everything on'),
  )
  await view.click(confirm)
  assert.deepEqual(writes, [
    {
      botId: 'bot-ana',
      connection: 'composio:c2',
      write: { mode: 'all', confirmAllActions: true, revision: 3 },
    },
  ])
  await view.unmount()
})

test('an own account stays open until chosen, and turning a Bot off closes only that account', async () => {
  const view = await render()
  const row = view.toggle('personal:p1')

  assert.equal(row?.getAttribute('aria-checked'), 'true')
  await view.click(row)
  assert.deepEqual(writes, [
    { botId: 'bot-ana', connection: 'personal:p1', write: { mode: 'none', revision: 3 } },
  ])
  await view.unmount()
})

test('chosen actions show in words, and changing them asks again with the revision shown', async () => {
  const view = await render()
  const row = view.toggle('composio:c3')?.parentElement

  assert.ok(row?.textContent?.includes('Read, Create'))
  const change = [...(row?.querySelectorAll('button') ?? [])].find(
    (button) => button.textContent === 'Change actions',
  )

  await view.click(change)
  assert.deepEqual(writes, [])
  assert.ok(
    view.dom.document
      .querySelector('[data-confirm]')
      ?.getAttribute('data-confirm')
      ?.startsWith('What Ana may do on'),
  )
  await view.click(view.dom.document.querySelector('[data-confirm] button'))
  assert.deepEqual(writes, [
    {
      botId: 'bot-ana',
      connection: 'composio:c3',
      write: { mode: 'selected', effects: ['read', 'create'], revision: 5 },
    },
  ])
  await view.unmount()
})
