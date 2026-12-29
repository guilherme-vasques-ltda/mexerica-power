import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import { AuthorizationActionContext } from '../../components/agent/panel/parts'
import { ToolPartView } from '../../components/agent/panel/ToolPartView'
import { ToolRunView } from '../../components/agent/panel/ToolRunView'

import type { ToolPart } from '../../components/agent/panel/parts'
import type { ReactNode } from 'react'

async function render(node: (decisions: string[]) => ReactNode) {
  const dom = new Window()
  const globals = {
    window: dom,
    document: dom.document,
    HTMLElement: dom.HTMLElement,
    Element: dom.Element,
    Node: dom.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
  }
  const descriptors = Object.keys(globals).map(
    (key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const,
  )

  for (const [key, value] of Object.entries(globals))
    Object.defineProperty(globalThis, key, { configurable: true, value })
  const { createRoot } = await import('react-dom/client')
  const container = dom.document.createElement('div')
  const decisions: string[] = []

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() => root.render(node(decisions)))

  return {
    container,
    decisions,
    async close() {
      await act(() => root.unmount())
      for (const [key, descriptor] of descriptors)
        if (descriptor) Object.defineProperty(globalThis, key, descriptor)
        else Reflect.deleteProperty(globalThis, key)
      await dom.close()
    },
  }
}

const label = 'Conferir Bots para criar lembrete pessoal'
const waiting = {
  type: 'tool',
  toolCallId: 'call',
  toolName: 'mcp__nuphos-tools__berga_overview',
  state: 'approval-requested',
  input: { label },
} as unknown as ToolPart

test('a single call is one line, its approval says what it does, and no raw input shows', async () => {
  const view = await render((decisions) => (
    <AuthorizationActionContext.Provider
      value={{
        activeToolCallId: 'call',
        readOnly: false,
        decide: (_, answer) => decisions.push(answer),
      }}
    >
      <ToolRunView
        parts={[waiting]}
        now={0}
        items={[{ index: 0, node: <ToolPartView part={waiting} now={0} initiallyOpen /> }]}
      />
    </AuthorizationActionContext.Provider>
  ))

  try {
    const text = view.container.textContent ?? ''

    const [line = '', card = ''] = text.split('Needs your OK')

    assert.equal(line.split(label).length - 1, 1, 'the title shows once')
    assert.equal(card.split(label).length - 1, 1, 'then only in what the card quotes')
    assert.doesNotMatch(text, /Input|"label"/u)
    assert.doesNotMatch(text, /Authorization required/u)
    assert.match(text, /Needs your OK“Conferir Bots para criar lembrete pessoal”/u)
    const buttons = [...view.container.querySelectorAll('button')].map((b) => b.textContent)

    assert.ok(buttons.includes('Approve once'))
    assert.ok(buttons.includes('Deny'))
    const approve = [...view.container.querySelectorAll('button')].find((b) =>
      b.textContent?.startsWith('Approve'),
    )

    await act(async () => approve?.click())
    assert.deepEqual(view.decisions, ['once'])
  } finally {
    await view.close()
  }
})

test('the card to delete a Todoist task shows its whole name and a short button', async () => {
  const title = `Delete the task “${'Comprar café e pão '.repeat(12)}” for good, with its subtasks`
  const part = {
    ...waiting,
    toolName: 'todoist_delete_task',
    input: { title },
  } as unknown as ToolPart
  const view = await render(() => (
    <AuthorizationActionContext.Provider
      value={{ activeToolCallId: 'call', readOnly: false, decide: () => {} }}
    >
      <ToolPartView part={part} now={0} initiallyOpen />
    </AuthorizationActionContext.Provider>
  ))

  try {
    assert.ok([...view.container.querySelectorAll('p')].some((p) => p.textContent === title))
    const buttons = [...view.container.querySelectorAll('button')].map((b) => b.textContent ?? '')

    assert.ok(buttons.includes('Approve once'), buttons.join(' | '))
    assert.match(view.container.textContent ?? '', /“Delete a Todoist task”/u)
  } finally {
    await view.close()
  }
})

test('the card of a Confluence confirmation shows the whole question and a short button', async () => {
  const title = `Turn off the public link of this Confluence content · {"contentId":"123"}`
  const part = {
    ...waiting,
    toolName: 'mcp__nuphos-tools__confluence_confirm',
    input: { title },
  } as unknown as ToolPart
  const view = await render(() => (
    <AuthorizationActionContext.Provider
      value={{ activeToolCallId: 'call', readOnly: false, decide: () => {} }}
    >
      <ToolPartView part={part} now={0} initiallyOpen />
    </AuthorizationActionContext.Provider>
  ))

  try {
    assert.ok([...view.container.querySelectorAll('p')].some((p) => p.textContent === title))
    const buttons = [...view.container.querySelectorAll('button')].map((b) => b.textContent ?? '')

    assert.ok(buttons.includes('Approve once'), buttons.join(' | '))
    assert.match(view.container.textContent ?? '', /“Confirm an action in Confluence”/u)
  } finally {
    await view.close()
  }
})

test('the card of a Google Sheets confirmation shows the whole question and a short button', async () => {
  const title = `Add these rows to Google Sheets? · {"spreadsheetId":"example","range":"Sales!A1:B5","values":[["Example",2]]}`
  const part = {
    ...waiting,
    toolName: 'mcp__nuphos-tools__googlesheets_confirm',
    input: { title },
  } as unknown as ToolPart
  const view = await render(() => (
    <AuthorizationActionContext.Provider
      value={{ activeToolCallId: 'call', readOnly: false, decide: () => {} }}
    >
      <ToolPartView part={part} now={0} initiallyOpen />
    </AuthorizationActionContext.Provider>
  ))

  try {
    assert.ok([...view.container.querySelectorAll('p')].some((p) => p.textContent === title))
    const buttons = [...view.container.querySelectorAll('button')].map((b) => b.textContent ?? '')

    assert.ok(buttons.includes('Approve once'), buttons.join(' | '))
    assert.match(view.container.textContent ?? '', /“Confirm an action in Google Sheets”/u)
  } finally {
    await view.close()
  }
})

test('the card of a paid Treg use shows the price, the limit and the data whole', async () => {
  const title = `Estimated price: USD 0.00245 · Spending limit: USD 0.05 · Use the paid tool “Search (acme.search)” with your Treg balance · Data sent: {"params":{"q":"${'coffee '.repeat(40)}"}}`
  const part = {
    ...waiting,
    toolName: 'treg_call',
    input: { title },
  } as unknown as ToolPart
  const view = await render(() => (
    <AuthorizationActionContext.Provider
      value={{ activeToolCallId: 'call', readOnly: false, decide: () => {} }}
    >
      <ToolPartView part={part} now={0} initiallyOpen />
    </AuthorizationActionContext.Provider>
  ))

  try {
    assert.ok([...view.container.querySelectorAll('p')].some((p) => p.textContent === title))
    const buttons = [...view.container.querySelectorAll('button')].map((b) => b.textContent ?? '')

    assert.ok(buttons.includes('Approve once'), buttons.join(' | '))
    assert.match(view.container.textContent ?? '', /“Use a paid Treg tool”/u)
  } finally {
    await view.close()
  }
})

test('only a computer action with its summary hides the input the server withheld', async () => {
  const input = { tool: 'mac_press_key', arguments: '[REDACTED]' }
  const textOf = async (toolName: string, hasNativeCuaSummary: boolean) => {
    const part = {
      ...waiting,
      toolName,
      input,
      approval: { id: 'w', hasNativeCuaSummary },
    } as unknown as ToolPart
    const view = await render(() => (
      <AuthorizationActionContext.Provider
        value={{ activeToolCallId: 'other', readOnly: false, decide: () => {} }}
      >
        <ToolPartView part={part} now={0} initiallyOpen />
      </AuthorizationActionContext.Provider>
    ))

    try {
      const line = view.container.querySelector('button')

      if (!view.container.textContent?.includes('REDACTED')) await act(async () => line?.click())

      return view.container.textContent ?? ''
    } finally {
      await view.close()
    }
  }

  assert.doesNotMatch(await textOf('local_cua', true), /mac_press_key|REDACTED/u)
  assert.match(await textOf('local_cua', false), /REDACTED/u)
  assert.match(await textOf('mcp__github__call', true), /REDACTED/u)
})

test('a created task reads as one line with a way to open it, never as JSON', async () => {
  const part = {
    type: 'tool',
    toolCallId: 'made',
    toolName: 'mcp__nuphos-tools__personal_task_create',
    state: 'output-available',
    input: { label: 'Criar lembrete', title: 'Comprar pão', date: '2026-12-18' },
    output: {
      structuredContent: {
        created: {
          area: 'tasks',
          title: 'Comprar pão',
          due: { date: '2026-12-18' },
          open: '/teams/t1/personal-tasks',
        },
      },
    },
  } as unknown as ToolPart
  const view = await render(() => <ToolPartView part={part} now={0} />)

  try {
    const text = view.container.textContent ?? ''

    assert.match(text, /Job created: Comprar pão/u)
    assert.doesNotMatch(text, /structuredContent|"area"|Output/u)
  } finally {
    await view.close()
  }
})
