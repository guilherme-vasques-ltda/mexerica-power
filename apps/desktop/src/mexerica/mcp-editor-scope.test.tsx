import { expect, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, useState } from 'react'

import type { ReactNode } from 'react'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

void mock.module('../components/Modal', () => ({
  Modal: ({ open, children, footer }: { open: boolean; children: ReactNode; footer: ReactNode }) =>
    open ? (
      <div>
        {children}
        {footer}
      </div>
    ) : null,
}))

const create = mock(async () => ({
  id: 'created',
  name: 'tools',
  url: 'https://example.com/mcp',
  headers: [],
}))
const error = mock()

void mock.module('../api', () => ({
  api: {
    atlasCreateMcpServer: create,
    atlasProbeMcpServer: async () => ({ ok: true, tools: [], latencyMs: 2 }),
  },
}))
void mock.module('../components/ui/toast', () => ({ toast: { error, success: mock() } }))

const { createRoot } = await import('react-dom/client')
const { McpServerEditorDialog } = await import('../views/connector-info/McpServerEditorDialog')

function Editor({ teamId, onCreated }: { teamId: string; onCreated?: () => void }) {
  const [open, setOpen] = useState(false)

  return (
    <>
      <button onClick={() => setOpen(true)}>Open editor</button>
      <McpServerEditorDialog
        teamId={teamId}
        target={open ? 'new' : null}
        onClose={() => setOpen(false)}
        onCreated={onCreated}
      />
    </>
  )
}

test('validates the name before saving and creates even without a creation callback', async () => {
  const container = dom.document.createElement('div')
  const root = createRoot(container as unknown as HTMLElement)
  const type = (index: number, value: string) => {
    const input = container.querySelectorAll('input')[index]

    if (!input) throw new Error('Missing input')
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input) as object, 'value')?.set?.call(
      input,
      value,
    )
    input.dispatchEvent(new dom.Event('input', { bubbles: true }) as unknown as Event)
  }
  const save = async () => {
    Array.from(container.querySelectorAll('button')).at(-1)?.click()
    await Promise.resolve()
  }

  try {
    await act(() => root.render(<Editor teamId="first" />))
    await act(() => container.querySelector('button')?.click())
    await act(() => type(0, 'Example Tools'))
    await act(() => type(1, 'https://example.com/mcp'))
    await act(save)
    expect(JSON.stringify(error.mock.calls)).toContain('my-mcp')
    expect(create).not.toHaveBeenCalled()
    await act(() => type(0, 'example-tools'))
    await act(save)
    expect(create).toHaveBeenCalledWith('first', {
      name: 'example-tools',
      url: 'https://example.com/mcp',
      headers: [],
    })
    await act(save) // Done
    const onCreated = mock()

    await act(() => root.render(<Editor teamId="first" onCreated={onCreated} />))
    await act(() => container.querySelector('button')?.click())
    await act(() => type(0, 'chat-tools'))
    await act(() => type(1, 'https://example.com/mcp'))
    await act(save)
    expect(create).toHaveBeenCalledTimes(2)
    await act(save) // Done
    expect(onCreated).toHaveBeenCalledWith({
      id: 'created',
      name: 'tools',
      url: 'https://example.com/mcp',
      headers: [],
    })
  } finally {
    await act(() => root.unmount())
  }
})

test('changing teams closes the scoped MCP editor without transferring its draft', async () => {
  const container = dom.document.createElement('div')
  const root = createRoot(container as unknown as HTMLElement)
  const nameInput = () => container.querySelector('input')
  const type = (value: string) => {
    const input = nameInput()!
    const setter = Object.getOwnPropertyDescriptor(
      Object.getPrototypeOf(input) as object,
      'value',
    )?.set

    setter?.call(input, value)
    input.dispatchEvent(new dom.Event('input', { bubbles: true }) as unknown as Event)
  }

  try {
    await act(() => root.render(<Editor teamId="first" />))
    await act(() => container.querySelector('button')?.click())
    await act(() => type('Local editor fixture'))
    expect(nameInput()?.value).toBe('Local editor fixture')
    await act(() => root.render(<Editor teamId="first" />))
    expect(nameInput()?.value).toBe('Local editor fixture')
    await act(() => root.render(<Editor teamId="second" />))
    expect(nameInput()).toBeNull()
    await act(() => container.querySelector('button')?.click())
    expect(nameInput()?.value).toBe('')
  } finally {
    await act(() => root.unmount())
  }
})
