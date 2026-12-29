import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { ConnectionPolicyEntry } from './connection-policy-contract'
import type { ReactNode } from 'react'

const writes: unknown[] = []
let connections: ConnectionPolicyEntry[] = []

function entry(
  connection: string,
  over: Partial<ConnectionPolicyEntry> = {},
): ConnectionPolicyEntry {
  return {
    connection,
    source: 'composio',
    service: 'notion',
    name: `Notion ${connection}`,
    account: null,
    reach: 'dispatch',
    applicableEffects: ['read', 'create', 'edit', 'delete'],
    policy: { mode: 'unset', effects: [], revision: 3 },
    ...over,
  }
}

const gmail = entry('personal:1', {
  source: 'personal',
  service: 'gmail',
  name: 'ana@example.test',
  account: 'ana@example.test',
  reach: 'handout',
})
const plain = entry('mcp:1', {
  source: 'mcp',
  service: 'mcp',
  name: 'Docs server',
  applicableEffects: [],
  policy: { mode: 'none', effects: [], revision: 1 },
})

// The menu and the dialog as plain elements: their portals need a real browser.
mock.module('../components/ui/menu', () => ({
  Menu: ({ children }: { children: ReactNode }) => createElement('div', null, children),
  MenuTrigger: ({ children }: { children: ReactNode }) =>
    createElement('button', { type: 'button' }, children),
  MenuContent: ({ children }: { children: ReactNode }) => createElement('div', null, children),
  MenuItem: ({ children, onClick }: { children: ReactNode; onClick: () => void }) =>
    createElement('div', { role: 'menuitem', onClick }, children),
}))
mock.module('../components/ConfirmDialog', () => ({
  ConfirmDialog: (props: {
    open: boolean
    title: string
    description: ReactNode
    confirmLabel: string
    onConfirm: () => void
  }) =>
    props.open &&
    createElement(
      'div',
      { role: 'alertdialog', title: props.title },
      props.description,
      createElement('button', { type: 'button', onClick: props.onConfirm }, props.confirmLabel),
    ),
}))
mock.module('../components/ui/toast', () => ({
  toast: { error: () => {}, apiError: () => {}, success: () => {} },
}))

const windowApi = {
  atlasConnectionPolicies: async () => ({ version: 1, connections }),
  atlasWriteConnectionPolicy: async (_team: string, change: unknown) => {
    writes.push(change)
  },
  atlasCatalogServices: async () => ({
    items: [{ slug: 'notion', name: 'Notion', logoUrl: null }],
    nextCursor: null,
  }),
}

const { BotConnectionPolicies } = await import('./BotConnectionPolicies')
const { queryClient } = await import('../lib/query/client')

function setUpDom() {
  const dom = new Window()
  const values = {
    window: Object.assign(dom, { api: windowApi }),
    document: dom.document,
    HTMLElement: dom.HTMLElement,
    HTMLInputElement: dom.HTMLInputElement,
    Element: dom.Element,
    Node: dom.Node,
    ResizeObserver: dom.ResizeObserver,
    MutationObserver: dom.MutationObserver,
    getComputedStyle: dom.getComputedStyle.bind(dom),
    requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
    cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
    IS_REACT_ACT_ENVIRONMENT: true,
  }

  for (const [key, value] of Object.entries(values))
    Object.defineProperty(globalThis, key, { configurable: true, value })

  return dom
}

/** The words shown; a test without a locale keeps the \`|context\` that tells same words apart. */
const shown = (element: { textContent: string | null }) => element.textContent?.split('|')[0]

const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 30))
  })

async function render(list: ConnectionPolicyEntry[]) {
  connections = list
  writes.length = 0
  queryClient.clear()
  const dom = setUpDom()
  const { createRoot } = await import('react-dom/client')
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() => root.render(createElement(BotConnectionPolicies, { teamId: 't', botId: 'b' })))
  // The policies load first, then each service's catalog name.
  await settle()
  await settle()
  const buttons = (scope: { querySelectorAll: typeof dom.document.querySelectorAll }) =>
    [...scope.querySelectorAll('button')] as unknown as HTMLElement[]
  const click = async (element: HTMLElement | undefined) => {
    assert.ok(element)
    await act(async () => {
      element.click()
      await new Promise((resolve) => setTimeout(resolve, 30))
    })
  }
  const group = (label: string) =>
    [...dom.document.querySelectorAll('[role="group"]')].find(
      (each) => each.getAttribute('aria-label') === label,
    ) as unknown as HTMLElement | undefined
  const press = (label: string, level: string) =>
    click(buttons(group(label) as never).find((b) => shown(b) === level))
  const search = async (text: string) => {
    const input = dom.document.querySelector('input') as unknown as HTMLInputElement

    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(
        Object.getPrototypeOf(input) as object,
        'value',
      )?.set

      setter?.call(input, text)
      input.dispatchEvent(new dom.Event('input', { bubbles: true }) as unknown as Event)
      await new Promise((resolve) => setTimeout(resolve, 30))
    })
  }

  return {
    dom,
    text: () => container.textContent ?? '',
    group,
    press,
    search,
    click,
    buttons: () => buttons(dom.document),
    unmount: () => act(() => root.unmount()),
  }
}

test('one row per connection: the service named once with its origin, the e-mail never twice', async () => {
  const view = await render([gmail, entry('catalog:1', { account: 'b@example.test' }), plain])
  const text = view.text()

  assert.ok(text.includes('Gmail'))
  assert.equal(text.split('ana@example.test').length - 1, 1)
  assert.ok(text.includes('Notion catalog:1 · b@example.test'))
  assert.ok(text.includes('Mexerica Native'))
  assert.ok(text.includes('Mexerica Plugins'))
  assert.ok(text.includes('Own connectors (MCP)'))
  assert.equal(text.includes('Composio'), false)
  assert.equal(text.split('does not tell its actions apart').length - 1, 1)
  await view.unmount()
})

test('all-or-nothing connections offer only Nothing and Everything; unset presses nothing', async () => {
  const view = await render([gmail, plain])
  const levels = (label: string) =>
    [...(view.group(label)?.querySelectorAll('button') ?? [])].map((b) => [
      shown(b),
      b.getAttribute('aria-pressed'),
    ])

  assert.deepEqual(levels('What this Agent may do with Own connectors (MCP) · Docs server'), [
    ['Nothing', 'true'],
    ['Everything', 'false'],
  ])
  assert.deepEqual(levels('What this Agent may do with Gmail · ana@example.test'), [
    ['Nothing', 'false'],
    ['Read', 'false'],
    ['Custom', 'false'],
    ['Everything', 'false'],
  ])
  await view.unmount()
})

test('Read is one click and saves only reading, with the revision it read', async () => {
  const view = await render([gmail])

  await view.press('What this Agent may do with Gmail · ana@example.test', 'Read')
  assert.deepEqual(writes, [
    {
      botId: 'b',
      connection: 'personal:1',
      write: { mode: 'selected', effects: ['read'], revision: 3 },
    },
  ])
  await view.unmount()
})

test('Everything on a service waits for the confirmation, then saves every connection', async () => {
  const view = await render([entry('catalog:1'), entry('catalog:2')])

  await view.press('What this Agent may do with every Notion connection', 'Everything')
  assert.deepEqual(writes, [])
  await view.click(view.buttons().find((b) => shown(b) === 'Allow all actions'))
  assert.deepEqual(
    writes.map((change) => (change as { connection: string; write: unknown }).connection),
    ['catalog:1', 'catalog:2'],
  )
  assert.deepEqual((writes[0] as { write: unknown }).write, {
    mode: 'all',
    confirmAllActions: true,
    revision: 3,
  })
  await view.unmount()
})

test('Read on a mixed service skips the all-or-nothing connections', async () => {
  const view = await render([gmail, plain])

  await view.click(view.buttons().find((b) => shown(b) === 'Set all…'))
  await view.click(
    [...view.dom.document.querySelectorAll('[role="menuitem"]')].find(
      (item) => shown(item) === 'Read',
    ) as unknown as HTMLElement,
  )
  assert.deepEqual(
    writes.map((change) => (change as { connection: string }).connection),
    ['personal:1'],
  )
  await view.unmount()
})

test('search and the not-chosen filter narrow the list; many connections start closed', async () => {
  const many = Array.from({ length: 30 }, (_, i) => entry(`catalog:${String(i)}`))
  const view = await render([...many, gmail, plain])

  assert.ok(view.text().includes('Connections: 32 · services: 3'))
  assert.equal(view.text().includes('Notion catalog:7'), false)
  await view.search('catalog:7')
  assert.ok(view.text().includes('Notion catalog:7'))
  assert.ok(view.text().includes('Connections: 1 · services: 1'))
  await view.search('')
  await view.click(view.buttons().find((b) => shown(b) === 'Not chosen (31)'))
  assert.ok(view.text().includes('Connections: 31 · services: 2'))
  await view.search('nothing like this')
  assert.ok(view.text().includes('No connection matches this search.'))
  await view.unmount()
})

test('Custom on many asks which actions, and leaves the all-or-nothing ones as they are', async () => {
  const view = await render([gmail, plain])

  await view.click(view.buttons().find((b) => shown(b) === 'Set all…'))
  await view.click(
    [...view.dom.document.querySelectorAll('[role="menuitem"]')].find(
      (item) => shown(item) === 'Custom',
    ) as unknown as HTMLElement,
  )
  assert.deepEqual(writes, [])
  const dialog = view.dom.document.querySelector('[role="alertdialog"]')

  assert.equal(dialog?.getAttribute('title'), 'What this Agent may do on ana@example.test')
  assert.ok(dialog?.textContent?.includes('All-or-nothing connections left as they are: 1'))
  await view.click(view.buttons().find((b) => shown(b) === 'Save'))
  assert.deepEqual(writes, [
    {
      botId: 'b',
      connection: 'personal:1',
      write: { mode: 'selected', effects: ['read'], revision: 3 },
    },
  ])
  await view.unmount()
})
