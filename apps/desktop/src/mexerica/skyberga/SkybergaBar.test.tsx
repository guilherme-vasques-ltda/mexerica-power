// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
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

const { SkybergaHudApp } = await import('./SkybergaHudApp')
const { SkybergaBar } = await import('./SkybergaBar')
const { HudErrorBoundary } = await import('./HudErrorBoundary')
const { BAR_SHRINK_MS } = await import('./useBarShape.ts')
const { CLICK_GUARD_MS } = await import('./useClickGuard.ts')
const { NO_ACTIVITY, barView } = await import('./bar-view.ts')
const { BAR_LOCALES, BAR_PT_BR } = await import('./copy.bar.ts')
const { createMemoryBridge } = await import('./memory-bridge.ts')
const { createMemorySettingsBridge } = await import('./memory-settings.ts')
const { resolveSkybergaPreloadApi } = await import('./preload-adapter.ts')
const { LOCALES } = await import('../../i18n/languages.ts')
const { skybergaFixtures } = await import('../../../../../packages/skyberga/src/fixtures.ts')
const { createRoot } = await import('react-dom/client')

type Props = Parameters<typeof SkybergaHudApp>[0]
type Update = NonNullable<Props['bar']>['update']
type Snapshot = NonNullable<Parameters<typeof barView>[0]['snapshot']>

const fixtures = skybergaFixtures as unknown as Record<string, Snapshot>
const paused = (pauseReason: string) =>
  ({ ...fixtures.paused_human, pauseReason, canResume: true }) as Snapshot
const roots: ReturnType<typeof createRoot>[] = []

afterEach(async () => {
  jest.useRealTimers()
  for (const root of roots.splice(0)) await act(() => root.unmount())
  dom.document.body.innerHTML = ''
})

const settle = async () => {
  for (let turn = 0; turn < 12; turn++) await Promise.resolve()
}

async function mount(
  snapshot: Snapshot | null,
  update: Partial<Update> = {},
  onPoint?: (act: string) => void,
) {
  const container = dom.document.createElement('div')
  const session = createMemoryBridge(snapshot)
  const commands: string[] = []
  const moves: string[] = []
  const proofs: unknown[] = []
  const sent: unknown[] = []
  const focus = new Set<(target: unknown) => void>()
  const raw = {
    session: {
      ...session,
      command: (command: Parameters<typeof session.command>[0]) => {
        commands.push(command.type)

        return session.command(command)
      },
    },
    settings: createMemorySettingsBridge({ enabled: true }),
    getCropPreviewSrc: async () => null,
    onFocusRequest: (listener: (target: unknown) => void) => {
      focus.add(listener)

      return () => focus.delete(listener)
    },
  }
  const root = createRoot(container as unknown as HTMLElement)
  const api = resolveSkybergaPreloadApi({ mexericaSkyberga: raw })

  dom.document.body.append(container)
  roots.push(root)
  const render = (next: Partial<Update>) =>
    act(async () => {
      root.render(
        createElement(SkybergaHudApp, {
          api,
          conversationId: 'c',
          onSend: (text, _back, about) => void sent.push([text, about]),
          onClose: () => void commands.push('close'),
          onOpenSettings: () => {},
          bar: {
            update: { ...NO_ACTIVITY, ...next },
            onMove: (move) => moves.push(move),
            onProof: (value) => proofs.push(value),
            onPoint,
          },
        }),
      )
      await settle()
    })

  await render(update)
  const bar = () => container.querySelector('[data-skyberga-bar]')!
  const button = (name: string) =>
    [...container.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === name)

  return {
    container,
    commands,
    proofs,
    sent,
    moves,
    render,
    bar,
    button,
    shape: () => bar().getAttribute('data-skyberga-bar'),
    /** A click on the words of the pill. */
    open: () =>
      act(async () => {
        container.querySelector<HTMLButtonElement>('[data-bar-say]' as never)?.click()
        await settle()
      }),
    click: (name: string) =>
      act(async () => {
        button(name)?.click()
        await settle()
      }),
    fire: (type: string, more: object = {}, on: () => unknown = bar) =>
      act(async () => {
        ;(on() as Element).dispatchEvent(
          new dom.PointerEvent(type, { bubbles: true, button: 0, ...more }) as unknown as Event,
        )
        await settle()
      }),
    push: (next: Snapshot) =>
      act(async () => {
        session.push(next)
        await settle()
      }),
    ask: (target: string) =>
      act(async () => {
        focus.forEach((listener) => listener(target))
        await settle()
      }),
    wait: (ms: number) =>
      act(async () => {
        jest.advanceTimersByTime(ms)
        await settle()
      }),
  }
}

test('every word of the bar is in the 21 languages', () => {
  const holes = (text: string) => [...text.matchAll(/\{\w+\}/g)].map(String)

  for (const { code } of LOCALES) {
    if (code === 'en') continue
    assert.deepEqual(Object.keys(BAR_LOCALES[code]).sort(), Object.keys(BAR_PT_BR).sort(), code)
    for (const [key, text] of Object.entries(BAR_LOCALES[code])) {
      assert.ok(text.trim(), `${code}: ${key}`)
      assert.deepEqual(holes(text), holes(key), `${code}: ${key}`)
    }
    const idle = barView({ snapshot: fixtures.idle!, language: code })

    assert.equal(idle.title, BAR_LOCALES[code].Ready, `${code}: the bar uses its own words`)
  }
})

test('the question names the thing, and each button answers only this question', async () => {
  for (const [kind, to, asks] of [
    ['send', 'Ana', 'Send to Ana?'],
    ['send', null, 'Send?'],
    ['delete', 'teste.txt', 'Delete teste.txt?'],
    ['pay', '$50 to the Store', 'Pay $50 to the Store?'],
    ['approve', 'Approve (8)', 'Press “Approve (8)”?'],
  ] as const) {
    const ending = {
      kind,
      to,
      what: 'other',
      id: crypto.randomUUID(),
      check: crypto.randomUUID(),
    } as const
    const r = await mount(fixtures.idle!, { ending })
    const at = (name: string) => () => r.container.querySelector(`button[data-bar-${name}]`)!

    assert.notEqual(r.shape(), 'small')
    assert.ok(r.button('Stop'))
    assert.equal(r.container.querySelector('[data-bar-question]')?.textContent, asks)
    assert.deepEqual(r.proofs, [])
    await r.fire('click', {}, at('yes'))
    await r.fire('click', {}, at('cancel'))
    assert.deepEqual(r.proofs, [
      { type: 'holdYes', id: ending.id },
      { type: 'holdCancel', id: ending.id },
    ])
    await r.render({ ending: null })
    assert.equal(at('yes')(), null)
    assert.deepEqual(r.commands, [])
  }
})

test('each button says what it does, and the message shows as it will go', async () => {
  const base = { to: 'Team', id: crypto.randomUUID(), check: crypto.randomUUID() }

  for (const [kind, what, no, yes] of [
    ['send', 'message', "Don't send", 'Send message'],
    ['send', 'form', "Don't send", 'Send'],
    ['delete', 'file', "Don't delete", 'Delete'],
    ['pay', 'form', "Don't pay", 'Pay'],
    ['approve', 'other', 'No', 'Yes'],
  ] as const) {
    const r = await mount(fixtures.idle!, { ending: { ...base, kind, what } })
    const words = (name: string) =>
      r.container.querySelector(`[data-bar-${name}]`)?.textContent ?? null

    assert.deepEqual([words('cancel'), words('yes'), words('message')], [no, yes, null])
  }
  const ending = { ...base, kind: 'send', what: 'message' } as const
  const r = await mount(fixtures.idle!, { ending: { ...ending, message: 'Good\nmorning!' } })
  const shown = () => r.container.querySelector('[data-bar-message]')?.textContent

  assert.equal(shown(), '“Good\nmorning!”')
  await r.render({ ending: { ...ending, message: null } })
  assert.equal(shown(), 'It has a password or a code. Check it in the window.')
  // What the form of one field takes is not a message: all of it shows, as the page has it.
  // Each line after the field says what it is, and a line the page has nothing for is left out.
  const form = { ...base, kind: 'send', what: 'form', to: 'lab.test' } as const
  const lines = () =>
    Array.from(
      r.container.querySelector('[data-bar-form]')?.children ?? [],
      (line) => line.textContent,
    )

  await r.render({ ending: { ...form, message: 'Matrícula: 12345\nmarço\n\nEmitir' } })
  assert.deepEqual(lines(), ['Matrícula: 12345', 'Option: março', 'Button: Emitir'])
  assert.equal(r.container.querySelector('[data-bar-yes]')?.textContent, 'Send')
  assert.equal(r.container.querySelector('[data-bar-all]'), null)
  await r.render({
    ending: { ...form, message: 'Nome: Ana\nelogio · manhã\nEnviar cópia\nEnviar' },
  })
  assert.deepEqual(lines(), [
    'Nome: Ana',
    'Option: elogio · manhã',
    'Ticked: Enviar cópia',
    'Button: Enviar',
  ])
  // A record with one field corrected: the others that go with it each have their line.
  await r.render({
    ending: { ...form, message: 'Telefone: 4390\nNome: Nair\nCidade: Recife\n\n\nSalvar' },
  })
  assert.deepEqual(lines(), ['Telefone: 4390', 'Nome: Nair', 'Cidade: Recife', 'Button: Salvar'])
  // A name that breaks the line itself: nothing tells the lines apart, so they show as they came.
  await r.render({ ending: { ...form, message: 'Nome: Ana\nterça\nde manhã\n\nEnviar' } })
  assert.deepEqual(lines(), ['Nome: Ana', 'terça', 'de manhã', 'Enviar'])
})

test('a new question waits for its buttons to stay visible through a frame after a resize', async () => {
  const ending = {
    kind: 'send',
    what: 'message',
    to: 'Bia',
    id: crypto.randomUUID(),
    check: crypto.randomUUID(),
  } as const
  const original = {
    frame: globalThis.requestAnimationFrame,
    cancel: globalThis.cancelAnimationFrame,
    hit: dom.document.elementFromPoint,
    height: dom.innerHeight,
  }
  const callbacks = new Map<number, FrameRequestCallback>()
  let id = 0
  const frame = () => {
    for (const [key, callback] of [...callbacks]) {
      callbacks.delete(key)
      callback(performance.now())
    }
  }

  globalThis.requestAnimationFrame = (callback) => {
    callbacks.set(++id, callback)

    return id
  }
  globalThis.cancelAnimationFrame = (key) => callbacks.delete(key)
  try {
    const r = await mount(fixtures.idle!, { ending })
    const parts = [
      '[data-bar-title]',
      '[data-bar-end]',
      '[data-bar-question]',
      '[data-bar-cancel]',
      '[data-bar-yes]',
    ].map((selector) => r.container.querySelector(selector)!)
    let top = 62
    let covered = false

    parts.forEach((part, index) => {
      part.checkVisibility = () => true
      part.getBoundingClientRect = () => new dom.DOMRect(index * 32, index < 2 ? 8 : top, 24, 24)
    })
    dom.document.elementFromPoint = (x) => (covered ? null : parts[Math.floor(x / 32)]!)
    dom.innerHeight = 45
    frame()
    dom.innerHeight = 98
    frame()
    assert.deepEqual(r.proofs, [], 'the first unobstructed layout has not been painted yet')
    dom.innerHeight = 102
    frame()
    assert.deepEqual(r.proofs, [], 'the window is still resizing')
    top += 4
    frame()
    assert.deepEqual(r.proofs, [], 'the button is still moving')
    covered = true
    frame()
    covered = false
    frame()
    assert.deepEqual(r.proofs, [], 'movement or a cover restarts the check')
    frame()
    assert.deepEqual(r.proofs, [
      { type: 'holdShown', id: ending.id, check: ending.check, x: 140, y: 78 },
    ])
    await r.render({ ending: { ...ending, check: crypto.randomUUID() } })
    frame()
    await r.render({ ending: null })
    frame()
    assert.equal(r.proofs.length, 1)
  } finally {
    globalThis.requestAnimationFrame = original.frame
    globalThis.cancelAnimationFrame = original.cancel
    dom.document.elementFromPoint = original.hit
    dom.innerHeight = original.height
  }
})

test('a question counts as seen also while the person writes in the pill', async () => {
  const { checkVisibility, getBoundingClientRect } = dom.Element.prototype
  const hit = dom.document.elementFromPoint
  const parts: unknown[] = []

  dom.Element.prototype.checkVisibility = () => true
  dom.Element.prototype.getBoundingClientRect = function () {
    if (!parts.includes(this)) parts.push(this)

    return new dom.DOMRect(parts.indexOf(this) * 32, 8, 24, 24)
  }
  dom.document.elementFromPoint = (x) => parts[Math.floor(x / 32)] as never
  try {
    for (const writing of [false, true]) {
      const r = await mount(fixtures.idle!)
      const id = crypto.randomUUID()
      const check = crypto.randomUUID()

      if (writing) await r.open()
      assert.equal(r.container.querySelector('input') !== null, writing)
      await r.render({ ending: { kind: 'delete', what: 'file', to: 'report.txt', id, check } })
      await act(() => new Promise((resolve) => setTimeout(resolve, 80)))
      assert.deepEqual(
        r.proofs.map(({ type }) => type),
        ['holdShown'],
      )
    }
  } finally {
    Object.assign(dom.Element.prototype, { checkVisibility, getBoundingClientRect })
    dom.document.elementFromPoint = hit
  }
})

test('a delete asked with the words of a notice does not say it is unknown', async () => {
  const asks = { kind: 'delete', what: 'other', to: null } as const
  const shown = async (message?: string) =>
    (
      await mount(fixtures.idle!, {
        ending: { ...asks, id: crypto.randomUUID(), check: crypto.randomUUID(), message },
      })
    ).bar().textContent

  assert.match(
    await shown('Delete 12 files for good?'),
    /^(?!.*I could not tell).*Delete 12 files/s,
  )
  assert.match(await shown(), /I could not tell what will be deleted/)
})

test('what is written says which question was there when it began', async () => {
  const r = await mount(fixtures.idle!)
  const ask = async () => {
    const id = crypto.randomUUID()

    await r.render({ ending: { kind: 'send', what: 'message', to: 'Ana', id, check: id } })

    return id
  }
  const box = () => r.container.querySelector('input')!
  const type = (text: string) =>
    act(() => {
      Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')?.set?.call(
        box(),
        text,
      )
      box().dispatchEvent(new dom.Event('input', { bubbles: true }))
    })
  const enter = () =>
    act(() => {
      box().dispatchEvent(new dom.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    })

  await r.open()
  await type('y')
  const first = await ask()

  await type('yes')
  await enter()
  await r.open()
  await type('y')
  const second = await ask()

  await type('yes')
  await enter()
  await r.open()
  await type('yes')
  await enter()
  assert.deepEqual(r.sent, [
    ['yes', undefined],
    ['yes', first],
    ['yes', second],
  ])
})

test('a paused session never shows the question', async () => {
  const ending = {
    kind: 'delete',
    what: 'file',
    to: null,
    id: crypto.randomUUID(),
    check: crypto.randomUUID(),
  } as const
  const r = await mount(fixtures.idle!, { ending })

  assert.match(r.bar().textContent, /Delete\?/)
  assert.equal(r.container.querySelectorAll('[data-bar-ending]').length, 1)
  const other = await mount(paused('manual'), { ending })

  assert.equal(other.container.querySelector('[data-bar-ending]'), null)
  assert.ok(other.button('Continue'))
})

test('it says that it works, and on what', () => {
  const says = (snapshot: Snapshot, update: Partial<Update> = {}) => {
    const view = barView({ snapshot, update: { ...NO_ACTIVITY, ...update }, language: 'pt-BR' })

    return [view.title, view.detail]
  }
  const acting = (action: string) => ({ ...fixtures.acting, action }) as Snapshot

  for (const [action, doing] of [
    ['type_text', 'Digitando'],
    ['click', 'Clicando'],
    ['browser_navigate', 'Abrindo'],
    ['scroll', 'Rolando'],
  ] as const)
    assert.deepEqual(says(acting(action)), ['Trabalhando', `${doing} · Safari`])
  assert.deepEqual(says(fixtures.idle!, { step: 'Preenchendo o cadastro' }), [
    'Trabalhando',
    'Preenchendo o cadastro',
  ])
})

test('the voice of this Mac says its state in the pill, and never hides what matters more', () => {
  type Voice = NonNullable<Update['voice']>
  const said = (
    voice: Voice,
    snapshot = fixtures.idle!,
    more: Partial<Update> = {},
    name = 'berga',
  ) => {
    const { phase, short, detail, hears } = barView({
      snapshot,
      update: { ...NO_ACTIVITY, ...more, voice },
      name,
      language: 'en',
    })

    return [phase, short, detail, hears]
  }
  const open = { mic: 'open' } as const
  const closed = { mic: 'closed' } as const

  assert.deepEqual(said({ state: 'sleeping', ...open }), [
    'sleeping',
    'Sleeping',
    'Say “Hey, Berga”.',
    true,
  ])
  assert.equal(said({ state: 'sleeping', ...open }, undefined, {}, 'Nina')[2], 'Say “Nina”.')
  assert.deepEqual(said({ state: 'listening', ...open }), [
    'listening',
    'Listening',
    'Go ahead.',
    true,
  ])
  assert.deepEqual(said({ state: 'speaking', ...closed }), ['speaking', 'Speaking', null, false])
  assert.deepEqual(said({ state: 'mic-off', ...closed, reason: 'missing' }), [
    'mic-off',
    'Microphone off',
    'You can still type.',
    false,
  ])
  assert.deepEqual(said({ state: 'blocked', ...closed, missing: 'microphone' }), [
    'blocked',
    'Permission missing',
    'Microphone',
    false,
  ])
  // Called over the work in course, it says it is listening and keeps the step in view.
  const work = { step: 'Typing in TextEdit' }

  assert.deepEqual(said({ state: 'listening', ...open }, fixtures.acting, work).slice(0, 3), [
    'listening',
    'Listening',
    'Typing in TextEdit',
  ])
  for (const state of ['understanding', 'sleeping', 'mic-off', 'blocked'] as const)
    assert.equal(said({ state, ...open }, fixtures.acting, work)[0], 'working', state)
  for (const state of ['listening', 'speaking', 'sleeping'] as const) {
    assert.equal(said({ state, ...open }, paused('userInput'))[0], 'paused')
    assert.equal(said({ state, ...open }, undefined, { needs: 'Sign in' })[0], 'asking')
  }
})

test('it shows what Live is sending whatever Skyberga is doing', () => {
  const live = (mic: string, screen: string) =>
    ({
      view: {
        phase: 'listening',
        media: [
          { kind: 'mic', state: mic },
          { kind: 'screen', state: screen },
        ],
      },
      captions: {},
      setup: null,
      error: null,
      preparingVoiceConnection: false,
    }) as unknown as NonNullable<Parameters<typeof barView>[0]['live']>
  const onAir = (mic: string, screen: string) =>
    barView({ snapshot: fixtures.acting!, live: live(mic, screen) }).onAir

  assert.deepEqual(onAir('live', 'live'), { mic: true, screen: true })
  assert.deepEqual(onAir('muted', 'live'), { mic: false, screen: true })
  assert.deepEqual(barView({ snapshot: fixtures.acting! }).onAir, { mic: false, screen: false })
  // What is said to Live does not pause, so the bar never offers it as a way to stop.
  const scrolling = (mic: string, hearsStop = false) =>
    barView({
      snapshot: { ...fixtures.acting!, action: 'scroll' } as typeof fixtures.acting,
      live: live(mic, 'live'),
      update: { ...NO_ACTIVITY, hold: true, hearsStop },
      language: 'pt-BR',
    })

  for (const mic of ['live', 'muted']) {
    assert.equal(scrolling(mic).detail, 'Esc duas vezes pausa. Parar encerra.')
  }
  // The microphone of this Mac does act on it.
  assert.equal(scrolling('muted', true).detail, 'Rolando · Safari… diga “pare”')
})

test('a pause says what Continue also puts back on the air', () => {
  const back = (reason: string, comesBack: 'mic' | 'both' | null) =>
    barView({
      snapshot: paused(reason),
      live: {
        view: { phase: 'paused', media: [], pause: { reason: 'user_interrupted', comesBack } },
        captions: {},
        setup: null,
        error: null,
        preparingVoiceConnection: false,
      } as unknown as NonNullable<Parameters<typeof barView>[0]['live']>,
      language: 'pt-BR',
    }).back

  assert.match(back('manual', 'both') ?? '', /^O microfone e a tela voltam junto com o Skyberga\./)
  assert.match(back('secureInput', 'mic') ?? '', /^O microfone volta junto com o Skyberga\./)
  assert.equal(back('manual', null), null)
  assert.equal(barView({ snapshot: paused('manual') }).back, null)
})

test('a pause is only called one once what works outside the session stopped', () => {
  const view = (halt: Update['halt'], reason = 'manual') =>
    barView({
      snapshot: paused(reason),
      update: { ...NO_ACTIVITY, halt },
      language: 'pt-BR',
    })

  assert.equal(view('stopped').title, 'Pausada')
  assert.equal(view('stopped').warning, null)
  // A pause the page heard of before main told how it went.
  for (const halt of ['running', 'stopping'] as const) {
    assert.equal(view(halt).title, 'Pausando…')
    assert.equal(view(halt).detail, null)
    assert.equal(view(halt).attention, false)
  }
  const unsure = view('unconfirmed')

  assert.equal(unsure.title, 'Preciso de você')
  assert.equal(unsure.warning, 'Não consegui confirmar que parei no Chrome. Confira lá.')
  assert.equal(unsure.detail, null, 'it does not say that it stopped')
  assert.equal(unsure.attention, true)
  assert.equal(
    view('unconfirmed', 'secureInput').detail,
    'Saia do campo de senha e toque em Continuar.',
    'the way out of a password field stays',
  )
  for (const reason of ['tapLost', 'disconnected']) {
    for (const halt of ['running', 'stopping', 'unconfirmed'] as const)
      assert.equal(view(halt, reason).detail, 'Continuar volta quando eu puder seguir.')
    assert.match(view('stopped', reason).detail ?? '', /^Parei por segurança\. /)
  }
  for (const halt of ['running', 'stopping', 'unconfirmed'] as const) {
    assert.equal(view(halt).action, 'resume')
    assert.equal(view(halt).canResume, true)
    assert.equal(view(halt).end, 'stop')
  }
  assert.equal(
    barView({ snapshot: fixtures.acting!, update: { ...NO_ACTIVITY, halt: 'unconfirmed' } })
      .warning,
    null,
  )
})

test('an unconfirmed stop is written on the bar, and Continue and Stop still work', async () => {
  jest.useFakeTimers()
  for (const [button, command] of [
    ['Continue', 'resume'],
    ['Stop', 'stop'],
  ] as const) {
    const r = await mount(paused('manual'), { halt: 'unconfirmed' })
    const warning = () => r.container.querySelector('[data-bar-warning]')?.textContent

    await r.wait(BAR_SHRINK_MS)
    assert.notEqual(r.shape(), 'small', 'it does not shrink over something to check')
    assert.equal(warning(), 'I could not confirm that I stopped in Chrome. Check it there.')
    await r.click(button)
    assert.deepEqual(r.commands, [command])
    await r.render({ halt: 'stopped' })
    assert.equal(warning(), undefined)
  }
})

test('a pause says what is left, and the end says only what was confirmed', async () => {
  const goal = (action: string, outcome: string) =>
    ({ action, outcome }) as NonNullable<Update['job']>['goals'][number]
  const view = (snapshot: Snapshot, update: Partial<Update>) =>
    barView({ snapshot, update: { ...NO_ACTIVITY, ...update }, language: 'pt-BR' })
  const half = {
    over: false,
    goals: [
      goal('submit', 'uncertain'),
      goal('message', 'waiting'),
      goal('message', 'waiting'),
      goal('note', 'waiting'),
    ],
    yours: false,
  }

  assert.equal(view(paused('manual'), { job: half }).left, 'Falta: Mensagem × 2 · Nota')
  assert.deepEqual(view(fixtures.idle!, { job: half }).results, [])
  const over = {
    over: true,
    goals: [goal('message', 'sent'), goal('note', 'skipped'), goal('submit', 'uncertain')],
    yours: false,
  }
  const ended = view(fixtures.idle!, { job: over })

  assert.deepEqual(
    ended.results.map(({ outcome }) => outcome),
    ['uncertain', 'sent', 'skipped'],
  )
  assert.match(ended.results[0]!.text, /Sem confirmação/)
  assert.equal(ended.detail, null)
  assert.equal(ended.attention, true)
  const sure = view(fixtures.idle!, { job: { ...over, goals: [goal('message', 'sent')] } })

  assert.equal(sure.attention, false)
  assert.equal(sure.toClose, false)
  assert.equal(view(paused('manual'), { job: over }).left, null)
  assert.deepEqual(
    view(fixtures.idle!, { job: over, step: 'Digitando' }).results.map(({ outcome }) => outcome),
    ['uncertain'],
  )
  assert.deepEqual(
    view(paused('manual'), { job: over }).results.map(({ outcome }) => outcome),
    ['uncertain'],
  )
  const yours = view(fixtures.idle!, { job: { ...over, yours: true } })

  assert.equal(yours.title, 'Preciso de você')
  assert.equal(yours.attention, true)
  assert.match(yours.detail!, /protegida/)
  jest.useFakeTimers()
  const h = await mount(fixtures.idle!, { job: over })

  assert.equal(h.container.querySelectorAll('[data-bar-results] li').length, 3)
  await h.render({ job: half })
  assert.equal(h.container.querySelectorAll('[data-bar-results] li').length, 1)
  assert.match(h.container.querySelector('[data-bar-results]')?.textContent ?? '', /Not confirmed/)
  await h.render({ job: over })
  await h.wait(BAR_SHRINK_MS * 2)
  assert.equal(h.shape(), 'full', 'what was not confirmed does not shrink away')
  const close = () => h.container.querySelector<HTMLButtonElement>('[data-bar-job-close]')

  await h.fire('click', {}, close)
  assert.equal(close(), null)
  assert.equal(h.container.querySelector('[data-bar-results]'), null)
  assert.deepEqual(h.commands, [], 'closing it is not a command')
  await h.render({ job: { ...over } })
  assert.equal(close(), null)
  await h.render({ job: half })
  await h.render({ job: over })
  assert.ok(close(), 'another request that ended the same way shows again')
  await h.render({ job: null })
  await h.render({ job: { ...over, goals: [goal('note', 'saved')] } })
  assert.equal(h.container.querySelectorAll('[data-bar-results] li').length, 2)
  await h.wait(BAR_SHRINK_MS * 2)
  assert.equal(h.shape(), 'full', 'later work does not take away what was not confirmed')
  await h.fire('click', {}, close)
  assert.equal(h.container.querySelector('[data-bar-results]'), null)
  await h.render({ job: null })
  assert.equal(h.container.querySelector('[data-bar-results]'), null)
  const held = await mount(paused('manual'), { job: half })

  assert.ok(held.container.querySelector('[data-bar-left]'))
})

test('a pause reads the same wherever it came from', () => {
  for (const reason of ['manual', 'escape', 'keyboard', 'mouse'])
    assert.equal(barView({ snapshot: paused(reason), language: 'pt-BR' }).title, 'Pausada')
})

test('prior uncertainty leaves the next request’s safety messages and countdown intact', () => {
  const kept = [{ action: 'save', outcome: 'uncertain' }] as const
  const snapshot = paused('secureInput')
  const before = barView({ snapshot, language: 'en' })
  const after = barView({ snapshot, kept, language: 'en' })

  assert.ok(before.detail)
  assert.equal(after.detail, before.detail)
  assert.equal(after.canResume, before.canResume)
  assert.equal(after.results.length, 1)
  const ending = {
    kind: 'send',
    what: 'message',
    to: null,
    id: crypto.randomUUID(),
    check: crypto.randomUUID(),
  } as const

  assert.deepEqual(
    barView({ snapshot: fixtures.idle!, update: { ...NO_ACTIVITY, ending }, kept }).results,
    [],
  )
  assert.deepEqual(barView({ snapshot: fixtures.stopped!, kept }).results, [])
})

test('one click pauses and one click continues', async () => {
  jest.useFakeTimers()
  const r = await mount(fixtures.acting!)

  await r.wait(BAR_SHRINK_MS)
  assert.equal(r.shape(), 'full', 'what it does stays in view')
  await r.open()
  await r.click('Pause')
  assert.deepEqual(r.commands, ['pause'])
  assert.match(r.bar().textContent, /Paused/)
  await r.wait(CLICK_GUARD_MS)
  await r.click('Continue')
  assert.deepEqual(r.commands, ['pause', 'resume'])
  assert.ok(r.button('Pause'))
})

/** One click of a row: `detail` is its place in the row, as the browser counts it. */
const pressing = (r: Awaited<ReturnType<typeof mount>>) => async (detail: number) => {
  const on = () => r.button('Pause') ?? r.button('Continue')

  await r.fire('mousedown', { detail }, on)
  await r.fire('click', { detail }, on)
}

test('Continue counts once it has been there for a moment', async () => {
  jest.useFakeTimers()
  const r = await mount(fixtures.acting!)

  const press = pressing(r)

  await r.open()

  await press(1)
  await press(1)
  await r.wait(CLICK_GUARD_MS - 1)
  await press(1)
  assert.deepEqual(r.commands, ['pause'])
  await r.wait(1)
  const held = new dom.KeyboardEvent('keydown', {
    key: 'Enter',
    repeat: true,
    bubbles: true,
    cancelable: true,
  })

  r.button('Continue')!.dispatchEvent(held as unknown as Event)
  assert.equal(held.defaultPrevented, true, 'a key held down does not press again')
  await press(2)
  assert.deepEqual(r.commands, ['pause', 'resume'], 'a row that began on Continue counts')
})

test('clicks in a row that began on Pause never continue, and a new click does', async () => {
  jest.useFakeTimers()
  const r = await mount(fixtures.acting!)

  const press = pressing(r)

  await r.open()

  for (let detail = 1; detail <= 8; detail++) {
    await press(detail)
    await r.wait(CLICK_GUARD_MS - 100)
  }
  assert.deepEqual(r.commands, ['pause'])
  await press(1)
  assert.deepEqual(r.commands, ['pause', 'resume'])
})

test('a row pressed on Pause while the session paused by itself does not continue', async () => {
  jest.useFakeTimers()
  const r = await mount(fixtures.acting!)

  await r.open()

  await r.fire('mousedown', { detail: 1 }, () => r.button('Pause'))
  await r.push({ ...paused('escape'), revision: 99 } as Snapshot)
  await r.fire('click', { detail: 1 }, () => r.button('Continue'))
  await r.wait(CLICK_GUARD_MS)
  await pressing(r)(2)
  assert.deepEqual(r.commands, [])
  await pressing(r)(1)
  assert.deepEqual(r.commands, ['resume'])
})

test('a row that continued and then paused does not continue again', async () => {
  jest.useFakeTimers()
  const r = await mount(paused('manual'))

  const press = pressing(r)

  await r.open()

  for (const detail of [1, 2, 3, 4]) {
    await r.wait(CLICK_GUARD_MS)
    await press(detail)
  }
  assert.deepEqual(r.commands, ['resume', 'pause'])
})

test('a double click on Continue does not pause again, and one click on Pause counts at once', async () => {
  jest.useFakeTimers()
  for (const [detail, commands] of [
    [2, ['resume']],
    [1, ['resume', 'pause']],
  ] as const) {
    const r = await mount(paused('manual'))

    await r.open()
    await r.wait(CLICK_GUARD_MS)
    await pressing(r)(1)
    await pressing(r)(detail)
    assert.deepEqual(r.commands, commands)
  }
})

test('Continue counts its moment from when it can be used', async () => {
  jest.useFakeTimers()
  const r = await mount({ ...paused('secureInput'), canResume: false } as Snapshot)

  await r.wait(CLICK_GUARD_MS * 2)
  await r.push({ ...paused('secureInput'), canResume: true, revision: 99 } as Snapshot)
  await r.click('Continue')
  assert.deepEqual(r.commands, [])
  await r.wait(CLICK_GUARD_MS)
  await r.click('Continue')
  assert.deepEqual(r.commands, ['resume'])
})

test('the pointer over the pill does not make Continue wait again', async () => {
  jest.useFakeTimers()
  const r = await mount(paused('manual'))

  await r.wait(BAR_SHRINK_MS)
  assert.equal(r.shape(), 'full', 'a pause stays in view')
  await r.fire('pointerover')
  await r.click('Continue')
  assert.deepEqual(r.commands, ['resume'])
})

test('Stop ends the session', async () => {
  const r = await mount(fixtures.acting!)

  await r.click('Stop')
  assert.deepEqual(r.commands, ['stop'])
})

test('pressing Stop is enough, and the click that follows does not stop again', async () => {
  const r = await mount(fixtures.acting!)
  const stop = r.button('Stop')!
  const press = (type: string, detail: number) =>
    act(async () => {
      stop.dispatchEvent(
        new dom.MouseEvent(type, { bubbles: true, button: 0, detail }) as unknown as Event,
      )
    })

  await press('pointerdown', 0)
  assert.deepEqual(r.commands, ['stop'])
  await press('click', 1)
  assert.deepEqual(r.commands, ['stop'])
})

async function draw(element: Parameters<ReturnType<typeof createRoot>['render']>[0]) {
  const container = dom.document.createElement('div')
  const root = createRoot(container as unknown as HTMLElement)

  dom.document.body.append(container)
  roots.push(root)
  await act(() => root.render(element))

  return container
}

test('the microphone and the screen are signalled small or in full, and only while they are sent', async () => {
  const labels = async (onAir: { mic: boolean; screen: boolean }, small: boolean) => {
    const container = await draw(
      createElement(SkybergaBar, {
        view: {
          ...barView({ snapshot: fixtures.acting! }),
          onAir,
          back: 'The microphone returns.',
        },
        small,
        open: false,
        input: { draft: '', onDraftChange: () => {}, onSend: () => {}, onLeave: () => {} },
        resuming: false,
        onPause: () => {},
        onResume: () => {},
        onEnd: () => {},
        onOpen: () => {},
        onMove: () => {},
      }),
    )

    assert.equal(
      container.querySelector('[data-bar-back]')?.textContent,
      small ? undefined : 'The microphone returns.',
    )

    return [...container.querySelectorAll('[role="img"]')].map((e) => e.getAttribute('aria-label'))
  }

  for (const small of [true, false]) {
    assert.deepEqual(await labels({ mic: true, screen: true }, small), [
      'Sending your microphone',
      'Sending your screen',
    ])
    assert.deepEqual(await labels({ mic: false, screen: true }, small), ['Sending your screen'])
    assert.deepEqual(await labels({ mic: false, screen: false }, small), [])
  }
})

test('a bar that cannot be drawn ends the session', async () => {
  let ended = 0
  const Broken = () => {
    throw new Error('cannot draw')
  }
  const quiet = console.error

  console.error = () => {}
  try {
    const container = await draw(
      createElement(
        HudErrorBoundary,
        { onFail: () => ended++, children: undefined },
        createElement(Broken),
      ),
    )

    assert.equal(ended, 1)
    assert.equal(container.textContent, '')
  } finally {
    console.error = quiet
  }
})

test('at rest it shrinks to the face and one word, and the pointer opens it', async () => {
  jest.useFakeTimers()
  const r = await mount(fixtures.idle!)

  assert.equal(r.shape(), 'full')
  await r.wait(BAR_SHRINK_MS - 1)
  assert.equal(r.shape(), 'full')
  await r.wait(1)
  assert.equal(r.shape(), 'small')
  assert.ok(r.container.querySelector('img'))
  await r.fire('pointerover')
  assert.equal(r.shape(), 'full')
  await r.wait(BAR_SHRINK_MS * 3)
  assert.equal(r.shape(), 'full', 'never from under the pointer')
  await r.fire('pointerout')
  await r.wait(BAR_SHRINK_MS)
  assert.equal(r.shape(), 'small')
})

test('Stop is in the pill whenever there is something to stop, also while the person writes', async () => {
  jest.useFakeTimers()
  const states = ['acting', 'observing', 'pointing', 'awaiting_approval', 'paused_human'] as const

  for (const name of [...states, 'secure_input', 'comm_error'] as const) {
    const r = await mount(fixtures[name]!)
    const stop = () => r.container.querySelector('.skyberga-pill [data-bar-end]')

    await r.wait(BAR_SHRINK_MS * 2)
    assert.equal(stop()?.getAttribute('aria-label'), 'Stop', name)
    await r.open()
    assert.ok(r.container.querySelector('.skyberga-pill input'), name)
    assert.equal(stop()?.getAttribute('aria-label'), 'Stop', `${name}, open`)
    await r.click('Stop')
    assert.deepEqual(r.commands, ['stop'], name)
  }
  const ready = await mount(fixtures.idle!)

  assert.equal(ready.container.querySelector('[data-bar-end]'), null)
})

test('with the field open only the field gives way, so Stop is never cut', async () => {
  const { container, open } = await mount(fixtures.acting!)

  await open()
  const field = container.querySelector('.skyberga-pill input')
  const beside = [...(field?.parentElement?.children ?? [])].filter((one) => one !== field)

  assert.ok(beside.some((one) => one.matches('[data-bar-end]')))
  for (const one of beside) assert.match(one.className, /\bshrink-0\b/, one.outerHTML)
  assert.match(field?.className ?? '', /\bflex-initial\b/)
  assert.doesNotMatch(field?.className ?? '', /\b(flex-none|shrink-0)\b/)
})

test('what the person has to read is whole in the card, and never cut in the pill', async () => {
  const needs = 'The portal asked for the password. Type it on the page, and then tell me to go on.'
  const r = await mount(fixtures.idle!, { needs })
  const card = () => r.container.querySelector('[data-bar-card]')

  assert.equal(r.container.querySelector('.skyberga-pill')?.textContent, 'I need you')
  assert.match(card()?.textContent ?? '', /^The portal asked .* to go on\.$/)
  assert.equal(card()?.querySelector('.truncate, .line-clamp-2'), null)
  await r.render({ step: 'Filling in the City field' })
  assert.equal(
    r.container.querySelector('.skyberga-pill [data-bar-detail]')?.getAttribute('title'),
    'Filling in the City field',
    'a long step is cut, and the pointer shows all of it',
  )
})

test('it stays in full while the person is needed or something failed', async () => {
  jest.useFakeTimers()
  for (const [name, text] of [
    ['awaiting_approval', /I need you/],
    ['secure_input', /I need you/],
    ['comm_error', /It did not work/],
  ] as const) {
    const r = await mount(fixtures[name]!)

    await r.wait(BAR_SHRINK_MS * 2)
    assert.equal(r.shape(), 'full', name)
    assert.match(r.bar().textContent, text)
  }
  const r = await mount(fixtures.idle!)

  await r.wait(BAR_SHRINK_MS)
  assert.equal(r.shape(), 'small')
  await r.render({ needs: 'Type the password on the page.' })
  assert.equal(r.shape(), 'full')
  assert.match(r.bar().textContent, /I need you.*Type the password on the page\./)
})

test('Continue waits while a password field is in focus', async () => {
  const r = await mount(fixtures.secure_input!)

  assert.equal(r.button('Continue')?.hasAttribute('disabled'), true)
  await r.click('Continue')
  assert.deepEqual(r.commands, [])
})

test('a click on the words and the shortcut open the pill to write', async () => {
  const r = await mount(fixtures.idle!)

  assert.equal(r.container.querySelector('input'), null)
  await r.open()
  assert.equal(r.shape(), 'open')
  const box = r.container.querySelector('input')!

  await act(async () => {
    box.dispatchEvent(new dom.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }) as never)
    await settle()
  })
  assert.equal(r.container.querySelector('input'), null, 'Esc closes it')
  await r.ask('composer')
  assert.equal(dom.document.activeElement, r.container.querySelector('input') as never)
})

test('it is dragged from anywhere but its buttons, and a double click sends it home', async () => {
  const r = await mount(fixtures.acting!)
  const grip = () => r.container.querySelector('.skyberga-pill')

  await r.fire('pointerdown', { screenX: 10, screenY: 10 }, grip)
  await r.fire('pointermove', { screenX: 11, screenY: 11 }, grip)
  assert.deepEqual(r.moves, [], 'a click is not a drag')
  await r.fire('pointermove', { screenX: 40, screenY: 60 }, grip)
  await r.fire('pointerup', {}, grip)
  assert.deepEqual(r.moves, ['start', 'move', 'end'])
  await r.fire('pointerdown', { screenX: 0, screenY: 0 }, () => r.button('Stop'))
  await r.fire('pointermove', { screenX: 90, screenY: 90 }, grip)
  assert.equal(r.moves.length, 3)
  await r.fire('dblclick', {}, grip)
  assert.equal(r.moves.at(-1), 'home')
})

test('right after a request ran out one notice says it, and its button closes it without a retry', async () => {
  const r = await mount({ ...fixtures.error_409!, error: 'approval_expired' } as Snapshot, {
    missed: true,
  })

  assert.match(r.bar().textContent, /I need you/)
  assert.doesNotMatch(r.container.textContent, /nobody answered/, 'said once')
  assert.match(r.container.textContent, /Nothing was done\. Ask again\./)
  assert.doesNotMatch(r.container.textContent, /Try again/)
  const close = [...r.container.querySelectorAll('button')].find((b) => b.textContent === 'Got it')

  await act(async () => {
    close?.click()
    await settle()
  })
  assert.deepEqual(r.commands, ['resume'], 'back to ready, and no step is asked for again')
})

test('a request nobody answered asks for the person, and says the step was not done', async () => {
  const missed = (snapshot: Snapshot) =>
    barView({ snapshot, update: { ...NO_ACTIVITY, missed: true }, language: 'pt-BR' })

  for (const name of ['error_409', 'acting', 'idle']) {
    const view = missed(fixtures[name]!)

    assert.equal(view.title, 'Preciso de você')
    assert.match(view.detail ?? '', /esse passo não foi feito/)
    assert.equal(view.attention, true)
  }
  assert.doesNotMatch(missed(fixtures.stopped!).detail ?? '', /passo/)
  const stopped = barView({ snapshot: paused('approvalExpired'), language: 'pt-BR' })

  assert.equal(stopped.title, 'Pausada')
  assert.match(stopped.detail ?? '', /O tempo para responder acabou/)
  assert.equal(stopped.attention, true)
  assert.equal(stopped.action, 'resume')
  const r = await mount(fixtures.acting!, { missed: true })

  assert.match(r.bar().textContent, /nobody answered/)
  assert.deepEqual(r.commands, [], 'nothing goes on by itself')
  assert.equal(r.bar().querySelector('.line-clamp-2'), null, 'what to do is never cut short')
})

test('the hold while a crop goes out is not said to be a pause, and any other pause is', () => {
  const held = { ...fixtures.paused_human!, pauseReason: 'pointingEnded' } as const
  const view = (snapshot: typeof held | typeof fixtures.paused_human, sending: boolean) =>
    barView({ snapshot: snapshot!, sending, language: 'pt-BR' })
  const title = (...of: Parameters<typeof view>) => view(...of).title

  assert.equal(title(held, true), 'Trabalhando')
  assert.equal(view(held, true).detail, 'Enviando o recorte')
  assert.equal(title(held, false), 'Pausada')
  assert.equal(title(fixtures.paused_human, true), 'Pausada')
})

test('a field cut while being typed never ends as ready, also after the next list', async () => {
  const cut = {
    over: true,
    goals: [{ action: 'submit' as const, outcome: 'skipped' as const }],
    yours: false,
    half: true as const,
    receiptId: '00000000-0000-4000-8000-000000000001',
  }
  const view = barView({
    snapshot: fixtures.idle!,
    update: { ...NO_ACTIVITY, job: cut },
    language: 'pt-BR',
  })

  assert.equal(view.title, 'Preciso de você')
  assert.ok(view.results.some(({ text }) => text === 'Digitação · Sem confirmação'))
  assert.equal(view.toClose, true)
  const { container, render } = await mount(fixtures.idle!, { job: cut })

  await render({
    job: { over: true, goals: [], yours: false, receiptId: '00000000-0000-4000-8000-000000000002' },
  })
  assert.match(container.textContent ?? '', /Typing · Not confirmed|Digitação · Sem confirmação/)
  assert.doesNotMatch(container.textContent ?? '', /\bReady\b|Pront[oa]/)
})
