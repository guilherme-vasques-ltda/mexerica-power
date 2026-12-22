import assert from 'node:assert/strict'

import { notifyManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, useState } from 'react'

import { resolveSection } from '../settings/catalog'
import { CHAT_SETTINGS_ENTRY } from '../settings/chat-settings-entry'

import { ChatPreviewsCard } from './ChatPreviewsCard'
import { ChatSettingsShortcut } from './ChatSettingsShortcut'

import type { ChatPreviewSettings } from '../../../shared/mexerica/chat-previews'
import type { AtlasTeam } from '../../types'

notifyManager.setScheduler(queueMicrotask)

async function render(
  role: AtlasTeam['role'],
  initial: ChatPreviewSettings | null = { linkPreviews: true, maps: false, visuals: true },
) {
  const dom = new Window()
  const calls: unknown[][] = []
  let settings = initial
  const team = role ? { id: 'example-team', name: 'Example', role } : undefined

  Object.assign(dom, {
    api: {
      mexericaChatPreviewSettings: (teamId: string) => {
        calls.push(['read', teamId])

        return Promise.resolve(settings)
      },
      mexericaChatSavePreviewSettings: (teamId: string, patch: Partial<ChatPreviewSettings>) => {
        calls.push(['save', teamId, patch])
        assert.ok(settings)
        settings = { ...settings, ...patch }

        return Promise.resolve(settings)
      },
      mexericaChatLinkPreview: () => assert.fail('settings must not fetch previews'),
      mexericaChatMap: () => assert.fail('settings must not fetch maps'),
    },
  })
  for (const [key, value] of Object.entries({
    window: dom,
    document: dom.document,
    HTMLElement: dom.HTMLElement,
    Element: dom.Element,
    Node: dom.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
  }))
    Object.defineProperty(globalThis, key, { configurable: true, value })

  const { createRoot } = await import('react-dom/client')
  const container = dom.document.createElement('div')
  const client = new QueryClient()

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  function Screen() {
    const [landing, setLanding] = useState(resolveSection('device.appearance'))

    return landing.section === 'workspace.general' && team ? (
      <ChatPreviewsCard team={team} focusOnOpen={landing.anchor === CHAT_SETTINGS_ENTRY} />
    ) : (
      <ChatSettingsShortcut teamId={team?.id} onSelect={(key) => setLanding(resolveSection(key))} />
    )
  }

  await act(() =>
    root.render(
      <QueryClientProvider client={client}>
        <Screen />
      </QueryClientProvider>,
    ),
  )

  return {
    calls,
    container,
    document: dom.document,
    shortcut: container.querySelector<HTMLButtonElement>('button'),
    switches: () => [...container.querySelectorAll<HTMLButtonElement>('[role="switch"]')],
    unmount: async () => {
      await act(() => root.unmount())
      client.clear()
      await dom.close()
    },
  }
}

test('no active team: no shortcut or settings request', async () => {
  const ui = await render(undefined)

  assert.equal(ui.shortcut, null)
  assert.deepEqual(ui.calls, [])
  await ui.unmount()
})

for (const role of ['VIEWER', 'EDITOR', 'ADMINISTRATOR'] as const) {
  test(`${role}: shortcut navigates without writing, preserving the existing switch access`, async () => {
    const ui = await render(role)

    assert.ok(ui.shortcut)
    assert.deepEqual(ui.calls, [])
    assert.equal(ui.switches().length, 0)
    await act(() => ui.shortcut?.click())
    assert.deepEqual(ui.calls, [['read', 'example-team']])
    assert.equal(ui.document.activeElement, ui.container.querySelector('h2'))
    const switches = ui.switches()

    assert.deepEqual(
      switches.map((node) => node.getAttribute('aria-checked')),
      ['true', 'false', 'true'],
    )
    assert.ok(switches.every((node) => node.disabled === (role !== 'ADMINISTRATOR')))
    for (const node of switches) await act(() => node.click())
    assert.deepEqual(
      ui.calls.slice(1),
      role === 'ADMINISTRATOR'
        ? [
            ['save', 'example-team', { linkPreviews: false }],
            ['save', 'example-team', { maps: true }],
            ['save', 'example-team', { visuals: false }],
          ]
        : [],
    )
    await ui.unmount()
  })
}

test('a server without settings exposes no switches', async () => {
  const ui = await render('ADMINISTRATOR', null)

  await act(() => ui.shortcut?.click())
  assert.match(ui.container.textContent, /Chat settings are unavailable/)
  assert.equal(ui.switches().length, 0)
  assert.deepEqual(ui.calls, [['read', 'example-team']])
  await ui.unmount()
})

test('a server with only link previews exposes just that existing switch', async () => {
  const ui = await render('ADMINISTRATOR', { linkPreviews: true })

  await act(() => ui.shortcut?.click())
  assert.equal(ui.switches().length, 1)
  assert.deepEqual(ui.calls, [['read', 'example-team']])
  await ui.unmount()
})
