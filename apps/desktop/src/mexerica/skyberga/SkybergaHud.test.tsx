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

const { SkybergaHud, SkybergaHudView } = await import('./SkybergaHud')
const { createMemoryBridge } = await import('./memory-bridge.ts')
const { busySessionReply, skybergaFixtures, v12Fixtures, FIXTURE_NOW } =
  await import('../../../../../packages/skyberga/src/fixtures.ts')
const { ACTION_VIAS, OBSERVED_SUMMARIES } =
  await import('../../../../../packages/skyberga/src/v1.3.ts')
const { createRoot } = await import('react-dom/client')

type Props = Parameters<typeof SkybergaHudView>[0]
type Name = keyof typeof skybergaFixtures
type Snapshot = NonNullable<Props['snapshot']>

const fixtures = skybergaFixtures as Record<Name, NonNullable<Props['snapshot']>>
const names = Object.keys(fixtures) as Name[]
const mounted: { unmount: () => void }[] = []

afterEach(async () => {
  jest.useRealTimers()
  for (const root of mounted.splice(0)) await act(() => root.unmount())
  dom.document.body.innerHTML = ''
})

const noop = () => null
/** Lets the promises already in flight (a first read, a command's reply) settle. */
const settle = async () => {
  for (let turn = 0; turn < 5; turn++) await Promise.resolve()
}

async function render(node: ReturnType<typeof createElement>) {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  mounted.push(root)
  await act(async () => {
    root.render(node)
    await settle()
  })
  const all = (selector: string) => [...container.querySelectorAll(selector)]
  // A key cap that waits for the focus holds its place, and nobody reads it.
  const words = (b: ReturnType<typeof all>[number]) =>
    [...b.childNodes]
      .filter((node) => !(node as unknown as Element).classList?.contains('invisible'))
      .map((node) => node.textContent)
      .join('')
      .trim()
  const button = (name: string) =>
    all('button').find(
      (b) => words(b) === name || b.getAttribute('aria-label') === name,
    ) as unknown as HTMLButtonElement | undefined
  const radio = (name: string) =>
    all('[role="radio"]').find((r) => r.textContent === name) as unknown as HTMLElement
  // Async, so a command's reply lands inside the same act.
  const click = (element: HTMLElement | undefined) =>
    act(async () => {
      element?.click()
      await settle()
    })

  /** The same tree with other props, as when the host re-renders. */
  const rerender = (next: ReturnType<typeof createElement>) =>
    act(async () => {
      root.render(next)
      await settle()
    })
  const unmount = () => {
    mounted.splice(mounted.indexOf(root), 1)

    return act(() => root.unmount())
  }

  return { container, all, button, radio, click, rerender, unmount }
}

/** The panel on one snapshot, with every callback recorded. */
async function mount(snapshot: Props['snapshot'], extra: Partial<Props> = {}) {
  const calls: unknown[][] = []
  const log =
    (name: string) =>
    (...args: unknown[]) =>
      calls.push([name, ...args])
  const props: Props = {
    snapshot,
    now: () => FIXTURE_NOW,
    autoCloseMs: 0,
    onStop: log('stop'),
    onClose: log('close'),
    onResume: log('resume'),
    onModeChange: log('mode'),
    onApproval: log('approval'),
    onSend: log('send'),
    onAction: log('action'),
    onAcknowledged: log('acknowledged'),
    ...extra,
  }
  const view = await render(createElement(SkybergaHudView, props))
  const update = (changed: Partial<Props>) =>
    view.rerender(createElement(SkybergaHudView, Object.assign(props, changed)))

  return { ...view, calls, update }
}

const type = (input: HTMLInputElement, text: string) =>
  act(() => {
    Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')?.set?.call(input, text)
    input.dispatchEvent(new dom.Event('input', { bubbles: true }) as unknown as Event)
  })
const key = (on: Element, name: string, init: Record<string, unknown> = {}) =>
  act(() => {
    on.dispatchEvent(
      new dom.KeyboardEvent('keydown', {
        key: name,
        bubbles: true,
        cancelable: true,
        ...init,
      }) as unknown as Event,
    )
  })

test('there are 26 canonical fixtures', () => {
  assert.equal(names.length, 26)
})

for (const name of names) {
  test(`${name}: renders with its roles, names and controls`, async () => {
    const snapshot = fixtures[name]
    const { container, all, button, radio } = await mount(snapshot)
    const region = container.querySelector('[role="region"]')
    const stopped = snapshot.state === 'stopped'

    // The panel itself.
    assert.equal(region?.getAttribute('aria-label'), 'Skyberga')
    assert.equal(region?.getAttribute('data-state'), snapshot.state)
    assert.match(region?.className ?? '', /w-\[392px\].*bg-surface-sheet/)
    // Title and subtitle are announced politely; the state is never colour alone.
    const status = container.querySelector('header [role="status"]')

    assert.equal(status?.getAttribute('aria-live'), 'polite')
    assert.ok((status?.querySelector('p')?.textContent ?? '').length > 3)
    assert.match(container.querySelector('header img')?.getAttribute('src') ?? '', /\/berga\//)
    // Stop is in the header of every live session; an ended one has only Close.
    assert.equal(Boolean(button('Stop')), !stopped)
    assert.equal(Boolean(button('Close')), stopped)
    assert.equal(container.querySelector('header button'), button(stopped ? 'Close' : 'Stop'))
    // The mode is a radio group that shows the session's mode and nothing else.
    assert.equal(container.querySelector('[role="radiogroup"]')?.getAttribute('aria-label'), 'Mode')
    assert.equal(radio('Show me').getAttribute('aria-checked'), String(snapshot.mode === 'show'))
    assert.equal(radio('Background').getAttribute('aria-checked'), 'false')
    assert.equal(radio('Act').getAttribute('aria-checked'), String(snapshot.mode === 'act'))
    assert.equal(all('[role="radio"]').length, 3, 'three modes, always the same three')
    // Where quick decisions come from is always in sight and named.
    const chip = container.querySelector('[aria-label^="Jev source: "]')
    const cloud = snapshot.jevSource === 'cloud'
    const source = cloud ? 'Mexerica Cloud' : 'TypeSafe key'

    // Named in full for a screen reader, and by its short name where there is little room.
    assert.match(chip?.getAttribute('aria-label') ?? '', new RegExp(source))
    const short = cloud ? source : 'TypeSafe'

    assert.equal(chip?.textContent, snapshot.decision.consent ? short : 'Only on this Mac')
    // Microphone, composer and send.
    assert.equal(button('Hold to talk')?.getAttribute('aria-pressed'), 'false')
    assert.ok(container.querySelector('input[aria-label="Message to Skyberga"]'))
    assert.ok(button('Send'))
    // Every control has a name, every image an alt, and nothing is focused on arrival.
    for (const b of all('button'))
      assert.ok((b.textContent.trim() || b.getAttribute('aria-label')) ?? '', b.outerHTML)
    for (const img of all('img')) assert.ok(img.hasAttribute('alt'))
    assert.equal(dom.document.activeElement, dom.document.body)
    assert.doesNotMatch(container.textContent, /\{\w+\}|undefined|null|\[object/)
    // Pauses, errors, approvals and unsure outcomes are alerts; calm states have none.
    const alerting =
      ['paused_human', 'error', 'awaiting_approval'].includes(snapshot.state) ||
      name === 'stopped_uncertain'

    assert.equal(all('[role="alert"]').length > 0, alerting)
  })
}

test('Resume is in every pause and in no other state', async () => {
  for (const name of names) {
    const { button } = await mount(fixtures[name])

    assert.equal(Boolean(button('Resume')), fixtures[name].state === 'paused_human', name)
  }
})

test('Resume stays disabled, in sight, while the cause of the pause remains', async () => {
  for (const [name, note] of [
    ['secure_input', 'Leave the password field to resume.'],
    ['tap_lost', 'Resume comes back when the signal does.'],
    ['tunnel_lost', 'Resume comes back when the connection does.'],
  ] as const) {
    const { container, button, click, calls } = await mount(fixtures[name])

    assert.equal(button('Resume')?.disabled, true, name)
    assert.match(container.querySelector('[role="alert"]')?.textContent ?? '', new RegExp(note))
    await click(button('Resume'))
    assert.deepEqual(calls, [], `${name}: a disabled Resume does nothing`)
    // Still a way out: the session can be ended.
    await click(button('End session'))
    assert.deepEqual(calls, [['stop']])
  }
})

test('Resume comes back only when the host says the cause is gone, and only by a click', async () => {
  const { button, click, calls, update } = await mount(fixtures.secure_input)
  const ready = { ...skybergaFixtures.secure_input, revision: 2, canResume: true }

  await update({ snapshot: ready })

  assert.equal(button('Resume')?.disabled, false)
  assert.deepEqual(calls, [], 'the panel never resumes on its own')
  await click(button('Resume'))
  assert.deepEqual(calls, [['resume']])
})

test('an ordinary pause resumes by one click, and shows it is resuming', async () => {
  for (const name of [
    'paused_human',
    'paused_mouse',
    'paused_keyboard',
    'paused_pointing',
  ] as const) {
    const { button, click, calls } = await mount(fixtures[name])

    assert.equal(button('Resume')?.disabled, false, name)
    await click(button('Resume'))
    assert.deepEqual(calls, [['resume']])
  }
  const { button } = await mount(fixtures.paused_mouse, { resuming: true })

  assert.equal(button('Resuming…')?.disabled, true)
})

test('Stop stops with one click in every live state; Close closes an ended one', async () => {
  for (const name of names) {
    const { button, click, calls } = await mount(fixtures[name])
    const stopped = fixtures[name].state === 'stopped'

    await click(button(stopped ? 'Close' : 'Stop'))
    assert.deepEqual(calls, [[stopped ? 'close' : 'stop']], name)
  }
})

test('Enter in the composer sends the message and never answers a pending approval', async () => {
  const { container, button, calls } = await mount(fixtures.awaiting_approval)
  const input = container.querySelector('input[type="text"]') as unknown as HTMLInputElement

  assert.ok(button('Approve once'), 'an approval is pending')
  await act(() => input.focus())
  await key(input, 'Enter')
  assert.deepEqual(calls, [], 'an empty Enter does nothing at all')
  await type(input, 'espera um pouco')
  await key(input, 'Enter', { repeat: true })
  assert.deepEqual(calls, [], 'a held Enter does not send')
  await key(input, 'Enter')
  assert.deepEqual(calls, [['send', 'espera um pouco']])
  assert.equal(input.value, '')
  assert.ok(button('Approve once'), 'the approval is still waiting for its own answer')
})

test('the approval card answers with its own ticket, from the panel', async () => {
  const { container, button, click, calls } = await mount(fixtures.awaiting_approval)

  assert.equal(
    container.querySelector('[role="group"]')?.getAttribute('aria-label'),
    'Approval request: click “Enviar”, in Safari',
  )
  await click(button('Decline'))
  assert.deepEqual(calls, [['approval', 'deny', 'ticket-demo']])
})

test('every session shows Show me first; Act asks once before it turns on', async () => {
  const { container, radio, button, click, calls } = await mount(fixtures.idle)

  assert.equal(radio('Show me').getAttribute('aria-checked'), 'true')
  assert.match(radio('Show me').className, /bg-state-selected/)
  await click(radio('Act'))
  assert.deepEqual(calls, [], 'no mode change before the person accepts')
  assert.match(container.textContent, /moves the mouse and types for you/)
  await click(button('Not now'))
  assert.deepEqual(calls, [])
  await click(radio('Act'))
  await click(button('Turn Act on'))
  assert.deepEqual(calls, [
    ['acknowledged', 'act'],
    ['mode', 'act'],
  ])
})

test('Act is filled when on, and going back to Show me is immediate', async () => {
  const { radio, click, calls } = await mount(fixtures.acting)

  assert.match(radio('Act').className, /bg-action-primary text-inverse/)
  assert.doesNotMatch(radio('Show me').className, /bg-state-selected/)
  await click(radio('Show me'))
  assert.deepEqual(calls, [['mode', 'show']])
})

test('Act is off, with the reason, when Settings does not allow it', async () => {
  const { radio, click, calls } = await mount(fixtures.idle, {
    actAllowed: false,
    acknowledged: ['background', 'act'],
  })

  assert.equal(radio('Act').getAttribute('aria-disabled'), 'true')
  assert.equal(radio('Act').getAttribute('title'), 'Turn it on in Settings › Skyberga')
  await click(radio('Act'))
  assert.deepEqual(calls, [])
})

// Regression (B.1 item 3): the open Act question survived Settings taking Act away.
test('the Act question is cancelled when Settings takes Act away, and does not come back', async () => {
  const { container, radio, button, click, calls, update } = await mount(fixtures.idle)
  const asking = () => Boolean(container.querySelector('[role="group"][aria-label="Turn Act on"]'))

  await click(radio('Act'))
  assert.equal(asking(), true)
  const accept = button('Turn Act on')

  await update({ actAllowed: false })
  assert.equal(asking(), false, 'the question closed with the permission')
  assert.equal(button('Turn Act on'), undefined)
  // The button the person was about to press is gone; pressing what is left of it does nothing.
  await click(accept)
  assert.deepEqual(calls, [])
  // Allowing Act again does not answer for the person: the question was cancelled, not hidden.
  await update({ actAllowed: true })
  assert.equal(asking(), false)
  assert.deepEqual(calls, [])
  await click(radio('Act'))
  await click(button('Turn Act on'))
  assert.deepEqual(calls, [
    ['acknowledged', 'act'],
    ['mode', 'act'],
  ])
})

test('the Act question does not outlive its session or its generation', async () => {
  const changes = [
    { ...fixtures.idle, generation: fixtures.idle.generation + 1 },
    { ...fixtures.idle, sessionId: 'session-other' },
    fixtures.pointing,
  ]

  for (const next of changes) {
    const { container, radio, click, calls, update } = await mount(fixtures.idle)
    const asking = () =>
      Boolean(container.querySelector('[role="group"][aria-label="Turn Act on"]'))

    await click(radio('Act'))
    assert.equal(asking(), true)
    // A later revision of the same generation is the same question.
    await update({ snapshot: { ...fixtures.idle, revision: fixtures.idle.revision + 1 } })
    assert.equal(asking(), true)
    await update({ snapshot: next })
    assert.equal(asking(), false)
    await update({ snapshot: fixtures.idle })
    assert.equal(asking(), false, 'going back does not reopen it')
    assert.deepEqual(calls, [])
  }
})

test('the mode can be changed after an error: the session goes on', async () => {
  const { container, radio, click, calls } = await mount(fixtures.error_409, {
    acknowledged: ['background', 'act'],
  })
  const next = radio('Show me').getAttribute('aria-checked') === 'true' ? 'Act' : 'Show me'

  assert.notEqual(
    container.querySelector('[role="radiogroup"]')?.getAttribute('aria-disabled'),
    'true',
  )
  await click(radio(next))
  assert.equal(calls.length, 1)
})

test('the mode cannot be changed while pointing or after the end', async () => {
  for (const name of ['pointing', 'confirming_crop', 'stopped'] as const) {
    const { container, radio, click, calls } = await mount(fixtures[name], {
      acknowledged: ['background', 'act'],
    })

    assert.equal(
      container.querySelector('[role="radiogroup"]')?.getAttribute('aria-disabled'),
      'true',
      name,
    )
    await click(radio('Act'))
    assert.deepEqual(calls, [], name)
  }
})

test('each honest banner says what happened and offers only what helps', async () => {
  const cases: [Name, string, RegExp, string[]][] = [
    ['error_409', 'You are using the Mac', /I wait for you to finish/, ['Try again']],
    ['error_403', 'I do not act in this app', /This app is protected/, ['See protected apps']],
    [
      'cloud_unavailable',
      'Mexerica Cloud is not responding',
      /I did not use your own key: that choice is yours alone\./,
      ['Try again', 'Open Settings'],
    ],
    [
      'byok_unavailable',
      'Your own key is not responding',
      /The key is missing\..*I did not switch to Mexerica Cloud: that choice is yours alone\./,
      ['Test the key', 'Open Settings'],
    ],
    ['budget_exhausted', 'Monthly limit reached', /carry on without Jev/, ['Open Settings']],
    [
      'comm_error',
      'I lost the connection to the Mac',
      /I stopped to be safe/,
      ['Try again', 'End session'],
    ],
    [
      'forbidden_surface',
      'This is protected',
      /I captured nothing/,
      ['Ask with text only', 'See protected apps'],
    ],
    [
      'consent_required',
      'Your permission is missing',
      /send screen labels to Jev/,
      ['Open Settings'],
    ],
    [
      'secure_input',
      'Password field in focus',
      /Leave the password field/,
      ['Resume', 'End session'],
    ],
    [
      'tap_lost',
      'I lost the safety signal',
      /Resume comes back when the signal does/,
      ['Resume', 'End session'],
    ],
  ]

  for (const [name, title, text, actions] of cases) {
    const { container, all } = await mount(fixtures[name])
    const alert = container.querySelector('[role="alert"]')

    assert.equal(container.querySelector('header [role="status"] p')?.textContent, title, name)
    assert.match(alert?.textContent ?? '', text, name)
    assert.deepEqual(
      [...(alert?.querySelectorAll('button') ?? [])].map((b) => b.textContent),
      actions,
      name,
    )
    assert.equal(
      container.querySelector('section')?.getAttribute('data-tone'),
      fixtures[name].state === 'error' ? 'danger' : 'warning',
    )
    assert.equal(
      all('[role="alert"] button').some((b) => /switch|use .* instead/i.test(b.textContent)),
      false,
    )
  }
})

test('a failing source is marked on the chip, which keeps the name the person chose', async () => {
  const byok = await mount(fixtures.byok_unavailable)
  const chip = byok.container.querySelector('[data-failing]')

  assert.equal(chip?.getAttribute('data-failing'), 'true')
  assert.equal(chip?.textContent, 'TypeSafe')
  assert.equal(chip?.getAttribute('aria-label'), 'Jev source: TypeSafe key, not responding')
  assert.match(chip?.className ?? '', /text-status-danger/)
  const ready = await mount(fixtures.byok_ready)

  assert.equal(
    ready.container.querySelector('[data-failing]')?.getAttribute('data-failing'),
    'false',
  )
  await ready.click(ready.container.querySelector('[data-failing]') as unknown as HTMLElement)
  assert.deepEqual(ready.calls, [['action', 'openSettings']])
})

test('a 409 from a competing session shows with no session: Close, never Stop', async () => {
  assert.deepEqual(busySessionReply, { ok: false, error: 'busy_session' })
  const { container, button, click, calls } = await mount(null, { refused: busySessionReply.error })

  assert.equal(
    container.querySelector('header [role="status"]')?.textContent,
    'This Mac is already in use',
  )
  assert.match(
    container.querySelector('[role="alert"]')?.textContent ?? '',
    /Another conversation is using Skyberga on this Mac\. I do not take anyone’s turn\./,
  )
  assert.equal(button('Stop'), undefined)
  assert.equal(container.querySelector('[aria-label^="Jev source"]'), null)
  await click(button('Try again'))
  await click(button('Close'))
  assert.deepEqual(calls, [['action', 'retry'], ['close']])
})

test('an ended session says what happened, with unsure outcomes apart and in warning', async () => {
  const clean = await mount(fixtures.stopped)

  assert.deepEqual(
    clean.all('ul[aria-label="What happened in this session"] li').map((li) => li.textContent),
    ['3 shown', '1 done', '1 approved', '1 cancelled'],
  )
  assert.equal(clean.container.querySelector('[role="alert"]'), null)
  const unsure = await mount(fixtures.stopped_uncertain)
  const alert = unsure.container.querySelector('[role="alert"]')

  assert.equal(alert?.textContent, '1 action may have been left half done. Check it in the app.')
  assert.match(alert?.className ?? '', /text-status-warning/)
})

test('an ended session closes itself after 12 s, but not from under the pointer', async () => {
  jest.useFakeTimers()
  const { container, calls } = await mount(fixtures.stopped, { autoCloseMs: undefined })
  const panel = container.querySelector('section') as unknown as HTMLElement
  const pointer = (name: string) =>
    act(() => {
      panel.dispatchEvent(new dom.Event(name, { bubbles: true }) as unknown as Event)
    })

  await pointer('pointerover')
  await act(() => jest.advanceTimersByTime(30_000))
  assert.deepEqual(calls, [], 'it waits while the pointer is over it')
  await pointer('pointerout')
  await act(() => jest.advanceTimersByTime(11_999))
  assert.deepEqual(calls, [])
  await act(() => jest.advanceTimersByTime(1))
  assert.deepEqual(calls, [['close']])
})

test('the microphone is push to talk: a hold records, a tap does not', async () => {
  const clock = { now: FIXTURE_NOW }
  const voice: unknown[] = []
  const { button, container } = await mount(fixtures.idle, {
    now: () => clock.now,
    voice: {
      available: true,
      recording: false,
      onStart: () => voice.push('start'),
      onStop: (keep) => voice.push(['stop', keep]),
    },
  })
  const mic = button('Hold to talk') as unknown as HTMLElement
  const pointer = (name: string) =>
    act(() => {
      mic.dispatchEvent(new dom.Event(name, { bubbles: true }) as unknown as Event)
    })

  assert.equal(mic.getAttribute('aria-disabled'), 'false')
  await pointer('pointerdown')
  clock.now += 900
  await pointer('pointerup')
  assert.deepEqual(voice, ['start', ['stop', true]])
  assert.equal(container.querySelector('header ~ * [role="status"]'), null)
  await pointer('pointerdown')
  clock.now += 100
  await pointer('pointerup')
  assert.deepEqual(voice.slice(2), ['start', ['stop', false]])
  assert.equal(container.querySelector('span > [role="status"]')?.textContent, 'Hold to talk')
})

test('the hold outlives the button moving away, and sliding off it throws the recording away', async () => {
  const clock = { now: FIXTURE_NOW }
  const voice: unknown[] = []
  const { button } = await mount(fixtures.idle, {
    now: () => clock.now,
    voice: {
      available: true,
      recording: false,
      onStart: () => voice.push('start'),
      onStop: (keep) => voice.push(['stop', keep]),
    },
  })
  const mic = button('Hold to talk') as unknown as HTMLElement
  let top = 200
  let captured = 0
  const pointer = (name: string, screenX: number, screenY: number) =>
    act(() => {
      const at = { bubbles: true, pointerId: 1, screenX, screenY, clientX: screenX - 1000 }

      mic.dispatchEvent(
        new dom.PointerEvent(name, { ...at, clientY: screenY - 500 }) as unknown as Event,
      )
    })

  mic.getBoundingClientRect = () => new dom.DOMRect(100, top, 28, 28) as unknown as DOMRect
  mic.setPointerCapture = () => {
    captured++
  }

  // The notice above goes away: the button moves up and the pointer stays where it was.
  await pointer('pointerdown', 1110, 710)
  top = 150
  await pointer('pointerout', 1110, 710)
  await pointer('pointerleave', 1110, 710)
  clock.now += 900
  assert.deepEqual(voice, ['start'], 'still listening')
  await pointer('pointerup', 1112, 712)
  assert.deepEqual(voice.splice(0), ['start', ['stop', true]])

  // The hand slides off and lets go there.
  top = 200
  await pointer('pointerdown', 1110, 710)
  clock.now += 900
  await pointer('pointerout', 1140, 710)
  assert.deepEqual(voice, ['start'], 'nothing is sent while the button is down')
  await pointer('pointerup', 1140, 710)
  assert.deepEqual(voice.splice(0), ['start', ['stop', false]])

  // Off and back on again is still the same hold.
  await pointer('pointerdown', 1110, 710)
  clock.now += 900
  await pointer('pointerout', 1140, 710)
  await pointer('pointerup', 1110, 710)
  assert.deepEqual(voice, ['start', ['stop', true]])
  assert.equal(captured, 3)
})

test('with no voice set up the microphone is off and says where to turn it on', async () => {
  const { button } = await mount(fixtures.idle)
  const mic = button('Hold to talk')

  assert.equal(mic?.getAttribute('aria-disabled'), 'true')
  assert.equal(mic?.getAttribute('title'), 'Turn voice on in Settings › Voice')
})

// Regression (B.1 item 5): a hold that ended by anything but a release left onStart unanswered.
test('a hold that is interrupted always ends, once, and its recording is thrown away', async () => {
  const visibility = { state: 'visible' }

  Object.defineProperty(dom.document, 'visibilityState', {
    configurable: true,
    get: () => visibility.state,
  })
  const interruptions: Record<string, (mic: HTMLElement) => void> = {
    'focus leaves the button': (mic) => mic.blur(),
    'the window loses focus': () => dom.dispatchEvent(new dom.Event('blur')),
    'the panel is hidden': () => {
      visibility.state = 'hidden'
      dom.document.dispatchEvent(new dom.Event('visibilitychange'))
    },
    'the pointer is taken away': (mic) =>
      mic.dispatchEvent(new dom.Event('lostpointercapture', { bubbles: true }) as unknown as Event),
    'the pointer is cancelled': (mic) =>
      mic.dispatchEvent(new dom.Event('pointercancel', { bubbles: true }) as unknown as Event),
  }

  for (const how of ['pointerdown', 'Space'] as const)
    for (const [name, interrupt] of Object.entries(interruptions)) {
      const clock = { now: FIXTURE_NOW }
      const voice: unknown[] = []
      const { button } = await mount(fixtures.idle, {
        now: () => clock.now,
        voice: {
          available: true,
          recording: false,
          onStart: () => voice.push('start'),
          onStop: (keep) => voice.push(['stop', keep]),
        },
      })
      const mic = button('Hold to talk') as unknown as HTMLElement
      const fire = (event: Event) => act(() => void mic.dispatchEvent(event))

      visibility.state = 'visible'
      await act(() => mic.focus())
      if (how === 'Space') await key(mic, ' ')
      else await fire(new dom.Event('pointerdown', { bubbles: true }) as unknown as Event)
      // Long enough to be kept, had the person let go.
      clock.now += 900
      await act(() => interrupt(mic))
      assert.deepEqual(voice, ['start', ['stop', false]], `${how}, then ${name}`)
      // Whatever comes after finds nothing left to stop.
      await fire(new dom.Event('pointerup', { bubbles: true }) as unknown as Event)
      await fire(new dom.KeyboardEvent('keyup', { key: ' ', bubbles: true }) as unknown as Event)
      await act(() => mic.blur())
      assert.deepEqual(voice, ['start', ['stop', false]], `${how}, then ${name}: stopped once`)
    }
  visibility.state = 'visible'
})

test('closing the panel or losing the voice mid-hold ends the recording and discards it', async () => {
  const clock = { now: FIXTURE_NOW }
  const voice: unknown[] = []
  const hud = (available: boolean) => ({
    now: () => clock.now,
    voice: {
      available,
      recording: false,
      onStart: () => voice.push('start'),
      onStop: (keep: boolean) => voice.push(['stop', keep]),
    },
  })
  const closing = await mount(fixtures.idle, hud(true))

  await key(closing.button('Hold to talk') as unknown as HTMLElement, ' ')
  clock.now += 900
  assert.deepEqual(voice, ['start'])
  await closing.unmount()
  assert.deepEqual(voice, ['start', ['stop', false]], 'unmounted with the key still down')

  voice.length = 0
  const losing = await mount(fixtures.idle, hud(true))
  const mic = losing.button('Hold to talk') as unknown as HTMLElement

  await act(() => void mic.dispatchEvent(new dom.Event('pointerdown', { bubbles: true }) as never))
  clock.now += 900
  await losing.update(hud(false))
  assert.deepEqual(voice, ['start', ['stop', false]], 'voice was turned off during the hold')
  await losing.unmount()
  assert.deepEqual(voice, ['start', ['stop', false]], 'and closing afterwards stops nothing twice')
})

/** Something main does later: a push or an answer, with what follows it settled. */
const later = (run: () => void) =>
  act(async () => {
    run()
    await settle()
  })

/** A bridge whose answers arrive when the test says so, in the order the test chooses. */
function slowBridge() {
  type Bridge = Parameters<typeof SkybergaHud>[0]['bridge']
  type Reply = Awaited<ReturnType<Bridge['command']>>
  const listeners = new Set<(snapshot: Snapshot) => void>()
  const commands: Parameters<Bridge['command']>[0][] = []
  const replies: ((reply: Reply) => void)[] = []
  const reads: ((snapshot: Snapshot | null) => void)[] = []
  const bridge: Bridge = {
    getSnapshot: () => new Promise((resolve) => reads.push(resolve)),
    command: (command) => {
      commands.push(command)

      return new Promise((resolve) => replies.push(resolve))
    },
    onSnapshot: (listener) => {
      listeners.add(listener)

      return () => listeners.delete(listener)
    },
  }

  return {
    bridge,
    commands,
    push: (snapshot: Snapshot) => later(() => listeners.forEach((listener) => listener(snapshot))),
    read: (snapshot: Snapshot | null) => later(() => reads.shift()?.(snapshot)),
    reply: (reply: Reply) => later(() => replies.shift()?.(reply)),
  }
}

const SESSION_A = { ...fixtures.idle, sessionId: 'session-a' }
const SESSION_B = { ...fixtures.acting, sessionId: 'session-b' }

// Regression (B.1 item 2): session B in `acting` was replaced by a late answer of session A in
// `idle`, and Stop then sent its command to A.
test('on a bridge, a late first read never replaces the session main pushed: Stop stops B', async () => {
  const slow = slowBridge()
  const { container, button, click } = await render(
    createElement(SkybergaHud, {
      bridge: slow.bridge,
      conversationId: 'conversation-demo',
      onClose: noop,
      onSend: noop,
    }),
  )
  const region = () => container.querySelector('section')

  await slow.push(SESSION_B)
  assert.equal(region()?.getAttribute('data-state'), 'acting')
  // The read asked when the panel opened answers only now, with the session that came before.
  await slow.read(SESSION_A)
  assert.equal(region()?.getAttribute('data-state'), 'acting', 'B is still on screen')
  await click(button('Stop'))
  assert.deepEqual(slow.commands, [
    { sessionId: 'session-b', generation: SESSION_B.generation, type: 'stop' },
  ])
})

test('on a bridge, the late answer to a command of A neither replaces B nor is said about B', async () => {
  for (const answer of [
    { ok: true, snapshot: { ...fixtures.stopped, sessionId: 'session-a' } },
    { ok: false, error: 'stale_generation' },
  ] as const) {
    const slow = slowBridge()
    const { container, button, click } = await render(
      createElement(SkybergaHud, {
        bridge: slow.bridge,
        conversationId: 'conversation-demo',
        onClose: noop,
        onSend: noop,
      }),
    )
    const region = () => container.querySelector('section')

    await slow.read(SESSION_A)
    assert.equal(region()?.getAttribute('data-state'), 'idle')
    // Stop is pressed on A; before main answers, it pushes a new session, already acting.
    await click(button('Stop'))
    await slow.push(SESSION_B)
    await slow.reply(answer)
    assert.equal(region()?.getAttribute('data-state'), 'acting', 'B is still on screen')
    assert.equal(container.querySelector('[role="alert"]'), null, 'no refusal pinned on B')
    await click(button('Stop'))
    assert.deepEqual(
      slow.commands.map((command) => 'sessionId' in command && command.sessionId),
      ['session-a', 'session-b'],
    )
  }
})

test('on a bridge, a late answer to start never replaces a session pushed after it', async () => {
  const slow = slowBridge()
  const { container } = await render(
    createElement(SkybergaHud, {
      bridge: slow.bridge,
      conversationId: 'conversation-demo',
      autoStart: true,
      onClose: noop,
      onSend: noop,
    }),
  )

  await slow.read(null)
  assert.deepEqual(slow.commands, [{ type: 'start', conversationId: 'conversation-demo' }])
  await slow.push(SESSION_B)
  await slow.reply({ ok: true, snapshot: SESSION_A })
  assert.equal(container.querySelector('section')?.getAttribute('data-state'), 'acting')
})

test('on a bridge, another bridge starts from nothing and hears nothing of the old one', async () => {
  const first = slowBridge()
  const second = slowBridge()
  const hud = (bridge: typeof first.bridge) =>
    createElement(SkybergaHud, { bridge, conversationId: 'c', onClose: noop, onSend: noop })
  const { container, button, click, rerender } = await render(hud(first.bridge))
  const state = () => container.querySelector('section')?.getAttribute('data-state')

  await first.read(SESSION_A)
  await click(button('Stop'))
  await rerender(hud(second.bridge))
  assert.equal(state(), 'none', 'nothing of the first bridge is shown under the second')
  await first.push(SESSION_A)
  assert.equal(state(), 'none')
  await second.read(SESSION_B)
  assert.equal(state(), 'acting')
  // The first bridge answers its Stop only now: it is no longer this panel's to hear.
  await first.reply({ ok: true, snapshot: { ...fixtures.stopped, sessionId: 'session-a' } })
  assert.equal(state(), 'acting')
  await click(button('Stop'))
  assert.equal(second.commands.at(-1)?.type, 'stop')
  assert.equal(first.commands.length, 1, 'and nothing more is sent to it')
})

test('on a bridge, clicks become commands of the live session and generation', async () => {
  let at = FIXTURE_NOW
  const bridge = createMemoryBridge(fixtures.awaiting_approval, { now: () => at })
  const { container, button, click } = await render(
    createElement(SkybergaHud, {
      bridge,
      conversationId: 'conversation-demo',
      now: () => at,
      autoCloseMs: 0,
      onClose: noop,
      onSend: noop,
    }),
  )
  const state = () => container.querySelector('section')?.getAttribute('data-state')

  assert.equal(state(), 'awaiting_approval')
  at += 1000
  await click(button('Approve once'))
  assert.deepEqual(bridge.commands, [
    {
      sessionId: 'session-demo',
      generation: 3,
      type: 'respondApproval',
      ticketId: 'ticket-demo',
      decision: 'approve',
    },
  ])
  assert.equal(state(), 'acting')
  // A snapshot from before the approval arrives late: it is ignored.
  await act(() => bridge.push(fixtures.awaiting_approval))
  assert.equal(state(), 'acting')
  await click(button('Stop'))
  assert.equal(state(), 'stopped')
  assert.equal(bridge.commands.at(-1)?.type, 'stop')
  assert.ok(button('Close'))
})

test('on a bridge, a refused Resume is said in the panel and the pause stays', async () => {
  const inner = createMemoryBridge(fixtures.secure_input)
  const bridge = {
    ...inner,
    getSnapshot: async () => ({ ...skybergaFixtures.secure_input, canResume: true }),
  }
  const { container, button, click } = await render(
    createElement(SkybergaHud, {
      bridge,
      conversationId: 'conversation-demo',
      autoCloseMs: 0,
      onClose: noop,
      onSend: noop,
    }),
  )

  // The host can become blocked again before the click reaches main.
  await click(button('Resume'))
  assert.equal(bridge.commands.at(-1)?.type, 'resume')
  assert.equal(container.querySelector('section')?.getAttribute('data-state'), 'paused_human')
  assert.match(container.textContent, /Password field in focus\. I do not look or type here\./)
})

test('on a bridge, a 409 on start shows as a 409, and Try again asks main again', async () => {
  const inner = createMemoryBridge(null)
  const asked: string[] = []
  let busy = true
  const bridge = {
    ...inner,
    command: (command: Parameters<typeof inner.command>[0]) => {
      asked.push(command.type)

      return busy ? Promise.resolve(busySessionReply) : inner.command(command)
    },
  }
  const { container, button, radio, click } = await render(
    createElement(SkybergaHud, {
      bridge,
      conversationId: 'conversation-demo',
      autoStart: true,
      autoCloseMs: 0,
      onClose: noop,
      onSend: noop,
    }),
  )
  const title = () => container.querySelector('header [role="status"] p')?.textContent

  assert.deepEqual(asked, ['start'], 'one start, not a retry loop')
  assert.equal(title(), 'This Mac is already in use')
  assert.equal(button('Stop'), undefined, 'there is no session of ours to stop')
  busy = false
  await click(button('Try again'))
  assert.deepEqual(asked, ['start', 'start'])
  assert.equal(title(), 'Ready to help')
  assert.equal(radio('Show me').getAttribute('aria-checked'), 'true')
  assert.ok(button('Stop'))
})

test('on a bridge, the panel does not start a session unless asked to', async () => {
  const bridge = createMemoryBridge(null)
  const { container, button } = await render(
    createElement(SkybergaHud, {
      bridge,
      conversationId: 'conversation-demo',
      autoCloseMs: 0,
      onClose: noop,
      onSend: noop,
    }),
  )

  assert.deepEqual(bridge.commands, [])
  assert.equal(container.querySelector('section')?.getAttribute('data-state'), 'none')
  assert.equal(button('Stop'), undefined)
  assert.ok(button('Close'))
})

test('only the latest pause revision enables Resume, and only a click sends it', async () => {
  const paused = { ...skybergaFixtures.paused_mouse, canResume: false }
  const bridge = createMemoryBridge(paused)
  const { button, click } = await render(
    createElement(SkybergaHud, { bridge, conversationId: 'demo', onClose: noop, onSend: noop }),
  )
  const push = (revision: number, canResume: boolean) =>
    act(() => bridge.push({ ...paused, revision, canResume }))

  assert.equal(button('Resume')?.disabled, true)
  await push(2, true)
  assert.equal(button('Resume')?.disabled, false)
  await push(3, false)
  await push(2, true)
  assert.equal(button('Resume')?.disabled, true)
  await click(button('Resume'))
  await push(4, true)
  assert.deepEqual(bridge.commands, [])
  await click(button('Resume'))
  assert.deepEqual(bridge.commands, [
    { type: 'resume', sessionId: paused.sessionId, generation: paused.generation },
  ])
  assert.equal(button('Resume'), undefined)
})

// ---- Contract 1.2: three modes, and the evidence of an action.
const v12 = v12Fixtures.snapshots as Record<keyof typeof v12Fixtures.snapshots, Snapshot>
const QUESTIONS = {
  background: {
    accept: 'Turn Background on',
    says: /without moving your mouse or taking your keyboard/,
  },
  act: { accept: 'Turn Act on', says: /moves the mouse and types for you/ },
} as const
const LABEL = { background: 'Background', act: 'Act' } as const

test('the three modes are one radio group, in order, each saying what it does', async () => {
  const { all, container } = await mount(fixtures.idle)
  const radios = all('[role="radio"]')

  assert.deepEqual(
    radios.map((r) => [r.getAttribute('data-mode'), r.textContent]),
    [
      ['show', 'Show me'],
      ['background', 'Background'],
      ['act', 'Act'],
    ],
  )
  assert.deepEqual(
    radios.map((r) => r.getAttribute('aria-description')),
    [
      'Points at the next step. You do it.',
      'Acts in the chosen window without touching your mouse.',
      'Moves the mouse and types for you.',
    ],
  )
  // The line under them is the chosen mode's, in words, not only in colour.
  assert.equal(
    container.querySelector('[data-mode-line]')?.textContent,
    'Points at the next step. You do it.',
  )
  // On a row of its own, as wide as the panel, and no name is ever cut.
  const group = container.querySelector('[role="radiogroup"]')

  assert.match(group?.className ?? '', /\bw-full\b/)
  for (const r of radios) {
    assert.match(r.className, /whitespace-nowrap/)
    assert.doesNotMatch(r.className, /truncate|overflow-hidden|text-ellipsis/)
  }
})

for (const name of Object.keys(v12) as (keyof typeof v12)[]) {
  test(`1.2 ${name}: renders with its mode, its source and what main said`, async () => {
    const snapshot = v12[name]
    const { container, radio, button } = await mount(snapshot)

    assert.equal(
      container.querySelector('[role="region"]')?.getAttribute('data-state'),
      snapshot.state,
    )
    assert.ok(button('Stop'))
    for (const [mode, label] of [
      ['show', 'Show me'],
      ['background', 'Background'],
      ['act', 'Act'],
    ] as const)
      assert.equal(radio(label).getAttribute('aria-checked'), String(snapshot.mode === mode), label)
    const chip = container.querySelector('[aria-label^="Jev source: "]')
    const source = snapshot.jevSource === 'openrouter' ? 'OpenRouter' : 'Mexerica Cloud'

    assert.match(chip?.getAttribute('aria-label') ?? '', new RegExp(source))
    assert.equal(chip?.getAttribute('data-failing'), String(name === 'openrouter_missing'))
  })
}

test('Background lit is filled like Act, and says where the mouse stays', async () => {
  const { container, radio } = await mount(v12.background)

  assert.match(radio('Background').className, /bg-action-primary text-inverse/)
  assert.doesNotMatch(radio('Act').className, /bg-action-primary/)
  assert.doesNotMatch(radio('Show me').className, /bg-state-selected/)
  assert.equal(
    container.querySelector('[data-mode-line]')?.textContent,
    'Acts in the chosen window without touching your mouse.',
  )
  assert.match(container.textContent, /Acting in the background in Safari/)
  assert.match(
    container.textContent,
    /Your mouse and keyboard stay with you\. Esc twice pauses\. Stop ends it\./,
  )
  assert.doesNotMatch(container.textContent, /Move the mouse or type to take over/)
})

test('each mode that acts asks its own question before it first turns on', async () => {
  for (const mode of ['background', 'act'] as const) {
    const other = mode === 'act' ? 'background' : 'act'
    const { container, radio, button, click, calls } = await mount(fixtures.idle)
    const question = () => container.querySelector('[data-mode-question]')

    await click(radio(LABEL[mode]))
    assert.deepEqual(calls, [], 'no mode change before the person accepts')
    assert.equal(question()?.getAttribute('data-mode-question'), mode)
    assert.equal(question()?.getAttribute('aria-label'), QUESTIONS[mode].accept)
    assert.match(question()?.textContent ?? '', QUESTIONS[mode].says)
    assert.doesNotMatch(question()?.textContent ?? '', QUESTIONS[other].says)
    assert.equal(button(QUESTIONS[other].accept), undefined, 'only this mode is on offer')
    await click(button('Not now'))
    assert.equal(question(), null)
    assert.deepEqual(calls, [])
    await click(radio(LABEL[mode]))
    await click(button(QUESTIONS[mode].accept))
    assert.deepEqual(calls, [
      ['acknowledged', mode],
      ['mode', mode],
    ])
    assert.equal(question(), null)
  }
})

test('a yes to one mode is never a yes to the other', async () => {
  for (const mode of ['background', 'act'] as const) {
    const other = mode === 'act' ? 'background' : 'act'
    const { container, radio, button, click, calls } = await mount(fixtures.idle, {
      acknowledged: [other],
    })

    // The other one was accepted before: it turns on at the click. This one still asks.
    await click(radio(LABEL[mode]))
    assert.deepEqual(calls, [], `${mode} still asks`)
    assert.equal(
      container.querySelector('[data-mode-question]')?.getAttribute('data-mode-question'),
      mode,
    )
    // Choosing the other while this question is open drops the question and asks nothing new.
    await click(radio(LABEL[other]))
    assert.deepEqual(calls, [['mode', other]])
    assert.equal(container.querySelector('[data-mode-question]'), null)
    assert.equal(button(QUESTIONS[mode].accept), undefined)
  }
})

test('going from one mode that acts to the other asks too, and back to Show me never does', async () => {
  const { container, radio, button, click, calls } = await mount(fixtures.acting)

  assert.equal(radio('Act').getAttribute('aria-checked'), 'true')
  await click(radio('Background'))
  assert.deepEqual(calls, [], 'Act being on is not a yes to Background')
  assert.ok(container.querySelector('[data-mode-question="background"]'))
  await click(radio('Show me'))
  assert.deepEqual(calls, [['mode', 'show']])
  assert.equal(container.querySelector('[data-mode-question]'), null, 'and the question is gone')
  assert.equal(button('Turn Background on'), undefined)
  const back = await mount(v12.background, { acknowledged: ['background'] })

  await back.click(back.radio('Act'))
  assert.deepEqual(back.calls, [])
  await back.click(back.button('Turn Act on'))
  assert.deepEqual(back.calls, [
    ['acknowledged', 'act'],
    ['mode', 'act'],
  ])
})

test('with Settings not allowing it, neither mode that acts can be chosen, and both say why', async () => {
  for (const snapshot of [fixtures.idle, v12.background, fixtures.acting]) {
    const { radio, click, calls, container } = await mount(snapshot, {
      actAllowed: false,
      acknowledged: ['background', 'act'],
    })

    for (const label of ['Background', 'Act']) {
      assert.equal(radio(label).getAttribute('aria-disabled'), 'true', label)
      assert.equal(radio(label).getAttribute('title'), 'Turn it on in Settings › Skyberga')
      assert.equal(
        radio(label).getAttribute('aria-description'),
        'Turn it on in Settings › Skyberga',
      )
      await click(radio(label))
    }
    assert.deepEqual(calls, [], 'nothing was asked of main')
    assert.equal(container.querySelector('[data-mode-question]'), null)
    // Show me is never taken away, and the session's own mode is still what is shown.
    assert.notEqual(radio('Show me').getAttribute('aria-disabled'), 'true')
    assert.equal(
      container.querySelector('[role="radio"][aria-checked="true"]')?.getAttribute('data-mode'),
      snapshot.mode,
    )
  }
})

test('the question of either mode is cancelled when its place changes, and never comes back', async () => {
  const moves: [string, Partial<Props>][] = [
    ['Settings took acting away', { actAllowed: false }],
    [
      'another generation',
      { snapshot: { ...fixtures.idle, generation: fixtures.idle.generation + 1 } },
    ],
    ['another session', { snapshot: { ...fixtures.idle, sessionId: 'session-other' } }],
    ['the mode locked', { snapshot: fixtures.pointing }],
    [
      'main changed the mode',
      { snapshot: { ...fixtures.idle, revision: 5, mode: 'act' } as Snapshot },
    ],
  ]

  for (const mode of ['background', 'act'] as const)
    for (const [why, change] of moves) {
      if (mode === 'act' && why === 'main changed the mode') continue
      const { container, radio, button, click, calls, update } = await mount(fixtures.idle)
      const asking = () => container.querySelector('[data-mode-question]') !== null

      await click(radio(LABEL[mode]))
      assert.equal(asking(), true)
      const accept = button(QUESTIONS[mode].accept)

      await update(change)
      assert.equal(asking(), false, `${mode}: ${why}`)
      // The button the person was about to press is gone; what is left of it does nothing.
      await click(accept)
      assert.deepEqual(calls, [], `${mode}: ${why}`)
      await update({ actAllowed: true, snapshot: fixtures.idle })
      assert.equal(asking(), false, 'going back does not reopen it')
      assert.deepEqual(calls, [])
    }
})

test('what main checked is said after an action; in Show me nothing is reported', async () => {
  const checked = await mount(v12.background_verified)
  const said = checked.container.querySelector('[data-evidence]')

  assert.equal(said?.getAttribute('data-evidence'), 'checked')
  assert.equal(said?.getAttribute('role'), 'status', 'a checked result is said quietly')
  assert.equal(
    said?.textContent,
    'Checked: the state changed.I pressed the control directly, without the mouse.',
  )
  assert.equal((await mount(fixtures.idle)).container.querySelector('[data-evidence]'), null)
  assert.equal((await mount(fixtures.acting)).container.querySelector('[data-evidence]'), null)
  // While it is being done the way is said and nothing is claimed.
  const doing = (await mount(v12.background)).container.querySelector('[data-evidence]')

  assert.equal(doing?.getAttribute('data-evidence'), 'doing')
  assert.equal(doing?.textContent, 'I pressed the control directly, without the mouse.')
  assert.doesNotMatch(doing?.textContent ?? '', /Checked/)
})

test('a result main did not confirm is said aloud, with what to do, and never as done', async () => {
  const cases: [object, string, string][] = [
    [
      { verified: false, observedSummary: 'no_change' },
      'unchanged',
      'Nothing changed after the action.',
    ],
    [
      { verified: false, observedSummary: 'unconfirmed' },
      'unconfirmed',
      'I could not confirm the result.',
    ],
    [{ verified: false }, 'unconfirmed', 'I could not confirm the result.'],
    [
      { verified: false, observedSummary: 'value_changed' },
      'unconfirmed',
      'Not confirmed: the value changed.',
    ],
    [{ observedSummary: 'window_changed' }, 'unconfirmed', 'Not confirmed: the window changed.'],
  ]

  for (const mode of ['background', 'act'] as const)
    for (const [evidence, kind, title] of cases) {
      const { container } = await mount({
        ...fixtures.idle,
        mode,
        revision: 2,
        ...evidence,
      } as Snapshot)
      const said = container.querySelector('[data-evidence]')

      assert.equal(said?.getAttribute('data-evidence'), kind, title)
      assert.equal(said?.getAttribute('role'), 'alert', title)
      assert.equal(said?.querySelector('p')?.textContent, title)
      assert.match(said?.textContent ?? '', /Check it in the app before going on\./)
      assert.doesNotMatch(said?.textContent ?? '', /Checked/)
    }
})

test('the evidence is only ever one of the sentences of the closed codes', async () => {
  const sentences = new Set<string>()

  for (const observedSummary of OBSERVED_SUMMARIES)
    for (const via of ACTION_VIAS)
      for (const verified of [true, false]) {
        const snapshot = {
          ...fixtures.idle,
          mode: 'act',
          revision: 2,
          verified,
          via,
          observedSummary,
        }
        const { container, unmount } = await mount(snapshot as Snapshot)

        for (const p of container.querySelectorAll('[data-evidence] p'))
          sentences.add(p.textContent)
        await unmount()
      }
  // 8 results checked or not, the advice, and 8 ways: nothing else can be drawn there.
  assert.ok(sentences.size <= 8 + 8 + 1 + 8, String(sentences.size))
  for (const text of sentences) assert.match(text, /^[A-Z][^<>{}]*\.$/, text)
  // A field that is not one of the codes is not a snapshot, and is never drawn as evidence.
  const stray = { ...fixtures.idle, mode: 'act', verified: true, observedSummary: 'Senha: 1234' }
  const { container } = await mount(stray as unknown as Snapshot)

  assert.doesNotMatch(container.textContent, /Senha|1234|Checked/)
  assert.equal(
    container.querySelector('[data-evidence] p')?.textContent,
    'I could not confirm the result.',
  )
  const way = { ...fixtures.idle, mode: 'act', via: 'applescript: rm -rf' }

  assert.equal(
    (await mount(way as unknown as Snapshot)).container.querySelector('[data-evidence]'),
    null,
  )
})

test('an approval in Background says so on the card', async () => {
  const { container } = await mount(v12.background_approval)
  const card = container.querySelector('[role="group"][tabindex="0"]')

  assert.match(
    card?.textContent ?? '',
    /ModeBackground · Acts in the chosen window without touching your mouse\./,
  )
  const acting = await mount(fixtures.awaiting_approval)

  assert.match(
    acting.container.querySelector('[role="group"][tabindex="0"]')?.textContent ?? '',
    /ModeAct · Moves the mouse and types for you\./,
  )
})
