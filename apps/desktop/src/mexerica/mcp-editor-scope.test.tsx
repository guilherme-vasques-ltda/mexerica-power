import { expect, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, useState } from 'react'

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

void mock.module('../views/settings/McpServersSection', () => ({
  McpServersSection: () => {
    const [open, setOpen] = useState(false)

    return open ? (
      <input defaultValue="Local editor fixture" />
    ) : (
      <button onClick={() => setOpen(true)}>Open editor</button>
    )
  },
}))

const { createRoot } = await import('react-dom/client')
const { SettingsSectionBody } = await import('../views/settings/SettingsSectionBody')

test('changing teams closes the scoped MCP editor without transferring its draft', async () => {
  const container = dom.document.createElement('div')
  const root = createRoot(container as unknown as HTMLElement)
  const section = (id: string) => (
    <SettingsSectionBody
      section="workspace.mcpServers"
      team={{ id, role: 'ADMINISTRATOR' } as never}
      user={{ id: 'fixture-user' } as never}
      onUserUpdated={() => {}}
      onTeamUpdated={() => {}}
      onTeamRemoved={() => {}}
      onSignOut={() => {}}
    />
  )

  try {
    await act(() => root.render(section('first')))
    await act(() => container.querySelector('button')?.click())
    expect(container.querySelector('input')?.value).toBe('Local editor fixture')
    await act(() => root.render(section('first')))
    expect(container.querySelector('input')?.value).toBe('Local editor fixture')
    await act(() => root.render(section('second')))
    expect(container.querySelector('input')).toBeNull()
  } finally {
    await act(() => root.unmount())
  }
})
