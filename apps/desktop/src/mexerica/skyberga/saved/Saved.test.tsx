// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { afterEach, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { BarSaved } from '../../../../../../packages/skyberga/src/bar.ts'
import type {
  SavedCommand,
  SavedReply,
  SavedRequest,
  SavedState,
} from '../../../../shared/mexerica/skyberga-saved/types.ts'

const dom = new Window({
  settings: { navigator: { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)' } },
})
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const { createRoot } = await import('react-dom/client')
const { createSavedBridge } = await import('../../../../electron/preload-parts/skyberga-saved.ts')
const { SAVED_IPC } = await import('../../../../shared/mexerica/skyberga-saved/types.ts')
const { skybergaFixtures } = await import('../../../../../../packages/skyberga/src/fixtures.ts')
const { NO_ACTIVITY } = await import('../bar-view.ts')
const { savedBarView } = await import('../bar-saved.ts')
const { SkybergaBar } = await import('../SkybergaBar')
const { SavedCard } = await import('./SavedCard')
const { SavedList } = await import('./SavedList')
const { SavedNames } = await import('./SavedNames')

const MORNING: SavedRequest = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'good morning',
  steps: [
    { action: 'open_app', app: 'Mail' },
    { action: 'type', role: 'AXTextField', label: 'Search', text: 'team' },
  ],
}
const EMPTY: SavedState = {
  on: true,
  vault: 'ready',
  list: [],
  now: null,
  card: null,
  removed: null,
}
const roots: ReturnType<typeof createRoot>[] = []

afterEach(async () => {
  for (const root of roots.splice(0)) await act(() => root.unmount())
  dom.document.body.innerHTML = ''
})

async function mount(node: Parameters<ReturnType<typeof createRoot>['render']>[0]) {
  const el = dom.document.createElement('div')

  dom.document.body.append(el)
  const root = createRoot(el as unknown as HTMLElement)

  roots.push(root)
  await act(async () => root.render(node))

  return el as unknown as HTMLElement
}

/** Main's side, through the real preload: what it is asked, and what it answers. */
function main(state: SavedState, answer?: (command: SavedCommand) => SavedReply) {
  const asked: SavedCommand[] = []
  const bridge = createSavedBridge(
    {
      async invoke(channel, command) {
        assert.equal(channel, SAVED_IPC)
        const said = command as SavedCommand

        if (said.type === 'state') return { ok: true, state }
        asked.push(said)

        return answer?.(said) ?? { ok: true, state }
      },
    },
    () => () => {},
  )

  return { asked, bridge }
}
const body = () => dom.document.body as unknown as HTMLElement
const button = (name: string) => {
  const found = [...body().querySelectorAll('button')].find(
    (one) => (one.getAttribute('aria-label') ?? one.textContent) === name,
  )

  assert.ok(found, name)

  return found
}
const press = (name: string) => act(async () => button(name).click())
const field = (label: string) =>
  [...body().querySelectorAll('input')].filter(
    (one) => one.getAttribute('aria-label') === label || one.labels?.[0]?.textContent === label,
  )
const write = (input: HTMLInputElement | undefined, text: string) =>
  act(async () => {
    assert.ok(input)
    Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')!.set!.call(input, text)
    input.dispatchEvent(new dom.Event('input', { bubbles: true }) as unknown as Event)
  })
const bar = (saved: Partial<BarSaved>, snapshot = skybergaFixtures.idle) =>
  savedBarView({
    snapshot,
    language: 'en',
    update: {
      ...NO_ACTIVITY,
      saved: {
        name: 'good morning',
        at: 1,
        total: 3,
        step: 'Open Notes',
        state: 'running',
        ...saved,
      },
    },
  } as Parameters<typeof savedBarView>[0])

test('the bar says which request is being done, where it is and how it ended', () => {
  const now = bar({})

  assert.deepEqual([now.title, now.detail], ['good morning', '2 of 3: Open Notes'])
  assert.deepEqual([now.phase, now.steps?.at, now.steps?.total], ['working', 1, 3])
  const paused = bar({}, skybergaFixtures.paused_keyboard)

  assert.deepEqual([paused.detail, paused.action], ['Paused at 2 of 3.', 'resume'])
  const done = bar({ state: 'done', at: 2 })

  assert.deepEqual([done.phase, done.detail, done.end], ['ready', 'Done.', 'close'])
  const stopped = bar({ state: 'stopped' })

  assert.deepEqual([stopped.detail, stopped.tone], ['I stopped at step 2 of 3.', 'danger'])
  assert.equal(stopped.phase, 'failed')
})

test('a question says which request it is from, and at which step', () => {
  const ending = { id: 'a', check: 'b', kind: 'approve', what: 'other', to: 'Approve (8)' } as const
  const view = savedBarView({
    snapshot: skybergaFixtures.idle,
    language: 'en',
    update: {
      ...NO_ACTIVITY,
      ending,
      saved: { name: 'timesheet', at: 1, total: 3, step: 'Click Approve (3)', state: 'running' },
    },
  } as Parameters<typeof savedBarView>[0])

  assert.deepEqual(
    [view.title, view.detail, view.ending, view.mascot],
    ['timesheet', '2 of 3: Click Approve (3)', ending, 'precisa-resposta'],
  )
})

test('while the person types a password, Continue is there and only a click chooses it', async () => {
  for (const snapshot of [skybergaFixtures.idle, skybergaFixtures.secure_input]) {
    const view = bar({ yours: 'type' }, snapshot)
    const went: string[] = []
    const el = await mount(
      createElement(SkybergaBar, {
        view,
        small: false,
        open: false,
        input: { draft: '', onDraftChange() {}, onSend() {}, onLeave() {} },
        resuming: false,
        onPause: () => went.push('pause'),
        onResume: () => went.push('resume'),
        onEnd() {},
        onOpen() {},
        onMove() {},
      }),
    )
    const click = (detail: number) =>
      act(async () => {
        for (const type of ['mousedown', 'click'])
          button('Continue').dispatchEvent(
            new dom.MouseEvent(type, { bubbles: true, detail }) as unknown as Event,
          )
      })

    assert.ok(el.textContent?.includes('2 of 3: Type the password on the page'))
    assert.ok(el.textContent?.includes('The password stays with you and is never saved.'))
    await new Promise((done) => setTimeout(done, 600))
    await click(0)
    assert.deepEqual(went, [])
    await click(1)
    assert.deepEqual(went, ['resume'])
    dom.document.body.innerHTML = ''
  }
  assert.match(bar({ yours: 'leave' }).detail ?? '', /Leave the password field/u)
})

test('the open bar has each name, and offers to save only what main says can be saved', async () => {
  const { asked, bridge } = main(EMPTY)
  const send = (command: SavedCommand) => bridge.command(command)
  const draw = (state: SavedState) => mount(createElement(SavedNames, { state, send, offer: true }))

  assert.equal((await draw(EMPTY)).textContent, '')
  await draw({ ...EMPTY, list: [MORNING], now: MORNING.steps })
  await press('good morning')
  await press('Save request')
  assert.deepEqual(asked, [{ type: 'run', id: MORNING.id }, { type: 'askName' }])
})

test('a step that may have worked is never done again from the card', async () => {
  const { asked, bridge } = main(EMPTY)
  const draw = (reason: 'unsure' | 'missing', at: number) =>
    mount(
      createElement(SavedCard, {
        card: { kind: 'stopped', request: MORNING, at, reason },
        send: (command: SavedCommand) => bridge.command(command),
        onEdit() {},
      }),
    )

  await draw('unsure', 0)
  await press('Continue from here')
  body().innerHTML = ''
  await draw('missing', 0)
  await press('Continue from here')
  assert.deepEqual(asked, [
    { type: 'run', id: MORNING.id, from: 1 },
    { type: 'run', id: MORNING.id, from: 0 },
  ])
  body().innerHTML = ''
  const last = await draw('unsure', 1)

  assert.ok(!last.textContent?.includes('Continue from here'))
})

test('a name that is a command is said so, and another one is sent', async () => {
  const { asked, bridge } = main(EMPTY)
  const card = { kind: 'name', problem: 'command', said: 'stop', steps: MORNING.steps } as const

  await mount(
    createElement(SavedCard, {
      card,
      send: (command: SavedCommand) => bridge.command(command),
      onEdit() {},
    }),
  )
  assert.ok(body().textContent?.includes('“stop” is already a command'))
  assert.ok((button('Save') as HTMLButtonElement).disabled)
  await write(field('Name of the request')[0], 'end of day')
  await press('Save')
  assert.deepEqual(asked, [{ type: 'name', name: 'end of day' }])
})

test('editing sends the steps left alone as they were, and the written ones as words', async () => {
  const { asked, bridge } = main({
    ...EMPTY,
    list: [MORNING],
    card: { kind: 'saved', request: MORNING },
  })

  await mount(createElement(SavedList, { bridge, arrived: true }))
  await write(field('Name')[0], 'morning')
  await write(field('Step')[1], 'Write “all” in Search')
  await write(field('New step')[0], 'open Notes')
  await press('Save')
  assert.deepEqual(asked, [
    {
      type: 'save',
      id: MORNING.id,
      name: 'morning',
      steps: [
        { step: MORNING.steps[0] },
        { text: 'Write “all” in Search', was: MORNING.steps[1] },
        { text: 'open Notes' },
      ],
    },
  ])
})

test('the editor says which steps ask the person first', async () => {
  const click = (label: string) => ({ action: 'click', role: 'AXButton', label }) as const
  const request = { ...MORNING, steps: [click('Download'), click('Approve (3)')] }
  const { bridge } = main({ ...EMPTY, list: [request], card: { kind: 'saved', request } })

  await mount(createElement(SavedList, { bridge, arrived: true }))
  const rows = [...body().querySelectorAll('li')].filter((row) =>
    row.querySelector('input[aria-label="Step"]'),
  )

  assert.deepEqual(
    rows.map((row) => row.textContent.includes('asks first')),
    [false, true],
  )
})

test('what main refuses is said beside the step, and the editor stays open', async () => {
  const { bridge } = main(
    { ...EMPTY, list: [MORNING], card: { kind: 'saved', request: MORNING } },
    () => ({
      ok: false,
      problem: 'secret',
      at: 1,
    }),
  )

  await mount(createElement(SavedList, { bridge, arrived: true }))
  await press('Save')
  const wrong = field('Step')[1]

  assert.equal(wrong?.getAttribute('aria-invalid'), 'true')
  assert.ok(body().textContent?.includes('It has a password or a code. That stays only with you.'))
})

test('a file changed by someone else runs nothing and can only be started over', async () => {
  const { asked, bridge } = main({ ...EMPTY, vault: 'unreadable' })

  await mount(createElement(SavedList, { bridge, arrived: false }))
  assert.ok(!body().textContent?.includes('New request'))
  await press('Delete all and start over')
  assert.deepEqual(asked, [{ type: 'startOver' }])
})

test('the bar says that AI is looking, and that it helped', () => {
  const view = (saved: BarSaved) =>
    savedBarView({
      snapshot: skybergaFixtures.snapshot,
      update: { ...NO_ACTIVITY, saved },
      language: 'en',
    }).detail
  const saved = { name: 'sales', at: 1, total: 3, step: 'Sales', help: true } as const

  assert.equal(
    view({ ...saved, state: 'running' }),
    '2 of 3: I did not find “Sales”. AI is looking.',
  )
  assert.equal(view({ ...saved, state: 'done' }), 'Done, with help from AI.')
})

test('a new name is shown whole, and kept only when the person says so', async () => {
  const step = { action: 'click', role: 'AXButton', label: 'Revenue and refunds' } as const
  const request = { ...MORNING, steps: [{ ...step, label: 'Sales' }] }
  const card = { kind: 'renamed', request, at: 0, step } as const
  const { asked, bridge } = main({ ...EMPTY, list: [request], card })

  const el = await mount(createElement(SavedCard, { card, send: bridge.command, onEdit() {} }))

  assert.ok(el.textContent?.includes('“Sales” is now called “Revenue and refunds”.'))
  assert.deepEqual(asked, [])
  await press('Update request')
  assert.deepEqual(asked, [{ type: 'update' }])
})
