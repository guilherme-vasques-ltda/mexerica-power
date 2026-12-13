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
  Modal: ({ open, children }: { open: boolean; children: ReactNode }) =>
    open ? <div>{children}</div> : null,
}))

const { createRoot } = await import('react-dom/client')
const { McpServerEditorDialog } = await import('../views/connector-info/McpServerEditorDialog')

function Editor({ teamId }: { teamId: string }) {
  const [open, setOpen] = useState(false)

  return (
    <>
      <button onClick={() => setOpen(true)}>Open editor</button>
      <McpServerEditorDialog
        teamId={teamId}
        target={open ? 'new' : null}
        onClose={() => setOpen(false)}
      />
    </>
  )
}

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
