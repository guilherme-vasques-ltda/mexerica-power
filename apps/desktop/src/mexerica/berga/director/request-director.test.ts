import assert from 'node:assert/strict'
import { test } from 'node:test'

import { bergaRequest } from '../request.ts'

import type { BergaOperation } from '../types.ts'

const base = '/teams/t1/berga'
const run = (op: unknown) => bergaRequest('t1', op as BergaOperation)
const save = (change: Record<string, unknown>) =>
  run({ kind: 'directorSetSettings', settings: { revision: 1, ...change } })
const saveModels = (models: unknown) => save({ models })

test('the Director routes are the contract’s', () => {
  assert.deepEqual(run({ kind: 'director' }), { method: 'GET', path: `${base}/director` })
  assert.deepEqual(run({ kind: 'directorLog' }), { method: 'GET', path: `${base}/director/log` })
  assert.deepEqual(run({ kind: 'directorReset' }), {
    method: 'POST',
    path: `${base}/director/reset`,
    body: {},
  })
  assert.deepEqual(run({ kind: 'directorWake', wake: 'sweep', locale: 'pt-BR' }), {
    method: 'POST',
    path: `${base}/director/wake`,
    body: { kind: 'sweep', locale: 'pt-BR' },
  })
  assert.throws(() => run({ kind: 'directorWake', wake: 'forever' }))
  assert.deepEqual(run({ kind: 'directorLessons' }), {
    method: 'GET',
    path: `${base}/director/lessons`,
  })
  assert.deepEqual(run({ kind: 'directorRemoveLesson', id: 'l1' }), {
    method: 'DELETE',
    path: `${base}/director/lessons/l1`,
  })
  assert.throws(() => run({ kind: 'directorRemoveLesson', id: '../x' }))
})

test('saving the settings always sends the revision it was made on', () => {
  const request = run({
    kind: 'directorSetSettings',
    settings: { revision: 4, mode: 'off', role: null, locale: 'pt-BR' },
  })

  assert.deepEqual(request, {
    method: 'PUT',
    path: `${base}/director/settings`,
    body: { revision: 4, mode: 'off', role: null, locale: 'pt-BR' },
  })
  assert.throws(() => run({ kind: 'directorSetSettings', settings: { mode: 'off' } }), /settings/)
  assert.throws(
    () => run({ kind: 'directorSetSettings', settings: { revision: 4, locale: 'pt-BR' } }),
    /settings/,
    'a locale alone changes nothing',
  )
})

test('the settings stay inside the contract’s limits', () => {
  assert.doesNotThrow(() => save({ intervalMinutes: 5 }))
  assert.doesNotThrow(() => save({ intervalMinutes: 1440 }))
  assert.throws(() => save({ intervalMinutes: 4 }))
  assert.throws(() => save({ dailyModelWakeLimit: 49 }))
  assert.doesNotThrow(() => save({ dailyNoticeLimit: 0 }))
  assert.throws(() => save({ compactionPercent: 96 }))
  assert.throws(() => save({ limitGuard: '70' }))
  assert.throws(() => save({ role: 'x'.repeat(4001) }))
  assert.throws(() => save({ wakeMessage: 'x'.repeat(501) }))
  assert.throws(() => save({ focus: { kind: 'pinned', sessionIds: ['../../x'] } }))
  assert.deepEqual(
    (save({ focus: { kind: 'pinned', sessionIds: ['s1'] } }).body as { focus: unknown }).focus,
    { kind: 'pinned', sessionIds: ['s1'] },
  )
})

test('a max or ultra level never reaches the server, and at most four models go', () => {
  assert.throws(() => saveModels([{ engine: 'codex', effort: 'max' }]))
  assert.throws(() => saveModels([{ engine: 'claude-code', effort: 'ultra' }]))
  assert.throws(() => saveModels([]))
  assert.throws(() => saveModels(Array.from({ length: 5 }, () => ({ engine: 'berga' }))))
  assert.throws(() => saveModels([{ engine: 'skynet' }]))
  assert.deepEqual(
    (
      saveModels([
        { engine: 'berga', model: 'ignored' },
        { engine: 'codex', model: ' gpt ', effort: 'high' },
      ]).body as { models: unknown }
    ).models,
    [{ engine: 'berga' }, { engine: 'codex', model: 'gpt', effort: 'high' }],
  )
})

test('lessons are checked before they leave', () => {
  assert.deepEqual(
    run({
      kind: 'directorAddLesson',
      lesson: {
        scope: 'task',
        sessionId: 's1',
        words: ' subir ',
        meaning: 'publicar',
        evidence: '  PR #12 pediu revisão antes de subir  ',
        confidence: 'high',
        confounded: true,
      },
    }),
    {
      method: 'POST',
      path: `${base}/director/lessons`,
      body: {
        scope: 'task',
        sessionId: 's1',
        words: 'subir',
        meaning: 'publicar',
        evidence: 'PR #12 pediu revisão antes de subir',
        confidence: 'high',
        confounded: true,
      },
    },
  )
  assert.throws(() =>
    run({ kind: 'directorAddLesson', lesson: { scope: 'task', words: 'a', meaning: 'b' } }),
  )
  assert.throws(() =>
    run({ kind: 'directorAddLesson', lesson: { scope: 'general', words: ' ', meaning: 'b' } }),
  )
  for (const bad of [
    { evidence: '   ' },
    { evidence: 'x'.repeat(501) },
    { evidence: null },
    { confidence: 'certain' },
    { confidence: null },
    { confounded: 'yes' },
    { confounded: null },
  ]) {
    assert.throws(() =>
      run({
        kind: 'directorAddLesson',
        lesson: { scope: 'general', words: 'subir', meaning: 'publicar', ...bad },
      }),
    )
  }
  assert.deepEqual(run({ kind: 'directorEditLesson', id: 'l1', lesson: { meaning: 'novo' } }), {
    method: 'PUT',
    path: `${base}/director/lessons/l1`,
    body: { meaning: 'novo' },
  })
  assert.deepEqual(
    run({
      kind: 'directorEditLesson',
      id: 'l1',
      lesson: { evidence: null, confidence: null, confounded: null },
    }),
    {
      method: 'PUT',
      path: `${base}/director/lessons/l1`,
      body: { evidence: null, confidence: null, confounded: null },
    },
  )
  assert.throws(() => run({ kind: 'directorEditLesson', id: 'l1', lesson: { evidence: ' ' } }))
  assert.throws(() => run({ kind: 'directorEditLesson', id: 'l1', lesson: {} }))
})

test('the optional veto provider can be selected or cleared, never set to an arbitrary address', () => {
  for (const decisionModel of ['gemini', 'jev', null])
    assert.deepEqual(save({ decisionModel }).body, { revision: 1, decisionModel })
  assert.throws(() => save({ decisionModel: 'other' }))
})

test('personal choices keep their exact binding and accept one decision source at most', () => {
  const model = {
    engine: 'mexerica-engine',
    runtimeId: 'local_person_device',
    model: 'provider/model',
  }
  const id = 'a'.repeat(64)

  assert.deepEqual(saveModels([{ ...model, unknown: true }]).body, { revision: 1, models: [model] })
  assert.throws(() => saveModels([{ ...model, runtimeId: '../other' }]))
  assert.throws(() => saveModels([{ ...model, engine: 'claude-code' }]))
  assert.throws(() => saveModels([{ ...model, model: undefined }]))
  assert.throws(() => saveModels([{ ...model, runtimeId: undefined }]))
  assert.throws(() => saveModels([{ ...model, effort: 'low' }]))
  assert.deepEqual(save({ decisionConnection: id, decisionModel: null }).body, {
    revision: 1,
    decisionConnection: id,
    decisionModel: null,
  })
  assert.deepEqual(save({ decisionConnection: null, decisionModel: null }).body, {
    revision: 1,
    decisionConnection: null,
    decisionModel: null,
  })
  assert.throws(() => save({ decisionConnection: id, decisionModel: 'gemini' }))
  assert.throws(() => save({ decisionConnection: 'invalid' }))
})
