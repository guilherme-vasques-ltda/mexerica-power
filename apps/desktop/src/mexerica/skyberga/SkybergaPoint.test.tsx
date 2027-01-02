import assert from 'node:assert/strict'

import { afterEach, jest, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement, StrictMode } from 'react'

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
const { PointAndAskCard } = await import('./PointAndAskCard')
const { PointReplyCard, REPLY_FEEDBACK_MS } = await import('./PointReplyCard')
const { SKY_PT_BR } = await import('./copy.ts')
const { createMemoryBridge } = await import('./memory-bridge.ts')
const { createMemorySettingsBridge } = await import('./memory-settings.ts')
const { resolveSkybergaPreloadApi } = await import('./preload-adapter.ts')
const { CROP_TTL_MS, SKYBERGA_MAX_PINS } =
  await import('../../../../../packages/skyberga/src/v1.3.ts')
const { pointFixtures, skybergaFixtures, FIXTURE_NOW } =
  await import('../../../../../packages/skyberga/src/fixtures.ts')
const { createRoot } = await import('react-dom/client')

type Props = Parameters<typeof SkybergaHudApp>[0]
type Api = NonNullable<Props['api']>
type Snapshot = NonNullable<Awaited<ReturnType<Api['session']['getSnapshot']>>>
type Pin = NonNullable<Snapshot['pins']>[number]
type Reply = NonNullable<Snapshot['pointReply']>

const point = pointFixtures as Record<keyof typeof pointFixtures, Snapshot>
const PNG = 'data:image/png;base64,iVBORw0KGgo='
const BLOB = `${'blob'}:${ORIGIN}/6c8d0b1e-2f3a-4b5c-8d9e-0f1a2b3c4d5e`
const BLOCKS = [
  'target_protected',
  'window_changed',
  'sensitive_input',
  'target_unavailable',
  'paste_not_allowed',
] as const
const BLOCK_TEXT: Record<(typeof BLOCKS)[number], string> = {
  target_protected: 'I do not paste here: this app is protected.',
  window_changed: 'I do not paste: the window changed since your question.',
  sensitive_input: 'I do not paste: a password field is in focus.',
  target_unavailable: 'I do not paste: the place it was meant for is gone.',
  paste_not_allowed: 'I do not paste: pasting is not allowed in this place.',
}
const mounted: { unmount: () => void }[] = []
const revoked: string[] = []

URL.revokeObjectURL = (src: string) => void revoked.push(src)

afterEach(async () => {
  jest.useRealTimers()
  for (const root of mounted.splice(0)) await act(() => root.unmount())
  dom.document.body.innerHTML = ''
  revoked.length = 0
})

const settle = async () => {
  for (let turn = 0; turn < 12; turn++) await Promise.resolve()
}
const settled = (run: () => unknown) =>
  act(async () => {
    run()
    await settle()
  })

const unsubscribe = () => null

type PinCommand = Parameters<NonNullable<Api['point']>['pins']>[0]
type ReplyCommand = Parameters<NonNullable<Api['point']>['reply']>[0]

/** Main's side with Point and Ask 1.1: what it is asked, and what the test makes it answer. */
function main(
  snapshot: Snapshot,
  more: { previews?: Record<string, unknown>; point?: boolean } = {},
) {
  const clock = { now: FIXTURE_NOW }
  const session = createMemoryBridge(snapshot, { now: () => clock.now })
  const settings = createMemorySettingsBridge({ enabled: true })
  const pinCommands: PinCommand[] = []
  const replyCommands: ReplyCommand[] = []
  const asked: string[] = []
  const answers: { pins: unknown; reply: (command: ReplyCommand) => unknown } = {
    pins: { ok: true, snapshot },
    reply: (command) => ({ ...command, ok: true }),
  }
  const raw: Record<string, unknown> = {
    session,
    settings,
    getCropPreviewSrc: (ref: string) => {
      asked.push(ref)

      return Promise.resolve(more.previews?.[ref] ?? null)
    },
    onFocusRequest: () => unsubscribe,
  }

  if (more.point !== false)
    raw.point = {
      pins: (command: PinCommand) => {
        pinCommands.push(command)

        return Promise.resolve(answers.pins)
      },
      reply: (command: ReplyCommand) => {
        replyCommands.push(command)

        return Promise.resolve(answers.reply(command))
      },
    }

  return { raw, session, clock, pinCommands, replyCommands, asked, answers }
}

async function mount(side: ReturnType<typeof main>, strict = false, more: Partial<Props> = {}) {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const props: Props = {
    api: resolveSkybergaPreloadApi({ mexericaSkyberga: side.raw }),
    conversationId: 'conversation-demo',
    now: () => side.clock.now,
    onSend: () => null,
    onClose: () => null,
    onOpenSettings: () => null,
    ...more,
  }

  mounted.push(root)
  const app = createElement(SkybergaHudApp, props)

  // As the Desktop runs it: under StrictMode every effect is rehearsed once on mount.
  await settled(() => root.render(strict ? createElement(StrictMode, null, app) : app))
  const all = (selector: string) => [...container.querySelectorAll(selector)]
  const button = (name: string) =>
    all('button').find(
      (b) => b.textContent.trim() === name || b.getAttribute('aria-label') === name,
    ) as unknown as HTMLButtonElement | undefined

  return {
    container,
    all,
    button,
    later: settled,
    click: (element: HTMLElement | undefined) => settled(() => element?.click()),
    pins: () => all('[data-pin]').map((pin) => pin.textContent),
    group: () => container.querySelector('[role="group"][aria-label="Pinned targets"]'),
    reply: () => container.querySelector('[data-point-reply]'),
    // What the 1.1 parts say went wrong. The panel's own notices are not theirs.
    alerts: () =>
      all('[data-point-reply] [role="alert"], [aria-label="Pinned targets"] [role="alert"]').map(
        (note) => note.textContent,
      ),
    thumbs: () => all('img[alt^="Crop of target"]').map((img) => img.getAttribute('src')),
  }
}

const scope = { sessionId: point.preview.sessionId, generation: point.preview.generation }
const pinned = (count: number): Pin[] =>
  Array.from({ length: count }, (_, at) => ({
    pinId: `pin-${String(at + 1)}`,
    index: (at + 1) as Pin['index'],
    kind: 'ax',
    bounds: { x: 10 * at, y: 20, width: 40, height: 24 },
    appName: 'Safari',
    elementLabel: `Campo ${String(at + 1)}`,
    capturedAt: FIXTURE_NOW,
  }))
const withReply = (over: Partial<Reply>): Snapshot =>
  ({ ...point.answered, pointReply: { ...point.answered.pointReply, ...over } }) as Snapshot

test('while pointing, the pinned targets are numbered chips, with the area being dragged', async () => {
  const view = await mount(main(point.dragging))

  assert.deepEqual(view.pins(), ['#1Enviar · Safari', '#2Selected area · Safari'])
  assert.equal(view.container.querySelector('[data-pin-count]')?.textContent, '2 of 5')
  assert.equal(
    view.container.querySelector('[data-pin-count]')?.getAttribute('aria-label'),
    '2 of 5 targets pinned',
  )
  assert.equal(
    view.container.querySelector('[data-dragging]')?.textContent,
    'Dragging an area · 96 × 72 pt',
  )
  assert.equal(view.container.querySelector('[data-dragging]')?.getAttribute('role'), 'status')
  assert.equal(
    view.container.querySelector('[data-pin-hint]')?.textContent,
    'Click what you want, or drag over an area. Esc leaves.',
  )
  assert.equal(view.all('section[aria-label="Check before sending"]').length, 0)
  assert.ok(view.button('Remove target 1: Enviar, in Safari'))
  assert.ok(view.button('Remove target 2: Selected area, in Safari'))
  assert.ok(view.button('Clear the pinned targets'))
})

test('an area is called an area, whatever label main gave it; the words are in Portuguese', async () => {
  const view = await mount(main(point.dragging))

  assert.ok(
    !view.container.textContent.includes('Região'),
    'the raw label of a region is not shown',
  )
  assert.equal(SKY_PT_BR['Selected area'], 'Área selecionada')
  assert.equal(
    SKY_PT_BR['Click what you want, or drag over an area. Esc leaves.'],
    'Clique no que você quer, ou arraste sobre uma área. Esc sai.',
  )
  assert.equal(SKY_PT_BR.Copy, 'Copiar')
  assert.equal(SKY_PT_BR.Copied, 'Copiado')
  assert.equal(SKY_PT_BR['Paste into the app'], 'Colar no app')
  assert.equal(SKY_PT_BR['Open in the conversation'], 'Abrir na conversa')
  for (const reason of BLOCKS) {
    const text = SKY_PT_BR[BLOCK_TEXT[reason] as keyof typeof SKY_PT_BR]

    assert.match(text, /^Não colo/, `${reason} says, in Portuguese, that nothing is pasted`)
  }
  assert.equal(new Set(BLOCKS.map((reason) => BLOCK_TEXT[reason])).size, 5, 'one reason each')
})

test('with a crop to check, the pinned targets are inside its card, above the preview', async () => {
  const side = main(point.preview, { previews: { 'crop-demo': PNG, 'crop-area': PNG } })
  const view = await mount(side)
  const card = view.container.querySelector('section[aria-label="Check before sending"]')

  assert.ok(card?.contains(view.group()), 'inside the crop card')
  assert.equal(view.all('[data-point-pins]').length, 0, 'and not a second time outside it')
  assert.deepEqual(view.pins(), ['#1Enviar · Safari', '#2Selected area · Safari'])
  assert.ok(card.querySelector('img[alt^="Crop of what you pointed at"]'), 'with the preview')
  assert.match(card.textContent, /It only goes to .+ if you send it\./)
  assert.ok(view.container.querySelector('[data-pin-hint]'))
  assert.equal(view.container.querySelector('[data-dragging]'), null, 'no drag outside pointing')
})

test('with no pins sent, pointing at one target is exactly what it was', async () => {
  const { selection } = skybergaFixtures.confirming_crop
  const html = async (extra: object) => {
    const container = dom.document.createElement('div')
    const root = createRoot(container as unknown as HTMLElement)

    mounted.push(root)
    await settled(() =>
      root.render(
        createElement(PointAndAskCard, {
          selection,
          previewSrc: PNG,
          now: () => FIXTURE_NOW,
          onSend: () => null,
          onDiscard: () => null,
          ...extra,
        }),
      ),
    )

    return container.innerHTML.replaceAll(/_r_\w+_|«\w+»|:r\w+:/g, 'id')
  }
  const before = await html({})

  assert.equal(await html({ pins: { pins: [], dragRegion: null, pinning: true } }), before)
  assert.ok(!before.includes('Pinned targets') && !before.includes('Shift+click'))
  // And in the panel: a 1.0 snapshot draws no part of 1.1, with or without the 1.1 preload.
  for (const snapshot of [skybergaFixtures.confirming_crop, skybergaFixtures.pointing])
    for (const has of [true, false]) {
      const view = await mount(main(snapshot as Snapshot, { point: has }))

      assert.equal(view.group(), null)
      assert.equal(view.reply(), null)
      assert.equal(view.all('[data-point-pins], [data-pin-hint], [data-dragging]').length, 0)
    }
})

test('× asks main to remove that pin, and Clear all of them; the chips follow main, not the click', async () => {
  const side = main(point.dragging)
  const view = await mount(side)

  await view.click(view.button('Remove target 2: Selected area, in Safari'))
  assert.deepEqual(side.pinCommands, [{ ...scope, type: 'removePin', pinId: 'pin-area' }])
  assert.equal(view.pins().length, 2, 'nothing is taken off the page before main says so')
  await view.later(() =>
    side.session.push({ ...point.dragging, revision: 2, pins: point.dragging.pins?.slice(0, 1) }),
  )
  assert.deepEqual(view.pins(), ['#1Enviar · Safari'])
  assert.equal(view.container.querySelector('[data-pin-count]')?.textContent, '1 of 5')
  await view.click(view.button('Clear the pinned targets'))
  assert.deepEqual(side.pinCommands.at(-1), { ...scope, type: 'clearPins' })
  await view.later(() => side.session.push({ ...point.dragging, revision: 3, pins: [] }))
  assert.deepEqual(view.pins(), [])
  assert.ok(view.container.querySelector('[data-dragging]'), 'the drag is still said')
  await view.later(() =>
    side.session.push({ ...point.dragging, revision: 4, pins: [], dragRegion: null }),
  )
  assert.equal(view.group(), null, 'with no pins and no drag, nothing of 1.1 is drawn')
})

test('after pointing ended the targets still show, without the hint on how to pin more', async () => {
  const view = await mount(main({ ...point.answered, pins: point.dragging.pins } as Snapshot))

  assert.deepEqual(view.pins(), ['#1Enviar · Safari', '#2Selected area · Safari'])
  assert.equal(view.container.querySelector('[data-pin-hint]'), null, 'nothing can be pinned now')
  assert.equal(view.container.querySelector('[data-dragging]'), null)
  assert.ok(view.reply(), 'and the answer is shown with them')
})

test('at five targets the count says 5 of 5 and the limit replaces the hint', async () => {
  const four = await mount(main({ ...point.dragging, pins: pinned(4), dragRegion: null }))

  assert.equal(four.container.querySelector('[data-pin-count]')?.textContent, '4 of 5')
  assert.equal(four.container.querySelector('[data-pin-limit]'), null)
  assert.ok(four.container.querySelector('[data-pin-hint]'))
  const five = await mount(main({ ...point.dragging, pins: pinned(SKYBERGA_MAX_PINS) }))

  assert.deepEqual(
    five.pins().map((text) => text.slice(0, 2)),
    ['#1', '#2', '#3', '#4', '#5'],
  )
  assert.equal(five.container.querySelector('[data-pin-count]')?.textContent, '5 of 5')
  assert.equal(
    five.container.querySelector('[data-pin-limit]')?.textContent,
    'That is the limit of 5 targets. Remove one to pin another.',
  )
  assert.equal(five.container.querySelector('[data-pin-limit]')?.getAttribute('role'), 'status')
  assert.equal(five.container.querySelector('[data-pin-hint]'), null)
  // Six is not a list of pins: main's snapshot is refused whole and the panel keeps none of it.
  const six = main(point.dragging)

  six.raw.session = createMemoryBridge(null)
  const view = await mount(six)

  await view.later(() =>
    (six.raw.session as ReturnType<typeof createMemoryBridge>).push({
      ...point.dragging,
      pins: [...pinned(5), { ...pinned(1)[0], pinId: 'pin-6' }],
    } as never),
  )
  assert.equal(view.group(), null)
})

test('the chips are in main’s numbering, whatever order they arrive in, gaps and all', async () => {
  const [one, two, , four] = pinned(4)
  const view = await mount(main({ ...point.dragging, pins: [four, one, two] as Pin[] }))

  assert.deepEqual(
    view.pins().map((text) => text.slice(0, 2)),
    ['#1', '#2', '#4'],
  )
  assert.equal(view.container.querySelector('[data-pin-count]')?.textContent, '3 of 5')
})

test('a pin main could not remove is said, and nothing is pretended', async () => {
  const side = main(point.dragging)
  const view = await mount(side)

  Reflect.set(side.answers, 'pins', { ok: false, error: 'pin_not_found' })
  await view.click(view.button('Remove target 1: Enviar, in Safari'))
  assert.deepEqual(view.alerts(), ['That target was already gone.'])
  assert.equal(view.pins().length, 2)
  for (const answer of [{ ok: false, error: 'stale_generation' }, { ok: 'yes' }, null]) {
    Reflect.set(side.answers, 'pins', answer)
    await view.click(view.button('Clear the pinned targets'))
    assert.deepEqual(view.alerts(), ['I could not change the pinned targets. Nothing was changed.'])
    assert.equal(view.pins().length, 2)
  }
  // A new list from main starts with nothing said.
  await view.later(() =>
    side.session.push({ ...point.dragging, revision: 2, pins: point.dragging.pins?.slice(0, 1) }),
  )
  assert.deepEqual(view.alerts(), [])
})

test('a pin with a crop shows it small, by the same rules as the big preview', async () => {
  jest.useFakeTimers()
  const side = main(point.dragging, { previews: { 'crop-area': BLOB } })
  const view = await mount(side)

  assert.deepEqual(side.asked, ['crop-area'], 'only the pin that has a crop is asked for')
  assert.deepEqual(view.thumbs(), [BLOB])
  assert.equal(
    view.container
      .querySelector('img[alt="Crop of target 2"]')
      ?.closest('[data-pin]')
      ?.getAttribute('data-pin'),
    '2',
  )
  // 60 s after the pin was captured the picture is given back, seen or not.
  await view.later(() => {
    side.clock.now += CROP_TTL_MS - 1
    jest.advanceTimersByTime(CROP_TTL_MS - 1)
  })
  assert.deepEqual(revoked, [])
  await view.later(() => {
    side.clock.now += 1
    jest.advanceTimersByTime(1)
  })
  assert.deepEqual(revoked, [BLOB])
  assert.deepEqual(view.thumbs(), [])
  assert.equal(view.pins().length, 2, 'the pin itself stays: main decides when it goes')
})

test('the small crop is given back when its pin goes, and an unsafe address is never drawn', async () => {
  const side = main(point.dragging, { previews: { 'crop-area': BLOB } })
  const view = await mount(side)

  assert.deepEqual(view.thumbs(), [BLOB])
  await view.later(() =>
    side.session.push({ ...point.dragging, revision: 2, pins: point.dragging.pins?.slice(0, 1) }),
  )
  assert.deepEqual(revoked, [BLOB])
  assert.deepEqual(view.thumbs(), [])
  for (const unsafe of [
    'https://example.com/crop.png',
    'file:///Users/someone/crop.png',
    'blob:null/6c8d0b1e-2f3a-4b5c-8d9e-0f1a2b3c4d5e',
    'skyberga-crop://preview/abc',
    null,
  ]) {
    const other = await mount(main(point.dragging, { previews: { 'crop-area': unsafe } }))

    assert.deepEqual(other.thumbs(), [], String(unsafe))
    assert.equal(other.pins().length, 2)
  }
  const real = `skyberga-crop://preview/${'ab'.repeat(32)}`
  const drawn = await mount(main(point.dragging, { previews: { 'crop-area': real } }))

  assert.deepEqual(drawn.thumbs(), [real])
})

test('an answer shows with its three actions, and each asks main by name, with no text', async () => {
  const side = main(point.answered)
  const view = await mount(side)
  const reply = view.reply()

  assert.equal(reply?.getAttribute('aria-label'), 'Answer from Skyberga')
  assert.match(reply?.textContent ?? '', /Confira o pedido antes de enviar\./)
  for (const name of ['Copy', 'Paste into the app', 'Open in the conversation'])
    assert.equal(view.button(name)?.disabled, false, name)
  assert.equal(view.container.querySelector('[data-paste-blocked]'), null)
  await view.click(view.button('Open in the conversation'))
  await view.click(view.button('Copy'))
  await view.click(view.button('Paste into the app'))
  const request = { ...scope, replyId: 'reply-send' }

  assert.deepEqual(side.replyCommands, [
    { ...request, action: 'open_conversation' },
    { ...request, action: 'copy' },
    { ...request, action: 'paste_to_target' },
  ])
  assert.ok(
    side.replyCommands.every((command) => !JSON.stringify(command).includes('Confira')),
    'the page never sends the text: main has it',
  )
})

test('Copied is said only after main says it copied, and only for a moment', async () => {
  jest.useFakeTimers()
  const side = main(point.answered)
  const view = await mount(side)
  const waiting: ((value: unknown) => void)[] = []

  side.answers.reply = () => new Promise((resolve) => waiting.push(resolve))
  await view.click(view.button('Copy'))
  assert.equal(view.button('Copied'), undefined, 'asked is not done')
  assert.equal(view.button('Copy')?.disabled, true, 'one action at a time')
  assert.equal(view.button('Paste into the app')?.disabled, true)
  await view.later(() => waiting[0]?.({ ...side.replyCommands[0], ok: true }))
  assert.ok(view.button('Copied'))
  assert.equal(
    view.container.querySelector('[data-point-reply] [role="status"]')?.textContent,
    'Copied',
  )
  assert.equal(view.button('Paste into the app')?.disabled, false)
  await view.later(() => jest.advanceTimersByTime(REPLY_FEEDBACK_MS - 1))
  assert.ok(view.button('Copied'))
  await view.later(() => jest.advanceTimersByTime(1))
  assert.ok(view.button('Copy'), 'then the button is itself again')
  assert.equal(view.button('Copied'), undefined)
})

test('an action main did not do is said, and never shown as done', async () => {
  const failures: [unknown, string][] = [
    [{ ok: false, reason: 'comm_error' }, 'I could not reach Mexerica. Nothing was done.'],
    [
      { ok: false, reason: 'stale_reply' },
      'This is no longer the current answer. Nothing was done.',
    ],
    [
      { ok: false, reason: 'stale_generation' },
      'This is no longer the current answer. Nothing was done.',
    ],
    [
      { ok: false, reason: 'policy_denied' },
      'Mexerica does not allow this here. Nothing was done.',
    ],
    // Answers that are not answers: no yes was said, so nothing is shown as done.
    [{ ok: true }, 'I could not reach Mexerica. Nothing was done.'],
    [{ ok: true, replyId: 'another-reply' }, 'I could not reach Mexerica. Nothing was done.'],
    [{ ok: true, action: 'open_conversation' }, 'I could not reach Mexerica. Nothing was done.'],
    [{ ok: false, reason: 'window_changed' }, 'I could not reach Mexerica. Nothing was done.'],
    ['copied', 'I could not reach Mexerica. Nothing was done.'],
  ]

  for (const [answer, said] of failures) {
    const side = main(point.answered)
    const view = await mount(side)

    side.answers.reply = (command) =>
      typeof answer === 'object' && answer !== null && Object.keys(answer).length > 1
        ? { ...command, ...answer }
        : answer
    await view.click(view.button('Copy'))
    assert.deepEqual(view.alerts(), [said], JSON.stringify(answer))
    assert.equal(view.button('Copied'), undefined, 'never Copied')
    assert.equal(view.button('Copy')?.disabled, false, 'and it can be asked again')
  }
  const side = main(point.answered)
  const view = await mount(side)

  side.answers.reply = () => Promise.reject(new Error('transport'))
  await view.click(view.button('Paste into the app'))
  assert.deepEqual(view.alerts(), ['I could not reach Mexerica. Nothing was done.'])
  assert.equal(view.button('Pasted'), undefined)
})

test('Paste says Pasted only when main pasted; each of its five refusals is said in words', async () => {
  const ok = main(point.answered)
  const done = await mount(ok)

  await done.click(done.button('Paste into the app'))
  assert.ok(done.button('Pasted'))
  assert.deepEqual(done.alerts(), [])
  for (const reason of BLOCKS) {
    const side = main(point.answered)
    const view = await mount(side)

    side.answers.reply = (command) => ({ ...command, ok: false, reason })
    await view.click(view.button('Paste into the app'))
    assert.equal(view.button('Pasted'), undefined, `${reason}: never Pasted`)
    assert.deepEqual(view.alerts(), [`${BLOCK_TEXT[reason]} Nothing was pasted.`])
    assert.equal(
      view.container.querySelector('[data-paste-blocked]')?.getAttribute('data-paste-blocked'),
      reason,
    )
    assert.equal(view.button('Paste into the app')?.disabled, true, 'and it is not offered again')
    await view.click(view.button('Paste into the app'))
    assert.equal(side.replyCommands.length, 1)
    assert.equal(view.button('Copy')?.disabled, false, 'copying is still there')
  }
})

test('when main says pasting is not safe, the button is off from the start and says why', async () => {
  for (const reason of BLOCKS) {
    const side = main(withReply({ canPasteToTarget: false, pasteBlockedReason: reason }))
    const view = await mount(side)
    const paste = view.button('Paste into the app')
    const note = view.container.querySelector('[data-paste-blocked]')

    assert.equal(paste?.disabled, true, reason)
    assert.equal(note?.textContent, BLOCK_TEXT[reason])
    assert.equal(paste?.getAttribute('aria-describedby'), note?.id, 'the reason names the button')
    assert.equal(note?.getAttribute('role'), null, 'known from the start: written, not shouted')
    await view.click(paste)
    assert.deepEqual(side.replyCommands, [], 'a paste that is off is never asked for')
    assert.equal(view.button('Copy')?.disabled, false)
    assert.equal(view.button('Open in the conversation')?.disabled, false)
  }
  // The fixture, and a block that came with no reason: still off, still said.
  const fixture = await mount(main(point.blocked))

  assert.equal(
    fixture.container.querySelector('[data-paste-blocked]')?.textContent,
    BLOCK_TEXT.window_changed,
  )
  const { pasteBlockedReason: _none, ...silent } = point.blocked.pointReply as Reply & {
    pasteBlockedReason?: string
  }
  const unnamed = await mount(main({ ...point.blocked, pointReply: silent } as Snapshot))

  assert.equal(unnamed.button('Paste into the app')?.disabled, true)
  assert.equal(
    unnamed.container.querySelector('[data-paste-blocked]')?.textContent,
    BLOCK_TEXT.paste_not_allowed,
  )
})

test('a new answer starts clean: what was said of the last one does not carry over', async () => {
  const side = main(point.answered)
  const view = await mount(side)

  side.answers.reply = (command) => ({ ...command, ok: false, reason: 'sensitive_input' })
  await view.click(view.button('Paste into the app'))
  assert.equal(view.button('Paste into the app')?.disabled, true)
  await view.later(() =>
    side.session.push({
      ...point.answered,
      revision: 2,
      pointReply: { ...point.answered.pointReply, id: 'reply-next', text: 'Outra resposta.' },
    } as Snapshot),
  )
  assert.match(view.reply()?.textContent ?? '', /Outra resposta\./)
  assert.equal(view.button('Paste into the app')?.disabled, false)
  assert.deepEqual(view.alerts(), [])
  side.answers.reply = (command) => ({ ...command, ok: true })
  await view.click(view.button('Copy'))
  assert.equal(side.replyCommands.at(-1)?.replyId, 'reply-next')
  // And when main takes the answer away, the card goes with it.
  await view.later(() => side.session.push({ ...point.answered, revision: 3, pointReply: null }))
  assert.equal(view.reply(), null)
})

test('the answer is text and only text, whatever it contains', async () => {
  const text = '<img src=x onerror="alert(1)"> **negrito**\n<script>1</script>'
  const view = await mount(main(withReply({ text })))

  assert.equal(view.reply()?.querySelectorAll('script, img[src="x"], b, strong').length, 0)
  assert.ok(view.reply()?.textContent.includes(text))
})

test('on a preload without 1.1 the targets and the answer are shown, with nothing to press', async () => {
  const pins = await mount(main(point.dragging, { point: false }))

  assert.deepEqual(pins.pins(), ['#1Enviar · Safari', '#2Selected area · Safari'])
  assert.equal(pins.all('[data-pin] button').length, 0)
  assert.equal(pins.button('Clear the pinned targets'), undefined)
  const answer = await mount(main(point.answered, { point: false }))

  assert.match(answer.reply()?.textContent ?? '', /Confira o pedido antes de enviar\./)
  assert.equal(answer.reply()?.querySelectorAll('button').length, 0)
  // Half of it is none of it.
  const half = main(point.answered)

  Reflect.deleteProperty(half.raw.point as object, 'reply')
  assert.equal((await mount(half)).reply()?.querySelectorAll('button').length, 0)
})

test('the reply card alone: with no way to ask, it offers nothing; a stray answer is not a yes', async () => {
  const container = dom.document.createElement('div')
  const root = createRoot(container as unknown as HTMLElement)
  const reply = point.answered.pointReply as Reply
  const asked: string[] = []

  dom.document.body.append(container)
  mounted.push(root)
  await settled(() => root.render(createElement(PointReplyCard, { reply })))
  assert.equal(container.querySelectorAll('button').length, 0)
  await settled(() =>
    root.render(
      createElement(PointReplyCard, {
        reply,
        onAction: (action) => {
          asked.push(action)

          return Promise.resolve({ ok: 'yes' } as never)
        },
      }),
    ),
  )
  const copy = [...container.querySelectorAll('button')].find((b) => b.textContent === 'Copy')

  await settled(() => (copy as unknown as HTMLElement).click())
  assert.deepEqual(asked, ['copy'])
  assert.ok(![...container.querySelectorAll('button')].some((b) => b.textContent === 'Copied'))
})

// The Desktop runs under StrictMode, where React mounts, unmounts and mounts every effect.
test('under StrictMode the reply card still hears main: Copied, Pasted, and Open ends', async () => {
  jest.useFakeTimers()
  const container = dom.document.createElement('div')
  const root = createRoot(container as unknown as HTMLElement)
  const reply = point.answered.pointReply as Reply
  const asked: string[] = []
  const button = (name: string) =>
    [...container.querySelectorAll('button')].find((b) => b.textContent === name) as unknown as
      HTMLButtonElement | undefined
  const click = (name: string) => settled(() => button(name)?.click())
  const card = createElement(PointReplyCard, {
    reply,
    onAction: (action) => {
      asked.push(action)

      return Promise.resolve({ ok: true })
    },
  })

  dom.document.body.append(container)
  mounted.push(root)
  await settled(() => root.render(createElement(StrictMode, null, card)))
  await click('Copy')
  assert.ok(button('Copied'), 'main said it copied, and the card says so')
  assert.equal(button('Paste into the app')?.disabled, false, 'no action is left hanging')
  await settled(() => jest.advanceTimersByTime(REPLY_FEEDBACK_MS))
  assert.ok(button('Copy'))
  await click('Paste into the app')
  assert.ok(button('Pasted'))
  await settled(() => jest.advanceTimersByTime(REPLY_FEEDBACK_MS))
  await click('Open in the conversation')
  assert.deepEqual(asked, ['copy', 'paste_to_target', 'open_conversation'])
  for (const name of ['Copy', 'Paste into the app', 'Open in the conversation'])
    assert.equal(button(name)?.disabled, false, `${name} can be asked again`)
})

test('under StrictMode, in the panel: the actions answer, a refused paste is said, pins are asked once', async () => {
  const side = main(point.answered)
  const view = await mount(side, true)

  await view.click(view.button('Copy'))
  assert.ok(view.button('Copied'))
  side.answers.reply = (command) => ({ ...command, ok: false, reason: 'window_changed' })
  await view.click(view.button('Paste into the app'))
  assert.equal(view.button('Pasted'), undefined)
  assert.deepEqual(view.alerts(), [`${BLOCK_TEXT.window_changed} Nothing was pasted.`])
  assert.equal(view.button('Paste into the app')?.disabled, true)
  assert.equal(view.button('Open in the conversation')?.disabled, false)
  assert.equal(side.replyCommands.length, 2)
  const pinning = main({ ...point.preview, pins: pinned(2) } as Snapshot)
  const chips = await mount(pinning, true)

  await chips.click(chips.button('Clear'))
  assert.deepEqual(
    pinning.pinCommands.map((command) => command.type),
    ['clearPins'],
  )
})

// ---- Contract 1.2: in Background an answer is never pasted into the app.
const BACKGROUND_PASTE =
  'In Background mode I do not paste into the app. Copy it, or switch to Act.'

test('in Background, Paste is off and says why, whatever main said; Copy and Open still work', async () => {
  // Main says pasting is fine. The mode does not paste, so it is not offered all the same.
  const side = main({ ...point.answered, mode: 'background' } as Snapshot)
  const view = await mount(side)
  const paste = view.button('Paste into the app')
  const note = view.container.querySelector('[data-paste-blocked]')

  assert.ok(view.reply(), 'the answer itself is shown')
  assert.equal(paste?.disabled, true)
  assert.equal(note?.getAttribute('data-paste-blocked'), 'background')
  assert.equal(note?.textContent, BACKGROUND_PASTE)
  assert.equal(paste?.getAttribute('aria-describedby'), note?.id)
  assert.equal(
    SKY_PT_BR[BACKGROUND_PASTE],
    'No Segundo plano eu não colo no app. Copie, ou mude para Agir.',
  )
  await view.click(paste)
  paste?.removeAttribute('disabled')
  await view.click(paste)
  assert.deepEqual(side.replyCommands, [], 'a paste is never asked of main in Background')
  assert.equal(view.button('Pasted'), undefined)
  await view.click(view.button('Copy'))
  await view.click(view.button('Open in the conversation'))
  assert.deepEqual(
    side.replyCommands.map((c) => c.action),
    ['copy', 'open_conversation'],
  )
})

test('in Background the reason shown is the mode’s, not one of the five refusals of main', async () => {
  for (const reason of BLOCKS) {
    const blocked = withReply({ canPasteToTarget: false, pasteBlockedReason: reason })
    const view = await mount(main({ ...blocked, mode: 'background' } as Snapshot))
    const notes = view.all('[data-paste-blocked]')

    assert.equal(notes.length, 1, 'one reason, not two')
    assert.equal(notes[0]?.textContent, BACKGROUND_PASTE)
    assert.equal(view.button('Paste into the app')?.disabled, true)
  }
})

test('Show me and Act offer the paste exactly as before', async () => {
  for (const mode of ['show', 'act'] as const) {
    const side = main({ ...point.answered, mode } as Snapshot)
    const view = await mount(side)

    assert.equal(view.button('Paste into the app')?.disabled, false, mode)
    assert.equal(view.container.querySelector('[data-paste-blocked]'), null, mode)
    await view.click(view.button('Paste into the app'))
    assert.deepEqual(
      side.replyCommands.map((c) => c.action),
      ['paste_to_target'],
      mode,
    )
  }
})

test('the reply card alone, told it is in Background, asks its host for no paste', async () => {
  const container = dom.document.createElement('div')
  const root = createRoot(container as unknown as HTMLElement)
  const reply = point.answered.pointReply as Reply
  const asked: string[] = []
  const onAction = (action: ReplyCommand['action']) => {
    asked.push(action)

    return Promise.resolve({ ok: true } as never)
  }

  dom.document.body.append(container)
  mounted.push(root)
  await settled(() =>
    root.render(
      createElement(
        StrictMode,
        null,
        createElement(PointReplyCard, { reply, mode: 'background', onAction }),
      ),
    ),
  )
  const named = (name: string) =>
    [...container.querySelectorAll('button')].find(
      (b) => b.textContent === name,
    ) as unknown as HTMLButtonElement

  named('Paste into the app').removeAttribute('disabled')
  await settled(() => named('Paste into the app').click())
  await settled(() => named('Copy').click())
  assert.deepEqual(asked, ['copy'])
})

test('the bar says how to point beside its button, the example once, and each problem with a way out', async () => {
  const { NO_ACTIVITY } = await import('./bar-view.ts')
  const { POINT_PROBLEMS } = await import('../../../../../packages/skyberga/src/bar.ts')
  const acts: string[] = []
  const show = (snapshot: Snapshot, help?: object) =>
    mount(main(snapshot), false, {
      bar: {
        update: { ...NO_ACTIVITY, ...(help && { point: help as never }) },
        onMove() {},
        onPoint: (act) => void acts.push(act),
      },
    })
  const idle = skybergaFixtures.idle as Snapshot
  const opened = async (help: object) => {
    const view = await show(idle, help)

    await settled(() =>
      view.container.querySelector<HTMLButtonElement>('[data-bar-say]' as never)?.click(),
    )

    return view
  }
  const how = await opened({ problem: null, lesson: false })

  assert.match(how.container.textContent, /Hold Control \+ Shift and click what you want\./)
  assert.ok(!how.container.textContent.includes('For example'))
  await settled(() => how.button('Point')?.click())
  const first = await opened({ problem: null, lesson: true })

  assert.match(first.container.textContent, /For example: click a button and ask/)
  await settled(() => first.button('Got it')?.click())
  for (const problem of POINT_PROBLEMS) {
    const view = await show(idle, { problem, lesson: false })
    const system = problem === 'accessibility' || problem === 'screen'

    assert.ok(view.container.querySelector(`[data-point-help="${problem}"] [role="alert"]`))
    await settled(() => view.button(system ? 'Open System Settings' : 'Point')?.click())
  }
  assert.deepEqual(acts, ['start', 'seen', 'fix', 'fix', 'start', 'start', 'start', 'start'])
  const pointing = await show(point.dragging)

  assert.match(
    pointing.container.textContent,
    /Click what you want, or drag over an area\. Esc leaves\./,
  )
})

test('a message left to the person says why, over everything else, with the way to allow it', async () => {
  const { NO_ACTIVITY } = await import('./bar-view.ts')
  const acts: string[] = []
  const view = await mount(main(skybergaFixtures.idle as Snapshot), false, {
    bar: {
      update: {
        ...NO_ACTIVITY,
        needs: 'Something else',
        point: { problem: 'screen', lesson: false, unseen: true },
      },
      onMove() {},
      onPoint: (act) => void acts.push(act),
    },
  })

  assert.match(
    view.container.querySelector('[data-bar-unseen] [role="alert"]' as never)!.textContent,
    /whether something goes with the message/,
  )
  assert.equal(view.container.querySelector('[data-point-help]'), null)
  await settled(() => view.button('Open System Settings')?.click())
  await settled(() => view.button('Got it')?.click())
  assert.deepEqual(acts, ['fix', 'seen'])
})
