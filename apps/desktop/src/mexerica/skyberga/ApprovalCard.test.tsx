import assert from 'node:assert/strict'

import { afterEach, jest, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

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

const { ApprovalCard, APPROVAL_FOCUS_GUARD_MS } = await import('./ApprovalCard')
const { CLICK_GUARD_MS } = await import('./useClickGuard.ts')
const { skybergaFixtures, FIXTURE_NOW } =
  await import('../../../../../packages/skyberga/src/fixtures.ts')
const { createRoot } = await import('react-dom/client')

const { approval, overlay } = skybergaFixtures.awaiting_approval
const mounted: { unmount: () => void }[] = []

afterEach(async () => {
  jest.useRealTimers()
  for (const root of mounted.splice(0)) await act(() => root.unmount())
  dom.document.body.innerHTML = ''
})

/** A card on a clock the test moves by hand, beside a text field standing in for another app. */
async function mount(
  lock?: 'password' | 'vault' | 'payment',
  answer: () => unknown = () => undefined,
) {
  const container = dom.document.createElement('div')
  const elsewhere = dom.document.createElement('input')
  const decisions: string[] = []
  const clock = { now: FIXTURE_NOW }
  const handle: { current: { focus: () => void } | null } = { current: null }

  dom.document.body.append(elsewhere, container)
  const root = createRoot(container as unknown as HTMLElement)

  mounted.push(root)
  await act(() =>
    root.render(
      createElement(ApprovalCard, {
        approval: lock ? { ...approval, lock } : approval,
        target: overlay,
        now: () => clock.now,
        handle,
        onDecide: (decision) => {
          decisions.push(decision)

          return answer()
        },
      }),
    ),
  )
  const card = container.querySelector('[role="group"]') as unknown as HTMLElement
  const button = (name: string) =>
    [...container.querySelectorAll('button')].find((b) =>
      b.textContent.includes(name),
    ) as unknown as HTMLButtonElement
  const press = (on: Element | HTMLElement, key: string, init: Record<string, unknown> = {}) =>
    act(() => {
      on.dispatchEvent(
        new dom.KeyboardEvent('keydown', {
          key,
          bubbles: true,
          cancelable: true,
          ...init,
        }) as unknown as Event,
      )
    })
  const focus = (element: HTMLElement) => act(() => element.focus())

  /** Main asks the panel to put the keyboard on the card. */
  const ask = () => act(() => handle.current?.focus())

  return { container, card, elsewhere, decisions, clock, button, press, focus, ask }
}

test('the card says the app, the redacted title, the target and the exact summary', async () => {
  const { container, card } = await mount()
  const facts = [...container.querySelectorAll('dt')].map((term, index) => [
    term.textContent,
    container.querySelectorAll('dd')[index].textContent,
  ])

  assert.deepEqual(facts, [
    ['App', 'Safari'],
    ['Window', 'Revisar pedido'],
    ['Target', 'Button “Enviar”'],
    ['Action', 'Clique esquerdo em “Enviar”, uma vez, sem modificadores'],
  ])
  assert.equal(card.getAttribute('aria-label'), 'Approval request: click “Enviar”, in Safari')
  assert.equal(card.getAttribute('tabindex'), '0')
  assert.equal(container.querySelector('[role="alert"]')?.textContent, 'Click Enviar')
  assert.ok(container.querySelector(`#${card.getAttribute('aria-describedby') ?? 'missing'}`))
})

test('nothing main keeps to itself reaches the page: no hashes, ticket or request ids', async () => {
  const { container } = await mount()

  for (const secret of [
    approval.argsHash,
    approval.targetHash,
    approval.ticketId,
    approval.requestId,
  ])
    assert.ok(!container.innerHTML.includes(secret), secret)
})

test('the card is born without focus and says Enter will not approve', async () => {
  const { container, card, decisions, press } = await mount()

  assert.equal(dom.document.activeElement, dom.document.body)
  assert.equal(card.getAttribute('data-focused'), 'false')
  assert.match(container.textContent, /Without focus, Enter does not approve\./)
  assert.equal(container.querySelector('[autofocus]'), null)
  // An Enter that reaches an unfocused card, however it got there, approves nothing.
  await press(card, 'Enter')
  await press(dom.document.body as unknown as HTMLElement, 'Enter')
  assert.deepEqual(decisions, [])
})

test('Enter typed in another field never approves, even long after the card appeared', async () => {
  const { elsewhere, decisions, clock, press, focus } = await mount()

  await focus(elsewhere as unknown as HTMLElement)
  clock.now += 5000
  await press(elsewhere, 'Enter')
  assert.deepEqual(decisions, [])
})

test('Enter is ignored in the first 250 ms of focus', async () => {
  const { card, decisions, clock, press, focus } = await mount()

  await focus(card)
  assert.equal(card.getAttribute('data-focused'), 'true')
  await press(card, 'Enter')
  clock.now += APPROVAL_FOCUS_GUARD_MS - 1
  await press(card, 'Enter')
  assert.deepEqual(decisions, [])
})

test('a held Enter (repeat) never approves, before or after the 250 ms', async () => {
  const { card, decisions, clock, press, focus } = await mount()

  await focus(card)
  clock.now += 1000
  await press(card, 'Enter', { repeat: true })
  assert.deepEqual(decisions, [])
})

test('Enter during text composition never approves', async () => {
  const { card, decisions, clock, press, focus } = await mount()

  await focus(card)
  clock.now += 1000
  await press(card, 'Enter', { isComposing: true })
  assert.deepEqual(decisions, [])
})

test('Enter approves once, on the focused card, after 250 ms', async () => {
  const { container, card, decisions, clock, press, focus } = await mount()

  await focus(card)
  assert.match(container.textContent, /Card in focus\. Enter approves, Esc declines\./)
  clock.now += APPROVAL_FOCUS_GUARD_MS
  await press(card, 'Enter')
  assert.deepEqual(decisions, ['approve'])
  await press(card, 'Enter')
  await press(card, 'Escape')
  assert.deepEqual(decisions, ['approve'], 'one ticket, one answer')
})

test('losing focus starts the 250 ms over', async () => {
  const { card, elsewhere, decisions, clock, press, focus } = await mount()

  await focus(card)
  clock.now += 1000
  await focus(elsewhere as unknown as HTMLElement)
  await focus(card)
  await press(card, 'Enter')
  assert.deepEqual(decisions, [])
  clock.now += APPROVAL_FOCUS_GUARD_MS
  await press(card, 'Enter')
  assert.deepEqual(decisions, ['approve'])
})

test('Enter on Decline is not an approval, and a too-early Enter never reaches a button', async () => {
  const { card, decisions, clock, button, press, focus } = await mount()

  await focus(card)
  await focus(button('Decline'))
  const early = new dom.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })

  await act(() => {
    button('Approve once').dispatchEvent(early as unknown as Event)
  })
  assert.equal(early.defaultPrevented, true, 'the browser will not press the button')
  clock.now += 1000
  const settled = new dom.KeyboardEvent('keydown', {
    key: 'Enter',
    bubbles: true,
    cancelable: true,
  })

  await act(() => {
    button('Decline').dispatchEvent(settled as unknown as Event)
  })
  assert.equal(settled.defaultPrevented, false, 'the button gets its own Enter')
  assert.deepEqual(decisions, [], 'the card itself approved nothing')
  await press(button('Decline'), 'Escape')
  assert.deepEqual(decisions, ['deny'])
})

test('Esc declines from the card, at once', async () => {
  const { card, decisions, press, focus } = await mount()

  await focus(card)
  await press(card, 'Escape')
  assert.deepEqual(decisions, ['deny'])
})

test('a click on a button works without focus', async () => {
  const approve = await mount()

  approve.clock.now += CLICK_GUARD_MS
  await act(() => approve.button('Approve once').click())
  assert.deepEqual(approve.decisions, ['approve'])
  const decline = await mount()

  await act(() => decline.button('Decline').click())
  assert.deepEqual(decline.decisions, ['deny'])
})

test('an answer main did not take is said on the card, and both buttons go on answering', async () => {
  let taken = false
  let reply!: () => void
  const { container, button, clock, decisions } = await mount(
    'payment',
    () =>
      new Promise((resolve) => {
        reply = () => resolve(taken)
      }),
  )
  const said = () => [...container.querySelectorAll('[role="alert"]')].at(1)?.textContent
  const press = (name: string) => act(() => button(name).click())

  clock.now += CLICK_GUARD_MS
  await press('Approve once')
  await press('Approve once')
  await press('Decline')
  assert.deepEqual(decisions, ['approve'], 'one answer at a time')
  assert.equal(said(), undefined)
  await act(async () => reply())
  assert.match(said() ?? '', /did not go through/)
  await press('Approve once')
  assert.equal(said(), undefined, 'said again only if it fails again')
  await act(async () => reply())
  taken = true
  await press('Decline')
  await act(async () => reply())
  assert.equal(said(), undefined)
  await press('Approve once')
  assert.deepEqual(decisions, ['approve', 'approve', 'deny'], 'what main took is final')
})

test('a click approves only after the card has been there for a moment', async () => {
  const { button, clock, decisions } = await mount('payment')
  const approve = () => act(() => button('Approve once').click())

  await approve()
  clock.now += CLICK_GUARD_MS - 1
  await approve()
  assert.deepEqual(decisions, [])
  clock.now += 1
  await approve()
  assert.deepEqual(decisions, ['approve'])
})

test('the countdown runs on the clock and turns urgent in the last 5 seconds', async () => {
  jest.useFakeTimers()
  const { container, clock } = await mount()
  const timer = () => container.querySelector('[role="timer"]')
  const advance = (ms: number) =>
    act(() => {
      clock.now += ms
      jest.advanceTimersByTime(250)
    })

  assert.equal(timer()?.textContent, 'Expires in 20 s')
  assert.equal(timer()?.getAttribute('aria-live'), 'off')
  await advance(6000)
  assert.equal(timer()?.textContent, 'Expires in 14 s')
  assert.doesNotMatch(timer()?.querySelector('p')?.className ?? '', /font-bold/)
  await advance(9000)
  assert.equal(timer()?.textContent, 'Expires in 5 s')
  assert.match(timer()?.querySelector('p')?.className ?? '', /font-bold text-status-attention/)
  const bar = timer()?.querySelector('span') as unknown as HTMLElement

  assert.equal(bar.style.width, '25%')
})

test('an expired card approves nothing: not by Enter, not by click', async () => {
  jest.useFakeTimers()
  const { container, card, decisions, clock, button, press, focus } = await mount()

  await focus(card)
  await act(() => {
    clock.now += 20_000
    jest.advanceTimersByTime(250)
  })
  assert.equal(container.querySelector('[role="timer"]'), null)
  assert.match(container.textContent, /The approval expired\. Nothing was done\./)
  assert.equal(button('Approve once').disabled, true)
  await press(card, 'Enter')
  await act(() => button('Approve once').click())
  assert.deepEqual(decisions, [])
})

test('approval is refused at the deadline even before the countdown redraws', async () => {
  const { card, decisions, clock, press, focus } = await mount()

  await focus(card)
  clock.now += 20_000
  await press(card, 'Enter')
  assert.deepEqual(decisions, [])
})

test('an explicit request for focus starts the 250 ms over, even with the card already in focus', async () => {
  const { card, decisions, clock, press, focus, ask, button } = await mount()

  await ask()
  assert.equal(dom.document.activeElement, card, 'the request puts the keyboard on the card')
  assert.equal(card.getAttribute('data-focused'), 'true')
  clock.now += APPROVAL_FOCUS_GUARD_MS * 3
  // Long in focus, Enter would count. Asked again, the Enter that came with it does not.
  await ask()
  await press(card, 'Enter')
  clock.now += APPROVAL_FOCUS_GUARD_MS - 1
  await press(card, 'Enter')
  assert.deepEqual(decisions, [])
  // From a button inside the card the request lands on the card, and the wait starts too.
  clock.now += APPROVAL_FOCUS_GUARD_MS
  await focus(button('Decline'))
  await ask()
  assert.equal(dom.document.activeElement, card)
  await press(card, 'Enter')
  assert.deepEqual(decisions, [], 'not in the 250 ms after a request made from inside the card')
  clock.now += APPROVAL_FOCUS_GUARD_MS
  await press(card, 'Enter', { repeat: true })
  await press(card, 'Enter', { isComposing: true })
  assert.deepEqual(decisions, [], 'a held key and a composing one never approve')
  await press(card, 'Enter')
  assert.deepEqual(decisions, ['approve'])
})

test('what focus shows has its place from the start, so no button moves', async () => {
  const { card, container, focus } = await mount()
  // The classes that only hide or paint take no room.
  const layout = () =>
    [...container.querySelectorAll('p, p span, button, kbd')].map(
      (node) => `${node.tagName} ${node.textContent} ${node.className.replace(/ ?invisible/, '')}`,
    )
  const before = layout()
  const hidden = () => container.querySelectorAll('.invisible').length

  assert.equal(hidden(), 3, 'both caps and the line about the focused card')
  await focus(card)
  assert.deepEqual(layout(), before)
  assert.equal(hidden(), 1)
})

test('the key cap on the filled button takes the label’s own colour, so it reads on the fill', async () => {
  const { card, button, focus } = await mount()

  await focus(card)
  const cap = button('Approve once').querySelector('kbd')

  assert.ok(cap, 'the focused card names its key')
  assert.match(cap.className, /!text-inherit/)
  assert.match(cap.className, /!border-current/)
  assert.doesNotMatch(cap.className, /border-white|text-inverse/)
  // On the paper button beside it the cap keeps its usual quiet colour.
  assert.doesNotMatch(button('Decline').querySelector('kbd')?.className ?? '', /!text-inherit/)
})

test('at the fixed lock the card says why main asked, and on an ordinary target it says nothing', async () => {
  const plain = await mount()

  assert.doesNotMatch(plain.container.textContent, /Why|Payment/)
  dom.document.body.innerHTML = ''
  for (const [lock, reason] of [
    ['password', 'Password field'],
    ['payment', 'Payment'],
    ['vault', 'Vault'],
  ] as const) {
    const card = await mount(lock)

    assert.match(card.container.textContent, new RegExp(`Why${reason}`))
  }
})
