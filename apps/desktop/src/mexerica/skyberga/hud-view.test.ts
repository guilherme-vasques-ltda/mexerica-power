import assert from 'node:assert/strict'
import { test } from 'node:test'

import { skybergaFixtures } from '../../../../../packages/skyberga/src/fixtures.ts'
import { isSessionSnapshot } from '../../../../../packages/skyberga/src/v1.3.ts'

import { ERROR_COPY, PAUSE_COPY, RESUME_BLOCKERS } from './hud-copy.ts'
import { hudView, refusedView } from './hud-view.ts'

import type { SessionSnapshot } from './bridge.ts'
import type { HudTone, HudView } from './hud-view.ts'

type Name = keyof typeof skybergaFixtures
type Expected = {
  tone: HudTone
  mascot: HudView['mascot']
  header?: 'close'
  notice?: 'pause' | 'error'
  resumeBlocked?: true
  modeLocked?: true
}

const fixtures = skybergaFixtures as Record<Name, SessionSnapshot>
const PAUSE = { tone: 'warning', mascot: 'livre', notice: 'pause' } as const
const ERROR = { tone: 'danger', mascot: 'erro', notice: 'error', modeLocked: true } as const

// One row per canonical fixture: adding a fixture without saying what it shows fails below.
const EXPECTED: Record<Name, Expected> = {
  idle: { tone: 'neutral', mascot: 'livre' },
  pointing: { tone: 'brand', mascot: 'trabalhando', modeLocked: true },
  observing: { tone: 'brand', mascot: 'trabalhando' },
  acting: { tone: 'brand', mascot: 'trabalhando' },
  awaiting_approval: { tone: 'attention', mascot: 'precisa-resposta' },
  paused_human: PAUSE,
  paused_mouse: PAUSE,
  paused_keyboard: PAUSE,
  paused_pointing: PAUSE,
  approval_declined: PAUSE,
  approval_expired: PAUSE,
  tunnel_lost: { ...PAUSE, resumeBlocked: true },
  stopped: { tone: 'neutral', mascot: 'dormindo', header: 'close', modeLocked: true },
  stopped_uncertain: { tone: 'neutral', mascot: 'dormindo', header: 'close', modeLocked: true },
  error_409: ERROR,
  error_403: ERROR,
  byok_unavailable: ERROR,
  cloud_unavailable: ERROR,
  budget_exhausted: ERROR,
  comm_error: ERROR,
  forbidden_surface: ERROR,
  confirming_crop: { tone: 'attention', mascot: 'precisa-resposta', modeLocked: true },
  secure_input: { ...PAUSE, resumeBlocked: true },
  tap_lost: { ...PAUSE, resumeBlocked: true },
  byok_ready: { tone: 'neutral', mascot: 'livre' },
  consent_required: ERROR,
}

test('the 26 canonical fixtures are all covered, and each is a valid snapshot', () => {
  const names = Object.keys(fixtures)

  assert.equal(names.length, 26)
  assert.deepEqual(names.sort(), Object.keys(EXPECTED).sort())
  for (const name of names) assert.ok(isSessionSnapshot(fixtures[name as Name]), name)
})

for (const name of Object.keys(EXPECTED) as Name[]) {
  test(`${name}: the panel says the state in words, a face and a tone`, () => {
    const expected = EXPECTED[name]

    for (const language of ['en', 'pt-BR'] as const) {
      const view = hudView(fixtures[name], { language })

      assert.equal(view.tone, expected.tone)
      assert.equal(view.mascot, expected.mascot)
      assert.equal(view.headerAction, expected.header ?? 'stop')
      assert.equal(view.notice?.kind, expected.notice)
      assert.equal(view.notice?.resumeBlocked ?? false, expected.resumeBlocked ?? false)
      assert.equal(view.modeLocked, expected.modeLocked ?? false)
      assert.ok(view.title.trim().length > 0, 'a state is never told by colour alone')
      assert.doesNotMatch(`${view.title}${view.subtitle}`, /\{\w+\}/, 'no unfilled placeholder')
      assert.ok(view.jev, 'the Jev source is always in sight during a session')
    }
  })
}

test('only acting moves the state line, and it tells how to take over', () => {
  for (const name of Object.keys(EXPECTED) as Name[]) {
    const view = hudView(fixtures[name], { language: 'en' })

    assert.equal(view.running, name === 'acting', name)
    assert.equal(view.hint !== null, name === 'acting', name)
  }
  assert.equal(hudView(fixtures.acting, { language: 'pt-BR' }).title, 'Agindo no Safari')
  assert.equal(hudView(fixtures.acting, { language: 'en' }).subtitle, 'Doing now: click “Enviar”.')
})

test('Resume exists only in a pause, and is blocked while its outside cause remains', () => {
  for (const name of Object.keys(EXPECTED) as Name[]) {
    const view = hudView(fixtures[name], { language: 'en' })
    const paused = fixtures[name].state === 'paused_human'

    assert.equal(view.notice?.actions.includes('resume') ?? false, paused, name)
  }
  for (const name of ['secure_input', 'tap_lost', 'tunnel_lost'] as const) {
    const blocked = hudView(fixtures[name], { language: 'en' }).notice
    const cleared = hudView(
      { ...skybergaFixtures[name], canResume: true },
      { language: 'en' },
    ).notice

    assert.equal(blocked?.resumeBlocked, true)
    assert.ok(blocked?.note, 'a blocked Resume says what is missing')
    assert.equal(cleared?.resumeBlocked, false)
    assert.equal(cleared?.note, null)
  }
  assert.deepEqual(Object.keys(RESUME_BLOCKERS).sort(), ['disconnected', 'secureInput', 'tapLost'])
  assert.equal(Object.keys(PAUSE_COPY).length, 12)
})

test('a pause says why, in a sentence of its own for every reason', () => {
  const lines = new Set(Object.values(PAUSE_COPY).map((copy) => copy.line))

  assert.equal(lines.size, 12)
  assert.equal(hudView(fixtures.paused_mouse, { language: 'pt-BR' }).title, 'Pausado por você')
  assert.equal(
    hudView(fixtures.paused_mouse, { language: 'pt-BR' }).subtitle,
    'Você mexeu no mouse.',
  )
  assert.equal(
    hudView(fixtures.secure_input, { language: 'pt-BR' }).title,
    'Campo de senha em foco',
  )
  // An approval that ran out was not the person's doing.
  assert.equal(hudView(fixtures.approval_expired, { language: 'en' }).title, 'Paused')
})

test('a failing source keeps its name and never offers the other one', () => {
  const byok = hudView(fixtures.byok_unavailable, { language: 'en' })
  const cloud = hudView(fixtures.cloud_unavailable, { language: 'en' })

  assert.deepEqual(
    { label: byok.jev?.label, failing: byok.jev?.failing },
    { label: 'TypeSafe', failing: true },
  )
  assert.deepEqual(
    { label: cloud.jev?.label, failing: cloud.jev?.failing },
    { label: 'Mexerica Cloud', failing: true },
  )
  assert.deepEqual(byok.notice?.lines, [
    'The key is missing.',
    'I did not switch to Mexerica Cloud: that choice is yours alone.',
    'I carry on without Jev and stop when in doubt.',
  ])
  assert.ok(cloud.notice?.lines.includes('I did not use your own key: that choice is yours alone.'))
  assert.equal(hudView(fixtures.byok_ready, { language: 'en' }).jev?.label, 'TypeSafe')
  assert.equal(hudView(fixtures.byok_ready, { language: 'en' }).jev?.failing, false)
})

test('without consent the chip says nothing leaves this Mac', () => {
  const jev = hudView(fixtures.consent_required, { language: 'pt-BR' }).jev

  assert.equal(jev?.label, 'Só neste Mac')
  assert.equal(jev?.icon, 'shield')
  assert.match(jev?.name ?? '', /Mexerica Cloud/)
})

test('an ended session counts unsure outcomes apart from what was done', () => {
  const clean = hudView(fixtures.stopped, { language: 'en' }).summary
  const unsure = hudView(fixtures.stopped_uncertain, { language: 'en' }).summary

  assert.deepEqual(clean?.counts, ['3 shown', '1 done', '1 approved', '1 cancelled'])
  assert.equal(clean?.uncertain, null)
  assert.deepEqual(unsure?.counts, ['2 shown', '1 done', '2 approved', '0 cancelled'])
  assert.equal(unsure?.uncertain, '1 action may have been left half done. Check it in the app.')
  assert.deepEqual(hudView(fixtures.stopped, { language: 'pt-BR' }).summary?.counts, [
    '3 mostrados',
    '1 feito',
    '1 aprovado',
    '1 cancelado',
  ])
})

test('a 409 with no session has nothing to stop and names no one', () => {
  const view = refusedView('busy_session', { language: 'pt-BR' })

  assert.equal(view.headerAction, 'close')
  assert.equal(view.title, 'Este Mac já está em uso')
  assert.deepEqual(view.notice?.actions, ['retry'])
  assert.equal(view.jev, null)
  assert.equal(hudView(null, { language: 'en' }).headerAction, 'close')
})

test('every error code has a title, a sentence and a way forward', () => {
  assert.equal(Object.keys(ERROR_COPY).length, 29)
  for (const [code, copy] of Object.entries(ERROR_COPY)) {
    assert.ok(copy.lines.length > 0, code)
    assert.ok(copy.actions.length > 0, code)
    assert.ok(!copy.actions.includes('resume'), `${code}: an error is never resumed`)
  }
})

test('every pause requires an explicit true, including pauses with no external cause', () => {
  for (const canResume of [false, undefined, null, 1, 'true']) {
    const snapshot = { ...skybergaFixtures.paused_mouse, canResume } as SessionSnapshot

    assert.equal(hudView(snapshot).notice?.resumeBlocked, true)
  }
})
