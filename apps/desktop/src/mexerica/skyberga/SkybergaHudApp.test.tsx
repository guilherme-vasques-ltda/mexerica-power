import assert from 'node:assert/strict'

import { afterEach, jest, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement, StrictMode, useState } from 'react'

// A page with a web origin of its own, as the app's window has: only there can a blob be its own.
const ORIGIN = 'https://app.mexerica.test'
const dom = new Window({ url: `${ORIGIN}/hud` })
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const { SkybergaHudApp } = await import('./SkybergaHudApp')
const { APPROVAL_FOCUS_GUARD_MS } = await import('./ApprovalCard')
const { createMemoryBridge } = await import('./memory-bridge.ts')
const { createMemorySettingsBridge } = await import('./memory-settings.ts')
const { resolveSkybergaPreloadApi } = await import('./preload-adapter.ts')
const { useCropPreview } = await import('./useCropPreview.ts')
const { CROP_TTL_MS } = await import('../../../../../packages/skyberga/src/v1.3.ts')
const { skybergaFixtures, v12Fixtures, FIXTURE_NOW } =
  await import('../../../../../packages/skyberga/src/fixtures.ts')
const { createRoot } = await import('react-dom/client')

type Props = Parameters<typeof SkybergaHudApp>[0]
type Api = NonNullable<Props['api']>
type Snapshot = NonNullable<Awaited<ReturnType<Api['session']['getSnapshot']>>>
type Dictation = ReturnType<NonNullable<Props['useDictation']>>

const fixtures = skybergaFixtures as Record<keyof typeof skybergaFixtures, Snapshot>
const v12 = v12Fixtures.snapshots as Record<keyof typeof v12Fixtures.snapshots, Snapshot>
const PNG = 'data:image/png;base64,iVBORw0KGgo='
const BLOB = `${'blob'}:${ORIGIN}/6c8d0b1e-2f3a-4b5c-8d9e-0f1a2b3c4d5e`
const OTHER_BLOB = `${'blob'}:${ORIGIN}/0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d`
const CROP = `skyberga-crop://preview/${'0123456789abcdef'.repeat(4)}`
// Written in two halves so no linter reads this file as running a script address.
const SCRIPT = `${'java'}${'script'}:alert(1)`
const mounted: { unmount: () => void }[] = []
const revoked: string[] = []
const realRevoke = URL.revokeObjectURL

URL.revokeObjectURL = (src: string) => void revoked.push(src)

afterEach(async () => {
  jest.useRealTimers()
  for (const root of mounted.splice(0)) await act(() => root.unmount())
  dom.document.body.innerHTML = ''
  dom.document.documentElement.className = ''
  Reflect.deleteProperty(dom, 'mexericaSkyberga')
  revoked.length = 0
  assert.notEqual(URL.revokeObjectURL, realRevoke)
})

/** Lets the promises already in flight (a read, a command's reply, a preview) settle. */
const settle = async () => {
  for (let turn = 0; turn < 12; turn++) await Promise.resolve()
}

/** Something that happens, with what follows it settled: a click, a push from main, an answer. */
const settled = (run: () => unknown) =>
  act(async () => {
    run()
    await settle()
  })

/** Main's side, as a preload would expose it: the in-memory controllers stand in for main. */
function main(snapshot: Snapshot | null, more: { settings?: object; previews?: unknown[] } = {}) {
  const clock = { now: FIXTURE_NOW }
  const session = createMemoryBridge(snapshot, { now: () => clock.now })
  const settings = createMemorySettingsBridge({ enabled: true, ...more.settings })
  const focus = new Set<(target?: unknown) => void>()
  /** Main asks the panel to take the keyboard, at the place it names. */
  const ask = (target?: unknown) => focus.forEach((listener) => listener(target))
  const asked: string[] = []
  const pending: ((src: unknown) => void)[] = []
  const raw = {
    session,
    settings,
    getCropPreviewSrc: (ref: string) => {
      asked.push(ref)
      if (more.previews?.length) return Promise.resolve(more.previews.shift())

      return new Promise((resolve) => pending.push(resolve))
    },
    onFocusRequest: (listener: (target?: unknown) => void) => {
      focus.add(listener)

      return () => focus.delete(listener)
    },
  }

  return { raw, session, settings, clock, focus, ask, asked, pending }
}

async function mount(
  side: ReturnType<typeof main>,
  { strict = false, ...extra }: Partial<Props> & { strict?: boolean } = {},
) {
  const container = dom.document.createElement('div')
  const sent: string[] = []
  const events: unknown[] = []

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const props: Props = {
    api: resolveSkybergaPreloadApi({ mexericaSkyberga: side.raw }),
    conversationId: 'conversation-demo',
    now: () => side.clock.now,
    onSend: (text) => sent.push(text),
    onClose: () => events.push('close'),
    onOpenSettings: (part) => events.push(['settings', part]),
    ...extra,
  }

  mounted.push(root)
  const app = createElement(SkybergaHudApp, props)

  // As the Desktop runs it: under StrictMode every effect is rehearsed once on mount.
  await settled(() => root.render(strict ? createElement(StrictMode, null, app) : app))
  const all = (selector: string) => [...container.querySelectorAll(selector)]
  const button = (name: string) =>
    all('button').find(
      (b) => b.textContent.trim().startsWith(name) || b.getAttribute('aria-label') === name,
    ) as unknown as HTMLButtonElement | undefined
  const fire = (on: Element | null | undefined, event: unknown) =>
    settled(() => on?.dispatchEvent(event as Event))

  return {
    container,
    sent,
    events,
    all,
    button,
    later: settled,
    state: () => container.querySelector('section[role="region"]')?.getAttribute('data-state'),
    click: (element: HTMLElement | undefined) => settled(() => element?.click()),
    key: (on: Element | null | undefined, name: string, init: object = {}) =>
      fire(
        on,
        new dom.KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...init }),
      ),
    pointer: (on: Element | null | undefined, name: string) =>
      fire(on, new dom.Event(name, { bubbles: true })),
    image: () => container.querySelector('img[alt^="Crop of what you pointed at"]'),
    composer: () =>
      container.querySelector(
        'input[aria-label="Message to Skyberga"]',
      ) as unknown as HTMLInputElement,
    type: (input: HTMLInputElement, text: string) =>
      settled(() => {
        Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')?.set?.call(
          input,
          text,
        )
        input.dispatchEvent(new dom.Event('input', { bubbles: true }) as unknown as Event)
      }),
    unmount: () => {
      mounted.splice(mounted.indexOf(root), 1)

      return act(() => root.unmount())
    },
  }
}

const commandsOf = (side: ReturnType<typeof main>) => side.session.commands.map((c) => c.type)

test('with no preload API the panel says Skyberga is unavailable and shows nothing made up', async () => {
  for (const raw of [undefined, { session: main(null).session }]) {
    const container = dom.document.createElement('div')
    const closed: string[] = []

    if (raw) Object.assign(dom, { mexericaSkyberga: raw })
    dom.document.body.append(container)
    const root = createRoot(container as unknown as HTMLElement)

    mounted.push(root)
    await act(() =>
      root.render(
        createElement(SkybergaHudApp, {
          conversationId: 'conversation-demo',
          autoStart: true,
          onSend: () => closed.push('send'),
          onClose: () => closed.push('close'),
          onOpenSettings: () => closed.push('settings'),
        }),
      ),
    )
    const alert = container.querySelector('[role="alert"][data-skyberga-unavailable]')

    assert.match(alert?.textContent ?? '', /Skyberga is not available here/)
    assert.match(
      alert?.textContent ?? '',
      /not connected to Mexerica on this Mac\. Nothing is running\./,
    )
    // No panel, no composer, no mode, no session of any kind: nothing that could look live.
    assert.equal(container.querySelector('section[role="region"]'), null)
    assert.equal(container.querySelectorAll('input, [role="radio"], [role="radiogroup"]').length, 0)
    assert.deepEqual(
      [...container.querySelectorAll('button')].map((b) => b.textContent),
      ['Close'],
    )
    await act(() => container.querySelector('button')?.click())
    assert.deepEqual(closed, ['close'])
    Reflect.deleteProperty(dom, 'mexericaSkyberga')
  }
})

test('the panel reads the API from window.mexericaSkyberga and shows what main says', async () => {
  const side = main(fixtures.observing)

  Object.assign(dom, { mexericaSkyberga: side.raw })
  const { state, click, button } = await mount(side, { api: undefined })

  assert.equal(state(), 'observing')
  await click(button('Stop'))
  assert.equal(state(), 'stopped')
  assert.deepEqual(side.session.commands, [
    { sessionId: fixtures.observing.sessionId, generation: 3, type: 'stop' },
  ])
})

test('the panel starts no session unless asked to, and then asks main once', async () => {
  const quiet = main(null)

  await mount(quiet)
  assert.deepEqual(commandsOf(quiet), [])
  const asking = main(null)
  const { state } = await mount(asking, { autoStart: true })

  assert.deepEqual(asking.session.commands, [
    { type: 'start', conversationId: 'conversation-demo' },
  ])
  assert.equal(state(), 'idle')
})

test('a focus request lands on the approval card, and Enter still waits its 250 ms', async () => {
  const side = main(fixtures.awaiting_approval)
  const { container, later, key, state } = await mount(side)
  const card = () => container.querySelector('[role="group"][tabindex="0"]')

  assert.notEqual(dom.document.activeElement, card(), 'the card is born without focus')
  await key(card(), 'Enter')
  assert.deepEqual(commandsOf(side), [], 'Enter with the card unfocused approves nothing')
  await later(() => side.ask('approval'))
  assert.equal(dom.document.activeElement, card())
  await key(card(), 'Enter')
  side.clock.now += APPROVAL_FOCUS_GUARD_MS - 1
  await key(card(), 'Enter')
  assert.deepEqual(commandsOf(side), [], 'not in the first 250 ms after the focus arrived')
  side.clock.now += 1
  await key(card(), 'Enter', { repeat: true })
  assert.deepEqual(commandsOf(side), [], 'nor on a held key')
  await key(card(), 'Enter')
  assert.deepEqual(side.session.commands, [
    {
      sessionId: fixtures.awaiting_approval.sessionId,
      generation: 3,
      type: 'respondApproval',
      ticketId:
        fixtures.awaiting_approval.state === 'awaiting_approval'
          ? fixtures.awaiting_approval.approval.ticketId
          : '',
      decision: 'approve',
    },
  ])
  assert.equal(state(), 'acting')
})

test('with no approval a focus request lands on the composer, and Enter there approves nothing', async () => {
  const side = main(fixtures.observing)
  const { composer, later, sent, type, key } = await mount(side)

  assert.notEqual(dom.document.activeElement, composer())
  await later(() => side.ask('composer'))
  assert.equal(dom.document.activeElement, composer())
  await type(composer(), 'onde fica o botão?')
  await key(composer(), 'Enter')
  assert.deepEqual(sent, ['onde fica o botão?'], 'the words go to the conversation')
  assert.deepEqual(commandsOf(side), [])
})

test('the keyboard goes only where main said: the composer during an approval, never the card', async () => {
  const side = main(fixtures.awaiting_approval)
  const { container, composer, later, key, type, sent } = await mount(side)
  const card = () => container.querySelector('[role="group"][tabindex="0"]')

  await later(() => side.ask('composer'))
  assert.equal(dom.document.activeElement, composer(), 'the composer, with a card on screen')
  assert.equal(card()?.getAttribute('data-focused'), 'false')
  side.clock.now += APPROVAL_FOCUS_GUARD_MS * 4
  await type(composer(), 'espera')
  await key(composer(), 'Enter')
  assert.deepEqual(sent, ['espera'])
  assert.deepEqual(commandsOf(side), [], 'Enter in the composer approves nothing')
  // And the other way round: asked for the card, the card it is.
  await later(() => side.ask('approval'))
  assert.equal(dom.document.activeElement, card())
  await later(() => side.ask('composer'))
  assert.equal(dom.document.activeElement, composer())
})

test('a request for an approval that is not there focuses nothing, and neither does an unknown place', async () => {
  for (const snapshot of [fixtures.observing, fixtures.idle, fixtures.paused_human, null]) {
    const side = main(snapshot)
    const { later } = await mount(side)

    for (const target of ['approval', undefined, null, 'card', 'Approval', '', 7]) {
      await later(() => side.ask(target))
      assert.equal(dom.document.activeElement, dom.document.body, `${String(target)} landed`)
    }
  }
  // Straight to the panel, past the adapter: it still obeys only the two places it has.
  const side = main(fixtures.awaiting_approval)
  const { later, container } = await mount(side, { api: side.raw as unknown as Api })

  await later(() => side.ask('card'))
  await later(() => side.ask(undefined))
  assert.equal(container.querySelector('[data-focused="true"]'), null)
})

test('every request for the approval starts its 250 ms again, even on a card already in focus', async () => {
  const side = main(fixtures.awaiting_approval)
  const { container, later, key } = await mount(side)
  const card = () => container.querySelector('[role="group"][tabindex="0"]')

  await later(() => side.ask('approval'))
  side.clock.now += APPROVAL_FOCUS_GUARD_MS * 2
  // The card has had the keyboard for long enough. Main asks again: the wait starts over.
  await later(() => side.ask('approval'))
  assert.equal(dom.document.activeElement, card())
  await key(card(), 'Enter')
  side.clock.now += APPROVAL_FOCUS_GUARD_MS - 1
  await key(card(), 'Enter')
  assert.deepEqual(commandsOf(side), [], 'the Enter that came with the request never approves')
  // The same on a button inside the card: its Enter waits too.
  await later(() => side.ask('approval'))
  const approve = [...container.querySelectorAll('button')].find((b) =>
    b.textContent.startsWith('Approve once'),
  )

  await later(() => (approve as unknown as HTMLElement).focus())
  await later(() => side.ask('approval'))
  assert.equal(dom.document.activeElement, card(), 'the request lands on the card itself')
  side.clock.now += APPROVAL_FOCUS_GUARD_MS - 1
  await key(card(), 'Enter')
  assert.deepEqual(commandsOf(side), [])
  side.clock.now += 1
  await key(card(), 'Enter', { repeat: true })
  await key(card(), 'Enter', { isComposing: true })
  assert.deepEqual(commandsOf(side), [], 'a held key and a composing one still never approve')
  await key(card(), 'Enter')
  assert.deepEqual(commandsOf(side), ['respondApproval'])
})

test('the listener for focus requests is taken off when the panel closes', async () => {
  const side = main(fixtures.idle)
  const { unmount } = await mount(side)

  assert.equal(side.focus.size, 1)
  await unmount()
  assert.equal(side.focus.size, 0)
})

test('the crop preview is asked by its handle, drawn, and sent only by an explicit click', async () => {
  const side = main(fixtures.confirming_crop, { previews: [PNG] })
  const { image, button, click, later, sent, type, container, state } = await mount(side)
  const question = container.querySelector('input[aria-label="Your question"]')

  assert.deepEqual(side.asked, ['crop-demo'])
  assert.equal(image()?.getAttribute('src'), PNG)
  await later(() => image()?.dispatchEvent(new dom.Event('load') as unknown as Event))
  assert.equal(button('Send with the crop')?.disabled, false)
  // With a crop open there is no approval to focus: that request does nothing. One for the
  // composer lands on the crop's question, the place to write, never on a send button.
  await later(() => (dom.document.activeElement as unknown as HTMLElement | null)?.blur())
  await later(() => side.ask('approval'))
  assert.equal(dom.document.activeElement, dom.document.body)
  await later(() => side.ask('composer'))
  assert.equal(dom.document.activeElement, question)
  await type(question as unknown as HTMLInputElement, 'o que é isto?')
  assert.deepEqual(commandsOf(side), [], 'nothing has left yet')
  await click(button('Send with the crop'))
  assert.deepEqual(side.session.commands, [
    {
      sessionId: fixtures.confirming_crop.sessionId,
      generation: 3,
      type: 'confirmPointingCrop',
      selectionId: 'selection-demo',
      confirmed: true,
    },
  ])
  assert.deepEqual(sent, ['o que é isto?'])
  assert.equal(image(), null)
  assert.notEqual(state(), 'confirming_crop')
})

test('an address that is not a local picture is never drawn, and the crop cannot be sent', async () => {
  const unsafe = [
    'http://example.com/crop.png',
    'https://example.com/c.png',
    SCRIPT,
    'file:///x.png',
    null,
  ]

  for (const answer of unsafe)
    for (const guarded of [true, false]) {
      const side = main(fixtures.confirming_crop, { previews: [answer] })
      // Once through the adapter, once straight to the panel: the panel checks for itself too.
      const api = guarded
        ? resolveSkybergaPreloadApi({ mexericaSkyberga: side.raw })
        : (side.raw as unknown as Api)
      const { image, button, click, container, sent } = await mount(side, { api })

      assert.equal(image(), null, String(answer))
      assert.equal(container.querySelectorAll('img[src^="http"], img[src^="file"]').length, 0)
      assert.equal(container.querySelectorAll('script').length, 0)
      if (typeof answer === 'string') assert.equal(container.innerHTML.indexOf(answer), -1)
      assert.match(
        container.textContent,
        /I could not show the crop\. What you cannot see is not sent\./,
      )
      assert.doesNotMatch(container.textContent, /Loading the crop/, 'failed is not loading')
      assert.equal(button('Send with the crop')?.disabled, true)
      await click(button('Send with the crop'))
      assert.deepEqual(commandsOf(side), [])
      assert.deepEqual(sent, [])
    }
})

test('a preview that fails to arrive is said, and only words can be sent', async () => {
  const side = main(fixtures.confirming_crop)
  const { container, button, click, later, sent, type } = await mount(side)

  assert.match(container.textContent, /Loading the crop…/)
  await later(() => side.pending.shift()?.(Promise.reject(new Error('gone'))))
  assert.match(container.textContent, /I could not show the crop/)
  assert.equal(button('Send with the crop')?.disabled, true)
  await type(
    container.querySelector('input[aria-label="Your question"]') as unknown as HTMLInputElement,
    'só o texto',
  )
  await click(button('Text only'))
  assert.deepEqual(
    side.session.commands.map((c) => 'confirmed' in c && c.confirmed),
    [false],
  )
  assert.deepEqual(sent, ['só o texto'])
})

test('a blob preview is given back the moment the crop is discarded', async () => {
  const side = main(fixtures.confirming_crop, { previews: [BLOB] })
  const { image, button, click } = await mount(side)

  assert.equal(image()?.getAttribute('src'), BLOB)
  assert.deepEqual(revoked, [])
  await click(button('Discard'))
  assert.deepEqual(revoked, [BLOB])
  assert.equal(image(), null)
  assert.deepEqual(side.session.commands, [
    {
      sessionId: fixtures.confirming_crop.sessionId,
      generation: 3,
      type: 'confirmPointingCrop',
      selectionId: 'selection-demo',
      confirmed: false,
    },
  ])
})

test('at 60 s a blob preview is given back and the crop can no longer be sent', async () => {
  jest.useFakeTimers()
  const side = main(fixtures.confirming_crop, { previews: [BLOB] })
  const { image, button, click, later, container } = await mount(side)

  await later(() => image()?.dispatchEvent(new dom.Event('load') as unknown as Event))
  assert.equal(button('Send with the crop')?.disabled, false)
  await later(() => {
    side.clock.now += CROP_TTL_MS - 1
    jest.advanceTimersByTime(CROP_TTL_MS - 1)
  })
  assert.deepEqual(revoked, [], 'not before its time')
  await later(() => {
    side.clock.now += 1
    jest.advanceTimersByTime(250)
  })
  assert.deepEqual(revoked, [BLOB])
  assert.equal(image(), null)
  assert.match(container.textContent, /The crop expired and was erased\. Nothing was sent\./)
  assert.equal(button('Send with the crop')?.disabled, true)
  await click(button('Send with the crop'))
  assert.deepEqual(commandsOf(side), [])
  await later(() => jest.advanceTimersByTime(5000))
  assert.deepEqual(revoked, [BLOB], 'given back once')
})

test('a preview is let go when the selection changes, the state moves on or the panel closes', async () => {
  const next = {
    ...fixtures.confirming_crop,
    revision: 2,
    selection: {
      ...(fixtures.confirming_crop as Extract<Snapshot, { state: 'confirming_crop' }>).selection,
      selectionId: 'selection-next',
      cropPreviewRef: 'crop-next',
    },
  }
  const other = OTHER_BLOB
  const changing = main(fixtures.confirming_crop, { previews: [BLOB, other] })
  const first = await mount(changing)

  assert.equal(first.image()?.getAttribute('src'), BLOB)
  await first.later(() => changing.session.push(next))
  assert.deepEqual(revoked, [BLOB], 'the old crop is gone before the new one is drawn')
  assert.deepEqual(changing.asked, ['crop-demo', 'crop-next'])
  assert.equal(first.image()?.getAttribute('src'), other)
  await first.later(() => changing.session.push({ ...fixtures.observing, revision: 3 }))
  assert.deepEqual(revoked, [BLOB, other], 'and the new one when the state moves on')
  assert.equal(first.image(), null)

  revoked.length = 0
  const closing = main(fixtures.confirming_crop, { previews: [BLOB] })
  const second = await mount(closing)

  await second.unmount()
  assert.deepEqual(revoked, [BLOB], 'closing the panel gives it back')
})

test('a preview that arrives after its crop is gone is given back unseen', async () => {
  const side = main(fixtures.confirming_crop)
  const { image, later, container } = await mount(side)

  assert.equal(side.pending.length, 1)
  await later(() => side.session.push({ ...fixtures.observing, revision: 2 }))
  await later(() => side.pending.shift()?.(BLOB))
  assert.deepEqual(revoked, [BLOB])
  assert.equal(image(), null)
  assert.ok(!container.innerHTML.includes(BLOB))
})

test('the address main really gives, on its own protocol, is drawn and can be sent', async () => {
  const side = main(fixtures.confirming_crop, { previews: [CROP] })
  const { image, button, click, later } = await mount(side)

  assert.equal(image()?.getAttribute('src'), CROP)
  await later(() => image()?.dispatchEvent(new dom.Event('load') as unknown as Event))
  assert.equal(button('Send with the crop')?.disabled, false)
  await click(button('Send with the crop'))
  assert.deepEqual(
    side.session.commands.map((c) => 'confirmed' in c && c.confirmed),
    [true],
  )
  assert.deepEqual(revoked, [], 'only a blob holds memory to give back')
})

test('a blob of another origin, or of none, is never drawn', async () => {
  for (const answer of [
    'blob:null/6c8d0b1e-2f3a-4b5c-8d9e-0f1a2b3c4d5e',
    'blob:file:///6c8d0b1e-2f3a-4b5c-8d9e-0f1a2b3c4d5e',
    'blob:https://example.com/6c8d0b1e-2f3a-4b5c-8d9e-0f1a2b3c4d5e',
    `${BLOB}/more`,
    `blob:${ORIGIN}/not-a-uuid`,
  ]) {
    const side = main(fixtures.confirming_crop, { previews: [answer] })
    const { image, button } = await mount(side, { api: side.raw as unknown as Api })

    assert.equal(image(), null, answer)
    assert.equal(button('Send with the crop')?.disabled, true)
  }
})

const atFixture = () => FIXTURE_NOW
const NEXT_CROP = {
  ...fixtures.confirming_crop,
  revision: 2,
  selection: {
    ...(fixtures.confirming_crop as Extract<Snapshot, { state: 'confirming_crop' }>).selection,
    selectionId: 'selection-next',
    cropPreviewRef: 'crop-next',
  },
} as Snapshot

test('a crop discarded with its preview still on the way: the answer is given back unseen', async () => {
  const side = main(fixtures.confirming_crop)
  const { image, button, click, later, container } = await mount(side)

  assert.equal(side.pending.length, 1)
  // Main is slow to say the crop is gone; the card leaves the page at the click all the same.
  side.raw.session.command = () => new Promise(() => null)
  await click(button('Discard'))
  assert.equal(button('Send with the crop'), undefined, 'gone from the page at the click')
  await later(() => side.pending.shift()?.(BLOB))
  assert.deepEqual(revoked, [BLOB], 'the late address is given back on arrival')
  assert.equal(image(), null)
  assert.ok(!container.innerHTML.includes(BLOB))
})

test('the late answer of an earlier crop never replaces nor erases the preview of the next', async () => {
  const side = main(fixtures.confirming_crop)
  const { image, later } = await mount(side)

  // Crop A is asked for and main is slow. Crop B arrives and its preview is drawn.
  await later(() => side.session.push(NEXT_CROP))
  assert.deepEqual(side.asked, ['crop-demo', 'crop-next'])
  await later(() => side.pending[1]?.(BLOB))
  assert.equal(image()?.getAttribute('src'), BLOB)
  // Now A's answer arrives, late.
  await later(() => side.pending[0]?.(OTHER_BLOB))
  assert.equal(image()?.getAttribute('src'), BLOB, 'B is still what is drawn')
  assert.deepEqual(revoked, [OTHER_BLOB], 'only the late address of A is given back')
})

test('main answering for an earlier crop never takes away the preview of the next', async () => {
  const side = main(fixtures.confirming_crop, { previews: [PNG, BLOB] })
  const { image, button, click, later, sent, container } = await mount(side)
  const replies: ((reply: unknown) => void)[] = []

  side.raw.session.command = () => new Promise((resolve) => replies.push(resolve))
  await later(() => image()?.dispatchEvent(new dom.Event('load') as unknown as Event))
  // The person sends crop A; main has not answered when crop B arrives.
  await click(button('Send with the crop'))
  await click(button('Send with the crop'))
  assert.equal(replies.length, 1, 'one crop is answered once, however many clicks')
  await later(() => side.session.push(NEXT_CROP))
  assert.equal(image()?.getAttribute('src'), BLOB)
  // Main's answer for A lands now. B is not A's to drop.
  await later(() => replies[0]?.({ ok: false, error: 'stale_generation' }))
  assert.equal(image()?.getAttribute('src'), BLOB, 'the preview of B stays')
  assert.deepEqual(revoked, [])
  assert.ok(button('Send with the crop'), 'and B is still there to be checked')
  assert.deepEqual(sent, [])
  assert.ok(!container.textContent.includes('The crop was not sent'), 'not said over B')
})

test('the preview hook lets go by name: a discard meant for another crop touches nothing', async () => {
  const { selection } = fixtures.confirming_crop as Extract<Snapshot, { state: 'confirming_crop' }>
  const answers: Record<string, (src: unknown) => void> = {}
  const read = (ref: string) =>
    new Promise<string | null>((resolve) => {
      answers[ref] = resolve as (src: unknown) => void
    })
  const seen: { src: string | null; drop: (id: string) => void }[] = []
  const Probe = ({ of }: { of: typeof selection | null }) => {
    seen.push(useCropPreview(read, of, atFixture))

    return null
  }
  const root = createRoot(dom.document.createElement('div') as unknown as HTMLElement)
  const show = (of: typeof selection | null) =>
    settled(() => root.render(createElement(Probe, { of })))
  const next = { ...selection, selectionId: 'selection-next', cropPreviewRef: 'crop-next' }

  mounted.push(root)
  await show(selection)
  await show(next)
  await settled(() => answers['crop-next']?.(BLOB))
  assert.equal(seen.at(-1)?.src, BLOB)
  // A discard, an expiry or an answer of the first selection arrives now, by its name.
  await settled(() => seen.at(-1)?.drop('selection-demo'))
  await settled(() => answers['crop-demo']?.(OTHER_BLOB))
  assert.equal(seen.at(-1)?.src, BLOB, 'the current preview is untouched')
  assert.deepEqual(revoked, [OTHER_BLOB])
  // By its own name it goes, and a read still out for it no longer counts.
  revoked.length = 0
  await settled(() => seen.at(-1)?.drop('selection-next'))
  assert.equal(seen.at(-1)?.src, null)
  assert.deepEqual(revoked, [BLOB])
  await show({ ...selection, selectionId: 'selection-third', cropPreviewRef: 'crop-third' })
  await settled(() => seen.at(-1)?.drop('selection-third'))
  await settled(() => answers['crop-third']?.(OTHER_BLOB))
  assert.equal(seen.at(-1)?.src, null, 'dropped before its answer: the answer is never drawn')
  assert.deepEqual(revoked, [BLOB, OTHER_BLOB])
})

test('the preview hook gives the address back at 60 s by itself, whoever draws it', async () => {
  jest.useFakeTimers()
  const { selection } = fixtures.confirming_crop as Extract<Snapshot, { state: 'confirming_crop' }>
  const clock = { now: FIXTURE_NOW + 20_000 }
  const seen: (string | null)[] = []
  const read = () => Promise.resolve(BLOB)
  const now = () => clock.now
  const Probe = () => {
    seen.push(useCropPreview(read, selection, now).src)

    return null
  }
  const root = createRoot(dom.document.createElement('div') as unknown as HTMLElement)

  mounted.push(root)
  await settled(() => root.render(createElement(Probe)))
  assert.equal(seen.at(-1), BLOB)
  await settled(() => {
    clock.now += 39_999
    jest.advanceTimersByTime(39_999)
  })
  assert.deepEqual(revoked, [], 'the 60 s count from when the crop was made, not from the mount')
  await settled(() => {
    clock.now += 1
    jest.advanceTimersByTime(1)
  })
  assert.deepEqual(revoked, [BLOB])
  assert.equal(seen.at(-1), null)
})

test('a crop already past its 60 s is never asked for', async () => {
  const side = main(fixtures.confirming_crop, { previews: [BLOB] })

  side.clock.now += CROP_TTL_MS
  const { image } = await mount(side)

  assert.deepEqual(side.asked, [])
  assert.equal(image(), null)
})

type Sent = { command: Record<string, unknown>; answer: (reply: unknown) => void }

/** A main that is slow to answer: every command is kept, and answered when the test says. */
function slowCommands(side: ReturnType<typeof main>): Sent[] {
  const out: Sent[] = []

  side.raw.session.command = (command) =>
    new Promise((resolve) =>
      out.push({
        command: command as unknown as Record<string, unknown>,
        answer: resolve as (reply: unknown) => void,
      }),
    )

  return out
}

const crops = (out: Sent[]) =>
  out.map(({ command }) => [command.type, command.selectionId, command.confirmed])
const LOADED = () => new dom.Event('load') as unknown as Event
const questionOf = (container: HTMLElement) =>
  container.querySelector('input[aria-label="Your question"]') as unknown as HTMLInputElement
const notices = (container: HTMLElement) =>
  [...container.querySelectorAll('[role="alert"]')]
    .map((note) => note.textContent)
    .filter((text) => text.includes('crop was not sent'))

// B5: sending and discarding share one lock, by selection.
test('one crop gets one answer: Send and Discard pressed together tell main once', async () => {
  const orders = [
    ['Send with the crop', 'Discard', true],
    ['Discard', 'Send with the crop', false],
  ] as const

  for (const [first, second, confirmed] of orders) {
    const side = main(fixtures.confirming_crop, { previews: [PNG] })
    const { image, button, later, sent, container } = await mount(side)
    const out = slowCommands(side)

    await later(() => image()?.dispatchEvent(LOADED()))
    const one = button(first)
    const two = button(second)

    assert.ok(one && two)
    // Both clicks land before the page is drawn again, on the very same card.
    await later(() => {
      one.click()
      two.click()
    })
    assert.deepEqual(
      crops(out),
      [['confirmPointingCrop', 'selection-demo', confirmed]],
      `${first}, then ${second}: main hears the first and only the first`,
    )
    assert.equal(button('Send with the crop'), undefined, 'the card left at the click')
    assert.equal(button('Discard'), undefined)
    assert.equal(image(), null)
    await later(() => out[0]?.answer({ ok: false, error: 'stale_generation' }))
    assert.equal(out.length, 1, 'and nothing more after main answers')
    assert.deepEqual(sent, [])
    assert.deepEqual(notices(container), confirmed ? ['The crop was not sent.'] : [])
  }
})

test('a late answer about crop A changes nothing of crop B after B was discarded', async () => {
  const answers = [
    { ok: true, snapshot: fixtures.confirming_crop },
    { ok: false, error: 'stale_generation' },
    null,
  ]
  // With main still showing B as pending, or already past it; with the box empty, or in use.
  const scenes = answers.flatMap((reply) =>
    [false, true].flatMap((past) => ['', 'outro assunto'].map((typed) => ({ reply, past, typed }))),
  )

  for (const { reply, past, typed } of scenes) {
    const side = main(fixtures.confirming_crop, { previews: [PNG, BLOB] })
    const { image, button, click, later, sent, type, container, composer } = await mount(side)
    const out = slowCommands(side)

    await later(() => image()?.dispatchEvent(LOADED()))
    await type(questionOf(container), 'isto é de A')
    await click(button('Send with the crop'))
    // B arrives with A's answer still out, and the person discards B.
    await later(() => side.session.push(NEXT_CROP))
    assert.equal(image()?.getAttribute('src'), BLOB)
    await click(button('Discard'))
    assert.deepEqual(crops(out), [
      ['confirmPointingCrop', 'selection-demo', true],
      ['confirmPointingCrop', 'selection-next', false],
    ])
    assert.deepEqual(revoked, [BLOB])
    assert.deepEqual(side.asked, ['crop-demo', 'crop-next'])
    if (past) await later(() => side.session.push({ ...fixtures.observing, revision: 3 }))
    if (typed) await type(composer(), typed)
    // Now main answers about A.
    await later(() =>
      reply ? out[0]?.answer(reply) : out[0]?.answer(Promise.reject(new Error('transport'))),
    )
    assert.equal(button('Send with the crop'), undefined, 'B does not come back')
    assert.equal(button('Discard'), undefined)
    assert.equal(image(), null)
    assert.deepEqual(side.asked, ['crop-demo', 'crop-next'], 'and its preview is not asked again')
    assert.deepEqual(revoked, [BLOB])
    assert.equal(out.length, 2, 'main is told nothing more')
    assert.equal(composer().value, typed, 'the box is not written in')
    if (reply?.ok) {
      assert.deepEqual(sent, ['isto é de A'], 'the question of A goes with the crop main sent')
      assert.deepEqual(notices(container), [])
    } else {
      assert.deepEqual(sent, [], 'no words go as if the crop had gone')
      // Said, since it is true, and without promising a question that was not put back.
      assert.deepEqual(notices(container), ['The crop was not sent.'])
    }
    revoked.length = 0
  }
})

test('a late refusal about crop A leaves B on the page as it was: card, preview and what is typed', async () => {
  const side = main(fixtures.confirming_crop, { previews: [PNG, BLOB] })
  const { image, button, click, later, sent, type, container, composer } = await mount(side)
  const out = slowCommands(side)

  await later(() => image()?.dispatchEvent(LOADED()))
  await type(questionOf(container), 'isto é de A')
  await click(button('Send with the crop'))
  await later(() => side.session.push(NEXT_CROP))
  await later(() => image()?.dispatchEvent(LOADED()))
  await type(questionOf(container), 'isto é de B')
  await later(() => out[0]?.answer({ ok: false, error: 'stale_generation' }))
  assert.equal(image()?.getAttribute('src'), BLOB)
  assert.equal(questionOf(container).value, 'isto é de B')
  assert.equal(button('Send with the crop')?.disabled, false)
  assert.equal(composer().value, '', 'the words of A are not put in the box under B')
  assert.deepEqual(notices(container), [], 'and nothing is said over B')
  assert.deepEqual(side.asked, ['crop-demo', 'crop-next'])
  assert.deepEqual(revoked, [])
  // B is still its own to decide, once.
  await click(button('Send with the crop'))
  assert.deepEqual(crops(out), [
    ['confirmPointingCrop', 'selection-demo', true],
    ['confirmPointingCrop', 'selection-next', true],
  ])
  await later(() => out[1]?.answer({ ok: true, snapshot: NEXT_CROP }))
  assert.deepEqual(sent, ['isto é de B'])
})

test('closing one crop never reopens another: each stays closed by its own name', async () => {
  const side = main(fixtures.confirming_crop, { previews: [PNG, BLOB] })
  const { button, click, later } = await mount(side)
  const out = slowCommands(side)

  await click(button('Discard'))
  await later(() => side.session.push(NEXT_CROP))
  await click(button('Discard'))
  // Main, late, shows A again as pending: it was already decided here.
  await later(() => side.session.push({ ...fixtures.confirming_crop, revision: 3 } as Snapshot))
  assert.equal(button('Discard'), undefined)
  await later(() => side.session.push({ ...NEXT_CROP, revision: 4 } as Snapshot))
  assert.equal(button('Discard'), undefined)
  assert.deepEqual(side.asked, ['crop-demo', 'crop-next'])
  assert.equal(out.length, 2)
})

// The Desktop runs under StrictMode, where React mounts, unmounts and mounts every effect.
test('under StrictMode the panel works as without it: one start, one crop answer, the keyboard', async () => {
  const starting = main(null)

  await mount(starting, { strict: true, autoStart: true })
  assert.deepEqual(commandsOf(starting), ['start'])
  // Each rehearsed effect reads once more; main gives the same address both times.
  const side = main(fixtures.confirming_crop, { previews: [CROP, CROP] })
  const { image, button, click, later, sent, type, container } = await mount(side, {
    strict: true,
  })

  assert.equal(image()?.getAttribute('src'), CROP)
  await later(() => image()?.dispatchEvent(LOADED()))
  await later(() => side.ask('composer'))
  assert.equal(dom.document.activeElement, questionOf(container))
  await type(questionOf(container), 'e isto?')
  await click(button('Send with the crop'))
  assert.deepEqual(commandsOf(side), ['confirmPointingCrop'])
  assert.deepEqual(sent, ['e isto?'])
  const approving = main(fixtures.awaiting_approval)
  const view = await mount(approving, { strict: true })
  const card = () => view.container.querySelector('[role="group"][tabindex="0"]')

  await view.later(() => approving.ask('approval'))
  assert.equal(dom.document.activeElement, card())
  approving.clock.now += APPROVAL_FOCUS_GUARD_MS
  await view.key(card(), 'Enter')
  assert.deepEqual(commandsOf(approving), ['respondApproval'])
  assert.equal(approving.focus.size, 1, 'one listener, not one per rehearsal')
})

test('a crop main refuses to send is said, and the question stays in the box', async () => {
  const side = main(fixtures.confirming_crop, { previews: [PNG] })
  const { image, button, click, later, sent, type, container, composer } = await mount(side)
  // The renderer's clock is behind main's: the click looks in time here and is late there.
  const late = { now: FIXTURE_NOW + CROP_TTL_MS }
  const real = side.raw.session.command.bind(side.raw.session)

  side.raw.session.command = (command) => {
    side.clock.now = late.now

    return real(command).finally(() => {
      side.clock.now = FIXTURE_NOW
    })
  }
  await later(() => image()?.dispatchEvent(new dom.Event('load') as unknown as Event))
  await type(
    container.querySelector('input[aria-label="Your question"]') as unknown as HTMLInputElement,
    'ainda dá tempo?',
  )
  await click(button('Send with the crop'))
  assert.deepEqual(sent, [], 'the words are not sent as if the crop had gone with them')
  assert.equal(composer().value, 'ainda dá tempo?')
  assert.deepEqual(notices(container), [
    'The crop was not sent. Your question is in the box below.',
  ])
  // Once the box holds something else, the notice no longer says the question is there.
  await type(composer(), 'mudei de ideia')
  assert.deepEqual(notices(container), ['The crop was not sent.'])
})

test('a refused crop whose question did not fit in the box is not said to be there', async () => {
  const side = main(fixtures.confirming_crop, { previews: [PNG] })
  const { image, button, click, later, sent, type, container, composer } = await mount(side)
  const out = slowCommands(side)

  await later(() => image()?.dispatchEvent(LOADED()))
  await type(composer(), 'já estava escrevendo')
  await type(questionOf(container), 'e este recorte?')
  await click(button('Send with the crop'))
  await later(() => out[0]?.answer({ ok: false, error: 'stale_generation' }))
  assert.equal(composer().value, 'já estava escrevendo', 'what was typed is never written over')
  assert.deepEqual(notices(container), ['The crop was not sent.'])
  assert.deepEqual(sent, [])
})

// IPC v2: only main says when a pause can be resumed.
test('Resume turns on when main says canResume, and is never pressed for the person', async () => {
  const side = main(fixtures.secure_input)
  const { button, click, later, state, container } = await mount(side)

  assert.equal(button('Resume')?.disabled, true)
  assert.match(container.textContent, /Leave the password field to resume\./)
  await click(button('Resume'))
  assert.deepEqual(commandsOf(side), [], 'a blocked Resume sends nothing')
  await later(() => side.session.push({ ...fixtures.secure_input, revision: 2, canResume: true }))
  assert.equal(button('Resume')?.disabled, false)
  assert.equal(state(), 'paused_human', 'still paused: nothing resumed on its own')
  assert.deepEqual(commandsOf(side), [])
  // And off again if main takes it back.
  await later(() => side.session.push({ ...fixtures.secure_input, revision: 3, canResume: false }))
  assert.equal(button('Resume')?.disabled, true)
  await later(() => side.session.push({ ...fixtures.secure_input, revision: 4, canResume: true }))
  await click(button('Resume'))
  assert.deepEqual(commandsOf(side), ['resume'])
})

test('a pause from an older main, with no canResume, shows with Resume off', async () => {
  const { canResume: _said, ...silent } = fixtures.paused_mouse as Extract<
    Snapshot,
    { state: 'paused_human' }
  >
  const side = main(null)

  side.raw.session.getSnapshot = () => Promise.resolve(silent as never)
  const { button, state } = await mount(side)

  assert.equal(state(), 'paused_human')
  assert.equal(button('Resume')?.disabled, true)
})

/** The app's dictation, as far as the panel knows it, with every call recorded. */
function dictation(opens: boolean) {
  const calls: string[] = []
  const hook: { text?: (text: string, options: { send: boolean }) => void } = {}
  const useDictation = ({
    onText,
  }: Parameters<NonNullable<Props['useDictation']>>[0]): Dictation => {
    const [kind, setKind] = useState<Dictation['phase']['kind']>('idle')

    Reflect.set(hook, 'text', onText)

    return {
      available: true,
      phase: { kind },
      start: () => {
        calls.push('start')
        if (opens) setKind('recording')
      },
      stop: () => {
        calls.push('stop')
        setKind('transcribing')
      },
      cancel: () => {
        calls.push('cancel')
        setKind('idle')
      },
    }
  }

  return { calls, hook, useDictation }
}

test('push to talk: a hold is one take, and what was said only fills the box', async () => {
  const side = main(fixtures.observing)
  const voice = dictation(true)
  const { button, pointer, later, composer, sent } = await mount(side, {
    useDictation: voice.useDictation,
  })
  const mic = button('Hold to talk')

  assert.equal(mic?.getAttribute('aria-disabled'), 'false')
  await pointer(mic, 'pointerdown')
  assert.equal(mic?.getAttribute('aria-pressed'), 'true')
  side.clock.now += 900
  await pointer(mic, 'pointerup')
  assert.deepEqual(voice.calls, ['start', 'stop'])
  await later(() => voice.hook.text?.('  clique em salvar  ', { send: true }))
  assert.equal(composer().value, 'clique em salvar')
  await later(() => voice.hook.text?.('e depois feche', { send: false }))
  assert.equal(composer().value, 'clique em salvar e depois feche')
  assert.deepEqual(sent, [], 'nothing is sent before the person checks it')
  assert.deepEqual(commandsOf(side), [])
})

test('a hold released before the microphone opened is cancelled, so it cannot open later', async () => {
  const side = main(fixtures.observing)
  const voice = dictation(false)
  const { button, pointer } = await mount(side, { useDictation: voice.useDictation })

  await pointer(button('Hold to talk'), 'pointerdown')
  side.clock.now += 900
  await pointer(button('Hold to talk'), 'pointerup')
  assert.deepEqual(voice.calls, ['start', 'cancel'])
})

test('a hold ends once, discarded, when the state changes, focus leaves or the panel closes', async () => {
  const endings: Record<
    string,
    (view: Awaited<ReturnType<typeof mount>>, side: ReturnType<typeof main>) => unknown
  > = {
    'the state changes': (view, side) =>
      view.later(() => side.session.push({ ...fixtures.awaiting_approval, revision: 2 })),
    'the generation changes': (view, side) =>
      view.later(() => side.session.push({ ...fixtures.observing, generation: 4 })),
    'another session takes over': (view, side) =>
      view.later(() => side.session.push({ ...fixtures.observing, sessionId: 'session-other' })),
    'the window loses focus': (view) => view.later(() => dom.dispatchEvent(new dom.Event('blur'))),
    'focus leaves the button': (view) => view.later(() => view.button('Hold to talk')?.blur()),
    'the panel closes': (view) => view.unmount(),
  }

  for (const [name, end] of Object.entries(endings)) {
    const side = main(fixtures.observing)
    const voice = dictation(true)
    const view = await mount(side, { useDictation: voice.useDictation })
    const mic = view.button('Hold to talk')

    await view.later(() => mic?.focus())
    await view.pointer(mic, 'pointerdown')
    side.clock.now += 900
    await end(view, side)
    assert.deepEqual(voice.calls, ['start', 'cancel'], name)
    // Letting go afterwards, or anything else, finds nothing left to end.
    await view.pointer(mic, 'pointerup')
    await view.later(() => dom.dispatchEvent(new dom.Event('blur')))
    assert.deepEqual(voice.calls, ['start', 'cancel'], `${name}: ended once`)
  }
})

test('a later revision of the same state does not cut a take short', async () => {
  const side = main(fixtures.observing)
  const voice = dictation(true)
  const { button, pointer, later } = await mount(side, { useDictation: voice.useDictation })

  await pointer(button('Hold to talk'), 'pointerdown')
  await later(() => side.session.push({ ...fixtures.observing, revision: 2 }))
  side.clock.now += 900
  await pointer(button('Hold to talk'), 'pointerup')
  assert.deepEqual(voice.calls, ['start', 'stop'])
})

test('with no dictation given the microphone is off and says where to turn it on', async () => {
  const { button, pointer } = await mount(main(fixtures.observing))
  const mic = button('Hold to talk')

  assert.equal(mic?.getAttribute('aria-disabled'), 'true')
  assert.equal(mic?.getAttribute('title'), 'Turn voice on in Settings › Voice')
  await pointer(mic, 'pointerdown')
  assert.equal(mic?.getAttribute('aria-pressed'), 'false')
})

const ACTING = [
  ['background', 'Background', 'Turn Background on'],
  ['act', 'Act', 'Turn Act on'],
] as const

for (const [mode, label, accept] of ACTING) {
  const radio = (view: Awaited<ReturnType<typeof mount>>) =>
    view.all('[role="radio"]').find((r) => r.textContent === label)
  const off = (view: Awaited<ReturnType<typeof mount>>) =>
    radio(view)?.getAttribute('aria-disabled') === 'true'

  test(`${label} is offered only when main says Settings allows it, and not while that is unknown`, async () => {
    assert.equal(off(await mount(main(fixtures.idle))), true)
    // Main has not answered yet: not knowing is not permission.
    const waiting = main(fixtures.idle, { settings: { allowAct: true } })

    waiting.raw.settings.load = () => new Promise(() => null)
    assert.equal(off(await mount(waiting)), true)
    const failing = main(fixtures.idle, { settings: { allowAct: true } })

    failing.raw.settings.load = () => Promise.reject(new Error('gone'))
    assert.equal(off(await mount(failing)), true)
    const allowed = main(fixtures.idle, { settings: { allowAct: true } })
    const on = await mount(allowed)

    assert.equal(off(on), false)
    await on.click(radio(on) as unknown as HTMLElement)
    assert.deepEqual(commandsOf(allowed), [], `the first time, ${label} asks before it turns on`)
    await on.click(on.button(accept))
    assert.deepEqual(allowed.session.commands, [
      { sessionId: fixtures.idle.sessionId, generation: 3, type: 'setMode', mode },
    ])
    assert.equal(radio(on)?.getAttribute('aria-checked'), 'true', 'lit only once main said so')
  })

  test(`${label} goes off the moment the settings are read again, until main says it is still allowed`, async () => {
    const side = main(fixtures.idle, { settings: { allowAct: true } })
    const view = await mount(side)
    const answers: ((allowAct: unknown) => void)[] = []
    const state = await side.settings.load()

    assert.equal(off(view), false)
    side.raw.settings.load = () =>
      new Promise((resolve, reject) =>
        answers.push((allowAct) =>
          allowAct instanceof Error ? reject(allowAct) : resolve({ ...state, allowAct }),
        ),
      )
    // The first-time question is open when the panel is focused and the settings are read again.
    await view.click(radio(view) as unknown as HTMLElement)
    assert.ok(view.button(accept))
    await view.later(() => side.ask('composer'))
    assert.equal(answers.length, 1, 'a focus request reads the settings again')
    assert.equal(off(view), true, 'off at once, with main yet to answer')
    assert.equal(view.button(accept), undefined, 'and the open question is cancelled')
    await view.later(() => answers[0]?.(true))
    assert.equal(off(view), false, 'on again only when main said so')
    assert.equal(view.button(accept), undefined, 'the cancelled question does not come back')
    // Two reads in a row: the answer of the older one is not the answer in course.
    await view.later(() => side.ask('composer'))
    await view.later(() => side.ask('composer'))
    await view.later(() => answers[1]?.(true))
    assert.equal(off(view), true, 'an answer to an older read allows nothing')
    await view.later(() => answers[2]?.(false))
    assert.equal(off(view), true, 'main says Settings no longer allows it')
    await view.click(radio(view) as unknown as HTMLElement)
    assert.deepEqual(commandsOf(side), [], `and ${label} cannot be asked for`)
    await view.later(() => side.ask('composer'))
    await view.later(() => answers[3]?.('yes'))
    assert.equal(off(view), true, 'only a true is a yes')
    await view.later(() => side.ask('composer'))
    await view.later(() => answers[4]?.(true))
    assert.equal(off(view), false)
    await view.later(() => side.ask('composer'))
    await view.later(() => answers[5]?.(new Error('gone')))
    assert.equal(off(view), true, 'a read that fails allows nothing')
  })
}

test('each mode that acts is accepted once per window, and one never stands for the other', async () => {
  const side = main(fixtures.idle, { settings: { allowAct: true } })
  const view = await mount(side)
  const radio = (label: string) =>
    view.all('[role="radio"]').find((r) => r.textContent === label) as unknown as HTMLElement
  const modes = () => side.session.commands.map((c) => (c.type === 'setMode' ? c.mode : c.type))

  await view.click(radio('Background'))
  await view.click(view.button('Turn Background on'))
  assert.deepEqual(modes(), ['background'])
  // Background was accepted; Act was not.
  await view.click(radio('Act'))
  assert.deepEqual(modes(), ['background'], 'Act still asks')
  assert.ok(view.button('Turn Act on'))
  assert.equal(view.button('Turn Background on'), undefined)
  await view.click(view.button('Turn Act on'))
  assert.deepEqual(modes(), ['background', 'act'])
  // Both accepted in this window: from here each turns on at the click, and Show me always did.
  await view.click(radio('Show me'))
  await view.click(radio('Background'))
  await view.click(radio('Act'))
  assert.deepEqual(modes(), ['background', 'act', 'show', 'background', 'act'])
  assert.equal(view.container.querySelector('[data-mode-question]'), null)
  // Another window starts over: nothing was accepted there.
  const other = await mount(side)
  const there = other.all('[role="radio"]').find((r) => r.textContent === 'Show me')

  await other.click(there as unknown as HTMLElement)
  await other.click(
    other
      .all('[role="radio"]')
      .find((r) => r.textContent === 'Background') as unknown as HTMLElement,
  )
  assert.ok(other.button('Turn Background on'))
})

test('under StrictMode Background is asked once, turns on once and shows what main checked', async () => {
  const side = main(fixtures.idle, { settings: { allowAct: true } })
  const view = await mount(side, { strict: true })
  const radio = () => view.all('[role="radio"]').find((r) => r.textContent === 'Background')

  await view.click(radio() as unknown as HTMLElement)
  assert.equal(view.all('[data-mode-question]').length, 1)
  await view.click(view.button('Turn Background on'))
  assert.deepEqual(side.session.commands, [
    { sessionId: fixtures.idle.sessionId, generation: 3, type: 'setMode', mode: 'background' },
  ])
  assert.equal(radio()?.getAttribute('aria-checked'), 'true')
  assert.equal(view.container.querySelector('[data-evidence]'), null, 'nothing was done yet')
  const checked = main(v12.background_verified, { settings: { allowAct: true } })
  const after = await mount(checked, { strict: true })

  assert.equal(after.all('[data-evidence="checked"]').length, 1)
  assert.match(after.container.textContent, /Checked: the state changed\./)
  assert.deepEqual(commandsOf(checked), [], 'showing a result asks nothing of main')
})

test('the notices lead somewhere: Settings at the right part, and Try again asks main', async () => {
  const jev = await mount(main(fixtures.byok_unavailable))

  await jev.click(jev.button('Test the key'))
  await jev.click(jev.button('Open Settings'))
  assert.deepEqual(jev.events, [
    ['settings', 'jev'],
    ['settings', 'jev'],
  ])
  const apps = await mount(main(fixtures.error_403))

  await apps.click(apps.button('See protected apps'))
  assert.deepEqual(apps.events, [['settings', 'protectedApps']])
  const failed = main(fixtures.comm_error)
  const again = await mount(failed)

  await again.click(again.button('Try again'))
  assert.deepEqual(commandsOf(failed), ['resume'], 'a click, sent to main, which decides')
})

test('the panel follows the system theme, a fixed one, or leaves the document alone', async () => {
  const html = dom.document.documentElement
  const media = { matches: true, listeners: new Set<() => void>() }
  const real = dom.matchMedia

  dom.matchMedia = ((query: string) => ({
    get matches() {
      return query.includes('light') && media.matches
    },
    addEventListener: (_: string, listener: () => void) => media.listeners.add(listener),
    removeEventListener: (_: string, listener: () => void) => media.listeners.delete(listener),
  })) as never
  try {
    const system = await mount(main(fixtures.idle))
    const root = () => system.container.querySelector('[data-skyberga-hud]')

    assert.equal(html.classList.contains('light'), true)
    assert.equal(root()?.getAttribute('data-theme'), 'light')
    // macOS changes appearance with the panel open.
    await system.later(() => {
      media.matches = false
      media.listeners.forEach((listener) => listener())
    })
    assert.equal(html.classList.contains('light'), false)
    assert.equal(root()?.getAttribute('data-theme'), 'dark')
    await system.unmount()
    assert.equal(media.listeners.size, 0)

    media.matches = true
    const dark = await mount(main(fixtures.idle), { theme: 'dark' })

    assert.equal(html.classList.contains('light'), false)
    await dark.unmount()
    html.classList.add('light')
    const inherit = await mount(main(fixtures.idle), { theme: 'inherit' })

    assert.equal(html.classList.contains('light'), true, 'left as the app set it')
    assert.equal(
      inherit.container.querySelector('[data-skyberga-hud]')?.hasAttribute('data-theme'),
      false,
    )
  } finally {
    Reflect.set(dom, 'matchMedia', real)
  }
})

test('nothing moves without a reduced-motion twin, and nothing is wider than its window', async () => {
  for (const name of Object.keys(fixtures) as (keyof typeof fixtures)[]) {
    const { container, all } = await mount(main(fixtures[name], { previews: [PNG] }))
    const root = container.querySelector('[data-skyberga-hud]')

    for (const element of all('[class*="animate-"]')) {
      const classes = element.getAttribute('class') ?? ''

      if (/(^|\s)animate-/.test(classes))
        assert.match(classes, /motion-reduce:animate-none/, `${name}: ${classes}`)
    }
    // The window is a fixed number of points at any scale: the content shrinks to it.
    assert.match(root?.className ?? '', /\bw-full\b.*\bmax-w-\[444px\]/)
    assert.match(
      root?.className ?? '',
      /\bmax-h-screen\b.*\boverflow-y-auto\b.*\boverflow-x-hidden\b/,
    )
    // The panel and the crop card share the window's width: one edge, not two.
    assert.match(container.querySelector('section[role="region"]')?.className ?? '', /^w-full /)
    for (const panel of all('section'))
      assert.match(panel.className, /\bmax-w-full\b/, `${name}: a panel has a fixed width`)
    assert.equal(all('[class*="w-screen"]').length, 0)
  }
})

test('the size the panel needs is told to the host, and again when it changes', async () => {
  const sizes: { width: number; height: number }[] = []
  const observers: { run: () => void; live: boolean }[] = []
  const box = { width: 391.2, height: 180.4 }
  const real = Reflect.get(globalThis, 'ResizeObserver') as unknown
  const realRect = dom.HTMLElement.prototype.getBoundingClientRect

  dom.HTMLElement.prototype.getBoundingClientRect = (() => box) as never
  Reflect.set(
    globalThis,
    'ResizeObserver',
    class {
      private readonly entry: { run: () => void; live: boolean }
      constructor(run: () => void) {
        this.entry = { run, live: true }
        observers.push(this.entry)
      }
      observe() {
        return null
      }
      disconnect() {
        this.entry.live = false
      }
    },
  )
  try {
    const view = await mount(main(fixtures.observing), {
      onContentSize: (size) => sizes.push(size),
    })

    assert.deepEqual(sizes, [{ width: 392, height: 181 }], 'whole points, never cut short')
    box.height = 402
    await view.later(() => observers.at(-1)?.run())
    assert.deepEqual(sizes.at(-1), { width: 392, height: 402 })
    await view.unmount()
    assert.equal(observers.at(-1)?.live, false)
  } finally {
    Reflect.set(globalThis, 'ResizeObserver', real)
    Reflect.set(dom.HTMLElement.prototype, 'getBoundingClientRect', realRect)
  }
})
