import { expect, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { BridgeLink } from '../../../shared/mexerica/bot-bridge'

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

const id = '11111111-1111-4111-8111-111111111111'
const channel = '22222222-2222-4222-8222-222222222222'
const credential = 'y'.repeat(43)
const copied: string[] = []

Object.assign(window, { api: { apiUrlSync: () => 'https://fixture.invalid' } })
Object.defineProperty(navigator, 'clipboard', {
  configurable: true,
  value: { writeText: (text: string) => Promise.resolve(void copied.push(text)) },
})

mock.module('../../components/ConfirmDialog', () => ({
  ConfirmDialog: ({ open, onConfirm }: { open: boolean; onConfirm: () => Promise<void> }) =>
    open ? <button onClick={() => void onConfirm()}>Confirm rotation</button> : null,
}))
mock.module('./useExternalBots', () => ({ bridgeCall: async () => ({ credential }) }))

const { DotsSection } = await import('./DotsSection')
const { freshCredential, forgetFreshCredential } = await import('./freshCredential')
const { createRoot } = await import('react-dom/client')

test('a rotated Dots address stays copyable across the next check-in refresh', async () => {
  const host = document.createElement('div')

  document.body.append(host)
  const root = createRoot(host)
  const render = (checkedAt: string | null) => {
    const bot: BridgeLink = {
      id,
      name: 'Dots',
      account: 'Fictícia',
      provider: 'Dots',
      providerId: 'dots',
      activation: 'manual',
      conversations: [{ channel, kind: 'direct', lastCheckInAt: checkedAt }],
    }

    act(() =>
      root.render(
        <DotsSection
          teamId={'a'.repeat(24)}
          channel={channel}
          bot={bot}
          editHours={false}
          refresh={() => Promise.resolve()}
        />,
      ),
    )
  }
  const button = (label: string) =>
    [...host.querySelectorAll('button')].find((item) => item.textContent === label)

  try {
    render(new Date().toISOString())
    const steps = host.querySelector('details')

    await act(async () => button('Make a new address')?.click())
    await act(async () => button('Confirm rotation')?.click())
    expect(freshCredential(channel, id)).toBe(credential)
    expect(freshCredential(channel, 'another-link')).toBeUndefined()
    render(null)
    expect(host.querySelector('details')).toBe(steps)
    await act(async () => button('Copy address')?.click())
    expect(copied).toEqual([`https://fixture.invalid/mexerica-bot-bridge/k/${credential}/mcp`])
    expect(host.textContent).not.toContain(credential)
    forgetFreshCredential(channel)
    Object.assign(globalThis, { mexericaNoComputer: true })
    act(() => root.render(null))
    render(null)
    expect(button('Make a new address')).toBeUndefined()
    expect(host.textContent).toContain(
      'To make a new address, use the Mexerica app on your computer.',
    )
  } finally {
    Reflect.deleteProperty(globalThis, 'mexericaNoComputer')
    forgetFreshCredential(channel)
    act(() => root.unmount())
    host.remove()
  }
})
