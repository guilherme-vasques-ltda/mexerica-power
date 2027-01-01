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

const { ENTER_GUARD_MS, PointAndAskCard } = await import('./PointAndAskCard')
const { ProtectedShield } = await import('./ProtectedShield')
const { CROP_TTL_MS } = await import('../../../../../packages/skyberga/src/v1.3.ts')
const { skybergaFixtures, FIXTURE_NOW } =
  await import('../../../../../packages/skyberga/src/fixtures.ts')
const { createRoot } = await import('react-dom/client')

type Props = Parameters<typeof PointAndAskCard>[0]

const { selection } = skybergaFixtures.confirming_crop
const PREVIEW = 'skyberga-crop://crop-demo'
const mounted: { unmount: () => void }[] = []

afterEach(async () => {
  jest.useRealTimers()
  for (const root of mounted.splice(0)) await act(() => root.unmount())
  dom.document.body.innerHTML = ''
})

/** The card on a clock the test moves by hand. `loaded` says the person can see the crop. */
async function mount(extra: Partial<Props> = {}, loaded = true) {
  const container = dom.document.createElement('div')
  const sent: unknown[] = []
  const events: string[] = []
  const clock = { now: FIXTURE_NOW }

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  mounted.push(root)
  const props: Props = {
    selection,
    previewSrc: PREVIEW,
    now: () => clock.now,
    onSend: (message) => sent.push(message),
    onDiscard: () => events.push('discard'),
    onExpire: () => events.push('expire'),
    ...extra,
  }

  await act(() => root.render(createElement(PointAndAskCard, props)))
  /** The same card with other props, as when the host re-renders. */
  const update = (changed: Partial<Props>) =>
    act(() => root.render(createElement(PointAndAskCard, Object.assign(props, changed))))
  const button = (name: string) =>
    [...container.querySelectorAll('button')].find(
      (b) => b.textContent.startsWith(name) || b.getAttribute('aria-label') === name,
    ) as unknown as HTMLButtonElement
  const question = () =>
    container.querySelector('input[aria-label="Your question"]') as unknown as HTMLInputElement
  const image = () => container.querySelector('img[alt^="Crop of what you pointed at"]')
  const press = (on: Element, key: string, init: Record<string, unknown> = {}) =>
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
  const type = (text: string) =>
    act(() => {
      Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')?.set?.call(
        question(),
        text,
      )
      question().dispatchEvent(new dom.Event('input', { bubbles: true }) as unknown as Event)
    })
  const tick = (ms: number) =>
    act(() => {
      clock.now += ms
      jest.advanceTimersByTime(250)
    })

  /** What the browser says of the image on screen: it drew (`load`) or it did not (`error`). */
  const draw = (outcome: 'load' | 'error') =>
    act(() => {
      image()?.dispatchEvent(new dom.Event(outcome) as unknown as Event)
    })

  if (loaded && image()) await draw('load')

  return {
    container,
    sent,
    events,
    clock,
    button,
    question,
    image,
    press,
    type,
    tick,
    update,
    draw,
  }
}

test('the preview says who it would go to and what was covered, and the time only near its end', async () => {
  const { container, image } = await mount()

  assert.equal(
    container.querySelector('[role="group"]')?.getAttribute('aria-label'),
    'Check before sending',
  )
  assert.match(container.textContent, /You pointed at “Enviar”\./)
  assert.equal(image()?.getAttribute('src'), PREVIEW)
  assert.match(container.textContent, /It only goes to Mike if you send it\./)
  assert.equal(container.querySelector('[data-redactions="3"]')?.textContent, '3 parts covered.')
  assert.equal(container.querySelector('[role="timer"]'), null)
  // Geometry, window and process ids stay in main.
  assert.doesNotMatch(container.innerHTML, /selection-demo|display-1|321/)
})

test('the count of covered parts reads right for none, one and many', async () => {
  for (const [count, text] of [
    [0, undefined],
    [1, '1 part covered.'],
    [7, '7 parts covered.'],
  ] as const) {
    const { container } = await mount({ selection: { ...selection, redactionCount: count } })

    assert.equal(container.querySelector('[data-redactions]')?.textContent, text)
  }
})

test('the crop cannot be sent before the person can see it', async () => {
  const unseen = await mount({}, false)

  assert.equal(unseen.button('Send with the crop').disabled, true)
  await unseen.press(unseen.question(), 'Enter', { metaKey: true })
  assert.deepEqual(unseen.sent, [])
  const missing = await mount({ previewSrc: null })

  assert.equal(missing.image(), null)
  assert.match(missing.container.textContent, /Loading the crop…/)
  assert.equal(missing.button('Send with the crop').disabled, true)
})

test('a click on Send with the crop sends it, with the question', async () => {
  const { sent, button, type } = await mount()

  await type('o que é isso?')
  await act(() => button('Send with the crop').click())
  assert.deepEqual(sent, [{ text: 'o que é isso?', withCrop: true }])
})

test('⌘↵ sends with the crop; a held ⌘↵ does not', async () => {
  const { sent, question, press } = await mount({ initialText: 'explica' })

  await press(question(), 'Enter', { metaKey: true, repeat: true })
  assert.deepEqual(sent, [])
  await press(question(), 'Enter', { metaKey: true })
  assert.deepEqual(sent, [{ text: 'explica', withCrop: true }])
})

test('Enter in the question sends it with the crop, once there is a question', async () => {
  const { sent, clock, question, press, type } = await mount()

  assert.equal(dom.document.activeElement, question(), 'the popup opens on the question')
  clock.now += ENTER_GUARD_MS
  await press(question(), 'Enter')
  assert.deepEqual(sent, [], 'an empty Enter sends nothing')
  await type('o que é isso?')
  await press(question(), 'Enter', { repeat: true })
  await press(question(), 'Enter', { isComposing: true })
  assert.deepEqual(sent, [], 'neither a held Enter nor one that ends a composition')
  await press(question(), 'Enter')
  assert.deepEqual(sent, [{ text: 'o que é isso?', withCrop: true }])
})

test('an Enter that was already on its way when the crop appeared sends nothing', async () => {
  const { sent, clock, question, press } = await mount({ initialText: 'explica' })

  clock.now += ENTER_GUARD_MS - 1
  await press(question(), 'Enter')
  assert.deepEqual(sent, [])
  clock.now += 1
  await press(question(), 'Enter')
  assert.deepEqual(sent, [{ text: 'explica', withCrop: true }])
})

test('the Enter that accepts a word still being composed sends nothing, the next one sends', async () => {
  const { sent, clock, question, press } = await mount({ initialText: 'これは何' })

  clock.now += ENTER_GUARD_MS
  for (const init of [{ isComposing: true }, { isComposing: true, metaKey: true }]) {
    await press(question(), 'Enter', init)
    assert.deepEqual(sent, [])
  }
  await press(question(), 'Enter')
  assert.deepEqual(sent, [{ text: 'これは何', withCrop: true }])
})

test('the wait before Enter counts from the crop on screen, not from the card', async () => {
  const { sent, clock, question, press, draw } = await mount({ initialText: 'explica' }, false)

  clock.now += 5000
  await draw('load')
  await press(question(), 'Enter')
  clock.now += ENTER_GUARD_MS - 1
  await press(question(), 'Enter')
  assert.deepEqual(sent, [])
  clock.now += 1
  await press(question(), 'Enter')
  assert.deepEqual(sent, [{ text: 'explica', withCrop: true }])
})

test('Enter sends nothing while the crop is not on screen', async () => {
  const { sent, clock, question, press } = await mount({ initialText: 'explica' }, false)

  clock.now += ENTER_GUARD_MS
  await press(question(), 'Enter')
  assert.deepEqual(sent, [])
})

test('Text only sends the words and no image, and needs words', async () => {
  const { sent, button, type } = await mount()

  assert.equal(button('Text only').disabled, true)
  await type('  só a pergunta  ')
  await act(() => button('Text only').click())
  assert.deepEqual(sent, [{ text: 'só a pergunta', withCrop: false }])
})

test('Esc, Discard and the × all discard, and send nothing', async () => {
  const esc = await mount()

  await esc.press(esc.question(), 'Escape')
  const discard = await mount()

  await act(() => discard.button('Discard').click())
  await act(() =>
    (discard.container.querySelector('header button') as unknown as HTMLElement).click(),
  )
  assert.deepEqual(esc.events, ['discard'])
  assert.deepEqual(discard.events, ['discard', 'discard'])
  assert.deepEqual([...esc.sent, ...discard.sent], [])
})

test('the crop can still be sent in its last second', async () => {
  jest.useFakeTimers()
  const { container, sent, button, tick } = await mount({ initialText: 'a tempo' })

  await tick(CROP_TTL_MS - 1)
  assert.equal(container.querySelector('[role="timer"]')?.textContent, 'Erased in 1 s')
  await act(() => button('Send with the crop').click())
  assert.deepEqual(sent, [{ text: 'a tempo', withCrop: true }])
})

test('after 60 s the crop is gone and cannot be sent by click, ⌘↵ or Enter', async () => {
  jest.useFakeTimers()
  const { container, sent, events, clock, button, question, image, press, tick } = await mount({
    initialText: 'tarde demais',
  })
  const send = button('Send with the crop')

  await tick(CROP_TTL_MS)
  assert.equal(image(), null, 'the preview leaves the page with the crop')
  assert.equal(
    container.querySelector('[role="alert"]')?.textContent,
    'The crop expired and was erased. Nothing was sent.',
  )
  assert.equal(container.querySelector('[role="timer"]'), null)
  assert.equal(send.disabled, true)
  assert.deepEqual(events, ['expire'], 'the host is told once, to erase it')
  await act(() => send.click())
  await press(question(), 'Enter', { metaKey: true })
  await act(() => send.focus())
  clock.now += 1000
  await press(send, 'Enter')
  assert.deepEqual(sent, [])
  // The words are the person's own and can still go, without any image.
  await act(() => button('Text only').click())
  assert.deepEqual(sent, [{ text: 'tarde demais', withCrop: false }])
  await tick(5000)
  assert.deepEqual(events, ['expire'])
})

test('the deadline holds even if the countdown has not redrawn yet', async () => {
  const { sent, clock, button, question, press } = await mount({ initialText: 'tarde' })

  clock.now += CROP_TTL_MS
  await act(() => button('Send with the crop').click())
  await press(question(), 'Enter', { metaKey: true })
  assert.deepEqual(sent, [])
})

test('with Mexerica in focus the crop waits as a pending chip, unsent and unopened', async () => {
  const { container, sent, events, button, image } = await mount({ variant: 'chip' })
  const chip = container.querySelector('[data-pending]')

  assert.match(chip?.className ?? '', /border-dashed border-action-primary/)
  assert.match(chip?.textContent ?? '', /Crop · Enviar/)
  assert.match(chip?.textContent ?? '', /Pending: review it before sending\./)
  assert.equal(image(), null, 'no preview until the person asks to see it')
  assert.equal(button('Send with the crop'), undefined)
  await act(() => button('Review').click())
  assert.ok(image())
  assert.notEqual(dom.document.activeElement?.getAttribute('aria-label'), 'Your question')
  await act(() => button('Remove the crop').click())
  assert.deepEqual(events, ['discard'])
  assert.deepEqual(sent, [])
})

// Regression (B.1 item 4): a closed chip stayed pending past 60 s and never told the host.
test('a chip nobody opened still expires at 60 s, and the host is told once', async () => {
  jest.useFakeTimers()
  const { container, sent, events, button, image, tick } = await mount({ variant: 'chip' })
  const chip = () => container.querySelector('[data-pending], [data-expired]')

  await tick(CROP_TTL_MS - 1)
  assert.deepEqual(events, [], 'not before its time')
  assert.ok(chip()?.hasAttribute('data-pending'))
  await tick(1)
  assert.deepEqual(events, ['expire'], 'the host is told with the preview never opened')
  assert.equal(image(), null)
  assert.equal(chip()?.hasAttribute('data-pending'), false, 'nothing is pending any more')
  assert.ok(chip()?.hasAttribute('data-expired'))
  assert.match(chip()?.textContent ?? '', /Crop expired/)
  assert.equal(
    chip()?.querySelector('[role="status"]')?.textContent,
    'The crop expired and was erased. Nothing was sent.',
  )
  assert.equal(button('Review'), undefined, 'there is nothing left to review')
  assert.doesNotMatch(chip()?.className ?? '', /border-dashed/)
  await tick(5000)
  assert.deepEqual(events, ['expire'], 'once')
  await act(() => button('Remove the crop').click())
  assert.deepEqual(events, ['expire', 'discard'])
  assert.deepEqual(sent, [])
})

test('the host is told once even if it passes a new onExpire on every render', async () => {
  jest.useFakeTimers()
  const told: string[] = []
  const { tick, update } = await mount({ variant: 'chip', onExpire: () => told.push('first') })

  await tick(CROP_TTL_MS)
  await update({ onExpire: () => told.push('second') })
  await tick(1000)
  assert.deepEqual(told, ['first'])
})

test('each crop has its own 60 s: a new one after an expired one starts pending', async () => {
  jest.useFakeTimers()
  const { container, events, clock, tick, update } = await mount({ variant: 'chip' })

  await tick(CROP_TTL_MS)
  assert.deepEqual(events, ['expire'])
  await update({
    selection: { ...selection, selectionId: 'selection-next', createdAt: clock.now },
  })
  await tick(250)
  assert.ok(container.querySelector('[data-pending]'))
  assert.deepEqual(events, ['expire'])
  await tick(CROP_TTL_MS)
  assert.deepEqual(events, ['expire', 'expire'])
})

// Regression (B.1 item 4): after one preview drew, a replacement that failed could be sent.
test('a preview that replaces a drawn one starts unseen, and one that fails cannot be sent', async () => {
  const { container, sent, button, question, image, press, update, draw } = await mount({
    initialText: 'e agora?',
  })
  const send = () => button('Send with the crop')
  const attempt = async () => {
    await act(() => send().click())
    await press(question(), 'Enter', { metaKey: true })
  }

  assert.equal(send().disabled, false, 'the first preview is on screen')
  await update({ previewSrc: 'skyberga-crop://crop-other' })
  assert.equal(image()?.getAttribute('src'), 'skyberga-crop://crop-other')
  assert.equal(send().disabled, true, 'the new address has not drawn yet')
  await attempt()
  assert.deepEqual(sent, [], 'what drew before does not vouch for what is there now')
  await draw('error')
  assert.equal(image(), null)
  assert.equal(
    container.querySelector('[role="alert"]')?.textContent,
    'I could not show the crop. What you cannot see is not sent.',
  )
  assert.equal(send().disabled, true)
  await attempt()
  assert.deepEqual(sent, [])
  // The words still can go, with no image.
  await act(() => button('Text only').click())
  assert.deepEqual(sent, [{ text: 'e agora?', withCrop: false }])
  // A preview that does draw is sendable again; going back to the failed address is not.
  await update({ previewSrc: PREVIEW })
  assert.equal(send().disabled, true)
  await draw('load')
  assert.equal(send().disabled, false)
  await update({ previewSrc: null })
  assert.equal(send().disabled, true, 'no address, nothing to see')
})

test('a first preview that fails to draw is said, and cannot be sent', async () => {
  const { container, sent, button, draw } = await mount({}, false)

  await draw('error')
  assert.match(container.textContent, /I could not show the crop/)
  assert.equal(button('Send with the crop').disabled, true)
  await act(() => button('Send with the crop').click())
  assert.deepEqual(sent, [])
})

test('the host can open the chip preview, as when send is pressed with it still pending', async () => {
  const opened: boolean[] = []
  const { image, button } = await mount({
    variant: 'chip',
    open: true,
    onOpenChange: (open) => opened.push(open),
  })

  assert.ok(image())
  await act(() => button('Review').click())
  assert.deepEqual(opened, [false])
})

test('on a protected surface nothing was captured, and only words can be sent', async () => {
  for (const [blocked, text] of [
    ['forbidden_surface', 'This is protected. I captured nothing.'],
    ['secure_input', 'A password field is in focus. I captured nothing.'],
  ] as const) {
    const { container, sent, events, button, image } = await mount({ selection: null, blocked })

    assert.match(container.textContent, new RegExp(text))
    assert.equal(image(), null)
    assert.equal(button('Send with the crop'), undefined)
    assert.ok(container.querySelector('[data-shield]'))
    await act(() => button('Ask with text only').click())
    await act(() => button('Close').click())
    assert.deepEqual(sent, [{ text: '', withCrop: false }])
    assert.deepEqual(events, ['discard'])
  }
})

test('the shield is Night and Cream, named for screen readers, and never Orange', async () => {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  mounted.push(root)
  await act(() => root.render(createElement(ProtectedShield, { narrow: true })))
  const shield = container.querySelector('[data-shield]') as unknown as HTMLElement
  const label = shield.querySelector('span') as unknown as HTMLElement

  assert.equal(shield.getAttribute('role'), 'img')
  assert.equal(shield.getAttribute('aria-label'), 'Protected · nothing here is captured')
  assert.equal(label.textContent, 'Protected')
  assert.match(shield.style.backgroundImage, /rgba\(27, 21, 17, 0\.94\)/)
  assert.match(shield.style.boxShadow, /#FFF8EE/i)
  assert.match(label.style.backgroundColor, /#FFF8EE/i)
  assert.match(label.style.color, /#2A1C14/i)
  assert.doesNotMatch(shield.outerHTML, /F58A1F|245, 138, 31|orange|line-brand|action-primary/i)
})

test('the ⌘↵ cap on Send with the crop takes the label’s colour, lit or disabled', async () => {
  const lit = await mount()
  const cap = lit.button('Send with the crop').querySelector('kbd')

  assert.equal(lit.button('Send with the crop').disabled, false)
  assert.ok(cap)
  // The button's own text colour, for glyphs and border: cream on the orange, quiet when off.
  assert.match(cap.className, /!text-inherit/)
  assert.match(cap.className, /!border-current/)
  assert.doesNotMatch(cap.className, /border-white|text-inverse/)
  assert.match(lit.button('Send with the crop').className, /bg-action-primary text-inverse/)
  const off = await mount({}, false)

  assert.equal(off.button('Send with the crop').disabled, true)
  assert.match(
    off.button('Send with the crop').querySelector('kbd')?.className ?? '',
    /!text-inherit/,
  )
  assert.doesNotMatch(lit.button('Discard').querySelector('kbd')?.className ?? '', /!text-inherit/)
})
