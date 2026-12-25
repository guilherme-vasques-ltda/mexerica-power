import assert from 'node:assert/strict'
import { test } from 'node:test'

import { skybergaFixtures, v12Fixtures } from '../../../../../packages/skyberga/src/fixtures.ts'
import {
  ACTION_VIAS,
  allowsActionVia,
  isSessionSnapshot,
  OBSERVED_SUMMARIES,
  SKYBERGA_MODES,
} from '../../../../../packages/skyberga/src/v1.3.ts'

import { sky, SKY_PT_BR } from './copy.ts'
import { sayIn } from './describe.ts'
import { evidenceOf, OBSERVED_COPY, VIA_COPY } from './evidence-view.ts'
import { hudView } from './hud-view.ts'
import { jevOf } from './jev-view.ts'
import { MODE_COPY, MODE_QUESTION, modeQuestion, questionStands } from './mode.ts'

import type { SessionSnapshot } from './bridge.ts'

const en = sayIn('en')
const pt = sayIn('pt-BR')
const { snapshots } = v12Fixtures
const idle = skybergaFixtures.idle as SessionSnapshot
const inMode = (mode: SessionSnapshot['mode'], more: object = {}) =>
  ({ ...idle, mode, ...more }) as SessionSnapshot

test('the three modes have their names, and the names never change', () => {
  assert.deepEqual([...SKYBERGA_MODES], ['show', 'background', 'act'])
  assert.deepEqual(
    SKYBERGA_MODES.map((mode) => SKY_PT_BR[MODE_COPY[mode].label]),
    ['Mostre-me', 'Segundo plano', 'Agir'],
  )
  assert.equal(
    sky(MODE_COPY.background.line, undefined, 'pt-BR'),
    'Age na janela escolhida sem mexer no seu mouse.',
  )
  // Only the mode that uses them says it moves the mouse or types.
  assert.match(sky(MODE_COPY.act.line, undefined, 'en'), /Moves the mouse and types/)
  assert.doesNotMatch(sky(MODE_COPY.background.line, undefined, 'en'), /moves the mouse|types/i)
  assert.match(sky(MODE_QUESTION.background.text, undefined, 'en'), /without moving your mouse/)
  assert.match(sky(MODE_QUESTION.act.text, undefined, 'en'), /moves the mouse and types/)
})

test('a mode that acts can be asked for only where Settings allows it, and never the one in use', () => {
  for (const mode of ['background', 'act'] as const) {
    assert.deepEqual(modeQuestion(idle, mode, true), {
      sessionId: idle.sessionId,
      generation: idle.generation,
      mode,
      from: 'show',
    })
    for (const allowAct of [false, undefined, null, 'true', 1])
      assert.equal(modeQuestion(idle, mode, allowAct), null, `allowAct ${String(allowAct)}`)
    assert.equal(modeQuestion(null, mode, true), null, 'no session, no question')
    assert.equal(modeQuestion(inMode(mode), mode, true), null, 'already in it')
  }
  assert.equal(modeQuestion(idle, 'show', true), null, 'Show me needs no question')
  assert.equal(modeQuestion(idle, 'fly', true), null)
  assert.equal(modeQuestion(inMode('act'), 'background', true)?.from, 'act')
})

test('a yes counts only where it was asked: same session, generation, mode and permission', () => {
  const asked = modeQuestion(idle, 'background', true)

  assert.ok(asked)
  assert.equal(questionStands(asked, modeQuestion(idle, 'background', true), true), true)
  // A later revision of the same place changes nothing.
  assert.equal(
    questionStands(asked, modeQuestion({ ...idle, revision: 9 }, 'background', true), true),
    true,
  )
  const moved: [string, SessionSnapshot | null, unknown, unknown][] = [
    ['another generation', { ...idle, generation: idle.generation + 1 }, 'background', true],
    ['another session', { ...idle, sessionId: 'session-other' }, 'background', true],
    ['the other mode that acts', idle, 'act', true],
    ['Settings took acting away', idle, 'background', false],
    ['Settings is not known', idle, 'background', undefined],
    ['the session changed mode meanwhile', inMode('act'), 'background', true],
    ['the session is already in it', inMode('background'), 'background', true],
    ['there is no session', null, 'background', true],
  ]

  for (const [why, snapshot, mode, allowAct] of moved)
    assert.equal(
      questionStands(asked, modeQuestion(snapshot, mode, allowAct), allowAct),
      false,
      why,
    )
  assert.equal(questionStands(null, asked, true), false)
  assert.equal(questionStands(asked, asked, false), false, 'checked again at the answer')
})

test('every code main may send has a sentence, in both languages, and nothing else is said', () => {
  assert.deepEqual(Object.keys(OBSERVED_COPY).sort(), [...OBSERVED_SUMMARIES].sort())
  assert.deepEqual(Object.keys(VIA_COPY).sort(), [...ACTION_VIAS].sort())
  for (const key of [...Object.values(OBSERVED_COPY), ...Object.values(VIA_COPY)]) {
    assert.ok(SKY_PT_BR[key].length > 0, key)
    assert.notEqual(SKY_PT_BR[key], key, `${key} is said in Portuguese`)
  }
  // The ways that do not use the person's mouse or keyboard say so; the one that does says so.
  for (const via of ACTION_VIAS)
    if (via.startsWith('ax-') || via === 'pid-events')
      assert.match(sky(VIA_COPY[via], undefined, 'en'), /without (the|your) (mouse|keyboard)/, via)
  assert.match(sky(VIA_COPY['pid-events'], undefined, 'en'), /scrolling/)
  assert.match(SKY_PT_BR[VIA_COPY['pid-events']], /rolagem/)
  assert.match(sky(VIA_COPY['hid-events'], undefined, 'en'), /I used the mouse and the keyboard/)
})

test('Checked is said only when main verified; anything less is said as what it is', () => {
  for (const mode of ['background', 'act'] as const)
    for (const observedSummary of OBSERVED_SUMMARIES) {
      const seen = en(OBSERVED_COPY[observedSummary])
      const quiet = observedSummary === 'no_change' || observedSummary === 'unconfirmed'

      for (const verified of [true, false, undefined]) {
        const evidence = evidenceOf(inMode(mode, { verified, observedSummary }), en)
        const where = `${mode} ${observedSummary} ${String(verified)}`

        assert.ok(evidence, where)
        if (observedSummary === 'no_change') {
          assert.equal(evidence.kind, 'unchanged', where)
          assert.equal(evidence.title, 'Nothing changed after the action.', where)
        } else if (observedSummary === 'unconfirmed') {
          assert.equal(evidence.kind, 'unconfirmed', where)
          assert.equal(evidence.title, 'I could not confirm the result.', where)
        } else if (verified === true) {
          assert.equal(evidence.kind, 'checked', where)
          assert.equal(evidence.title, `Checked: ${seen}.`, where)
        } else {
          assert.equal(evidence.kind, 'unconfirmed', where)
          assert.equal(evidence.title, `Not confirmed: ${seen}.`, where)
        }
        // A result that is not checked always comes with what to do about it.
        assert.equal(
          evidence.advice,
          evidence.kind === 'checked' ? null : 'Check it in the app before going on.',
          where,
        )
        // The contract never pairs a yes with "nothing changed"; if it came, it is not a yes.
        if (quiet) assert.notEqual(evidence.kind, 'checked', where)
      }
    }
  assert.equal(evidenceOf(inMode('act', { verified: true }), en)?.title, 'Checked.')
  assert.equal(
    evidenceOf(inMode('act', { verified: false }), en)?.title,
    'I could not confirm the result.',
  )
  assert.equal(evidenceOf(inMode('act'), en), null, 'no evidence, nothing said')
  assert.equal(evidenceOf(null, en), null)
})

test('the way is named only when the mode allows it, and Show me reports nothing', () => {
  for (const mode of ['background', 'act'] as const)
    for (const via of ACTION_VIAS) {
      const evidence = evidenceOf(inMode(mode, { verified: true, via }), en)

      assert.equal(evidence?.how, allowsActionVia(mode, via) ? en(VIA_COPY[via]) : null, via)
    }
  // Background never used the mouse of this Mac nor pasted: neither is ever said of it.
  for (const via of ['hid-events', 'paste-protected'] as const) {
    assert.equal(evidenceOf(inMode('background', { verified: true, via }), en)?.how, null)
    assert.equal(evidenceOf(inMode('background', { via }), en), null, 'nor as being done')
    assert.equal(isSessionSnapshot(inMode('background', { via })), false, 'main never sends it')
  }
  // Show me does nothing, so even a stray field says nothing there.
  for (const stray of [{ verified: true }, { via: 'ax-press' }, { observedSummary: 'no_change' }])
    assert.equal(evidenceOf(inMode('show', stray), en), null)
  // While it is being done, the way is said and nothing is claimed.
  assert.deepEqual(evidenceOf(snapshots.background, en), {
    kind: 'doing',
    title: 'I pressed the control directly, without the mouse.',
    advice: null,
    how: null,
  })
  assert.deepEqual(evidenceOf(snapshots.background_verified, pt), {
    kind: 'checked',
    title: 'Conferido: o estado mudou.',
    advice: null,
    how: 'Acionei o controle direto, sem o mouse.',
  })
})

test('the panel of each 1.2 fixture: background says where the mouse is, and what was checked', () => {
  for (const [name, snapshot] of Object.entries(snapshots))
    assert.ok(isSessionSnapshot(snapshot), `${name} is a snapshot of the contract`)
  const acting = hudView(snapshots.background, { language: 'en' })

  assert.equal(acting.title, 'Acting in the background in Safari')
  assert.equal(
    acting.hint,
    'Your mouse and keyboard stay with you. Esc twice pauses. Stop ends it.',
  )
  assert.equal(acting.running, true)
  // Act says how to pause and end it; Background never tells the person to move the mouse.
  assert.equal(
    hudView(skybergaFixtures.acting, { language: 'en' }).hint,
    'Esc twice pauses. Stop ends it.',
  )
  assert.equal(hudView(skybergaFixtures.acting, { language: 'en' }).title, 'Acting in Safari')
  assert.equal(hudView(snapshots.background_verified, { language: 'en' }).evidence?.kind, 'checked')
  assert.equal(hudView(skybergaFixtures.idle, { language: 'en' }).evidence, null)
  assert.equal(hudView(null).evidence, null)
  assert.equal(
    hudView(snapshots.background_approval, { language: 'pt-BR' }).title,
    'Aguardando a sua aprovação',
  )
})

test('the chip names the one source chosen among three, working or not', () => {
  assert.deepEqual(jevOf(snapshots.openrouter, en), {
    icon: 'route',
    label: 'OpenRouter',
    name: 'Jev source: OpenRouter',
    failing: false,
  })
  assert.deepEqual(jevOf(snapshots.openrouter_missing, en), {
    icon: 'route',
    label: 'OpenRouter',
    name: 'Jev source: OpenRouter, not responding',
    failing: true,
  })
  assert.equal(jevOf(skybergaFixtures.byok_ready, pt).label, 'TypeSafe')
  assert.equal(jevOf(skybergaFixtures.idle, pt).label, 'Mexerica Cloud')
  const off = {
    ...snapshots.openrouter,
    decision: { ...snapshots.openrouter.decision, consent: false },
  }

  assert.equal(
    jevOf(off as SessionSnapshot, en).name,
    'Jev source: OpenRouter, off. Only on this Mac.',
  )
})
