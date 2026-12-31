// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { afterEach, expect, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { BridgeLink, BridgeOp } from '../../../shared/mexerica/bot-bridge'
import type { BridgeReceipt } from '../../../shared/mexerica/bot-bridge-receipts'

const dom = new Window({ url: 'https://fixture.invalid' })
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  localStorage: dom.localStorage,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const channel = '22222222-2222-4222-8222-222222222222'
const linkId = '11111111-1111-4111-8111-111111111111'
const requestId = '33333333-3333-4333-8333-333333333333'
const otherId = '44444444-4444-4444-8444-444444444444'
const user = 'b'.repeat(24)
const asked: Extract<BridgeOp, { kind: 'ask' }>[] = []
let offline = false

mock.module('./useExternalBots', () => ({
  bridgeCall: (_team: string, op: BridgeOp) => {
    if (op.kind !== 'ask') return Promise.resolve({ receipts: [] })
    asked.push(op)

    return offline ? Promise.reject(new Error('offline')) : Promise.resolve({ id: requestId })
  },
}))

const { RoundTripTest } = await import('./RoundTripTest')
const { CurrentUserContext } = await import('../../hooks/useCurrentUser')
const { createRoot } = await import('react-dom/client')

const now = new Date().toISOString()
const receipt = (fields: Partial<BridgeReceipt>): BridgeReceipt => ({
  requestId,
  linkId,
  state: 'pending',
  createdAt: now,
  expiresAt: new Date(Date.now() + 1_800_000).toISOString(),
  ...fields,
})
const answered = { state: 'answered', fetchedAt: now, answeredAt: now } as const

function mount() {
  const host = document.createElement('div')

  document.body.append(host)
  const root = createRoot(host)
  const show = async (...receipts: BridgeReceipt[]) => {
    const bot: BridgeLink = {
      id: linkId,
      name: 'Muse',
      account: 'Fictícia',
      provider: 'Muse',
      providerId: 'muse',
      activation: 'manual',
      conversations: [{ channel, kind: 'direct', lastCheckInAt: null, receipts }],
    }

    await act(async () =>
      root.render(
        <CurrentUserContext.Provider value={{ id: user } as never}>
          <RoundTripTest
            teamId={'a'.repeat(24)}
            channel={channel}
            bot={bot}
            refresh={() => Promise.resolve()}
            onOpenConversation={() => undefined}
          />
        </CurrentUserContext.Provider>,
      ),
    )
  }
  const button = (label: string) =>
    [...host.querySelectorAll('button')].find((item) => item.textContent === label)
  const press = (label: string) => act(async () => button(label)?.click())

  return { host, show, button, press, close: () => act(() => root.unmount()) }
}

afterEach(() => {
  asked.length = 0
  offline = false
  localStorage.clear()
})

test('the sample question is on screen before sending, and is exactly what is sent', async () => {
  const view = mount()

  await view.show()
  expect(asked).toEqual([])
  await view.press('Send question')
  expect(asked).toHaveLength(1)
  expect(asked[0]).toMatchObject({ id: linkId, channel })
  expect(asked[0]?.text).toMatch(/^Reply with only: ORCHARD \d\d$/u)
  view.close()
})

test('a failed send keeps the same question and code for the next try', async () => {
  const view = mount()

  offline = true
  await view.show()
  await view.press('Send question')
  offline = false
  await view.press('Send question')
  expect(asked).toHaveLength(2)
  expect(asked[1]).toEqual(asked[0]!)
  view.close()
})

test('only the reply to this question ends the test, and it does not vouch for the schedule', async () => {
  const view = mount()

  await view.show()
  await view.press('Send question')
  await view.show(receipt({ requestId: otherId, ...answered }), receipt({}))
  expect(view.host.textContent).toContain('0 of 3')
  expect(view.host.textContent).not.toContain('The reply to this question arrived')
  expect(view.button('Test again')).toBeUndefined()
  await view.show(receipt(answered))
  expect(view.host.textContent).toContain('3 of 3')
  expect(view.host.textContent).toContain(
    'This does not confirm that Muse will check in again by itself.',
  )
  expect(view.button('Test again')).toBeDefined()
  view.close()
})

test('the test is still there after the page closes, and an expired one can be sent anew', async () => {
  const first = mount()

  await first.show()
  await first.press('Send question')
  first.close()
  const again = mount()

  await again.show(receipt({ state: 'expired' }))
  expect(again.host.textContent).toContain('Request expired before pickup')
  await again.press('Test again')
  expect(again.host.textContent).toContain('Reply with only: ORCHARD')
  expect(asked).toHaveLength(1)
  again.close()
})
