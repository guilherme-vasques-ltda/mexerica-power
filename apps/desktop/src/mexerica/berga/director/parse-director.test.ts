import assert from 'node:assert/strict'
import { test } from 'node:test'

import { parseBrief } from '../parse-brief.ts'

import {
  parseDirectorLessonAnswer,
  parseDirectorLessons,
  parseDirectorLog,
  parseDirectorModels,
  parseDirectorView,
} from './parse-director.ts'

const full = {
  revision: 7,
  mode: 'autonomous',
  autonomousReady: false,
  intervalMinutes: 15,
  dailyModelWakeLimit: 24,
  dailyNoticeLimit: 0,
  models: [
    { engine: 'berga' },
    { engine: 'codex', model: 'gpt-x', effort: 'xhigh' },
    { engine: 'mexerica-ai', model: 'mexerica-ai/fast' },
  ],
  focus: { kind: 'projects', projectIds: ['p1', 'p2'] },
  offerOpenChat: true,
  role: 'Você coordena as tarefas.',
  roleIsDefault: false,
  wakeMessage: 'Acorde e olhe as tarefas.',
  wakeMessageIsDefault: true,
  compactionPercent: 70,
  limitGuard: '90',
  status: {
    tokensThisWeek: 12500,
    lessons: 4,
  },
}

test('a full Director view is read as the server sent it', () => {
  const view = parseDirectorView(full)

  assert.equal(view.revision, 7)
  assert.equal(view.mode, 'autonomous')
  assert.equal(view.autonomousReady, false)
  assert.equal(view.intervalMinutes, 15)
  assert.equal(view.dailyNoticeLimit, 0, '0 means no notices, not a missing value')
  assert.deepEqual(view.models, [
    { engine: 'berga' },
    { engine: 'codex', model: 'gpt-x', effort: 'xhigh' },
    { engine: 'mexerica-ai', model: 'mexerica-ai/fast' },
  ])
  assert.deepEqual(view.focus, { kind: 'projects', projectIds: ['p1', 'p2'] })
  assert.equal(view.limitGuard, '90')
  assert.equal(view.status.lessons, 4)
})

test('missing fields fall back to the server defaults', () => {
  const view = parseDirectorView({ revision: 0 })

  assert.equal(view.mode, 'learning')
  assert.equal(view.autonomousReady, false)
  assert.equal(view.intervalMinutes, 60)
  assert.equal(view.dailyModelWakeLimit, 12)
  assert.equal(view.dailyNoticeLimit, 3)
  assert.deepEqual(view.models, [{ engine: 'berga' }])
  assert.deepEqual(view.focus, { kind: 'all' })
  assert.equal(view.offerOpenChat, false)
  assert.equal(view.roleIsDefault, true)
  assert.equal(view.compactionPercent, 50)
  assert.equal(view.limitGuard, 'auto')
  assert.equal(view.status.tokensThisWeek, 0)
})

test('values out of range or of the wrong kind read as the safe default', () => {
  const view = parseDirectorView({
    revision: 1,
    mode: 'rogue',
    autonomousReady: 'yes',
    intervalMinutes: 2,
    dailyModelWakeLimit: 99,
    dailyNoticeLimit: -1,
    compactionPercent: 12.5,
    limitGuard: '100',
    focus: { kind: 'everything' },
    offerOpenChat: 1,
    role: 'x'.repeat(5000),
    status: { tokensThisWeek: -5, lessons: 'many' },
  })

  assert.equal(view.mode, 'learning')
  assert.equal(view.autonomousReady, false)
  assert.equal(view.intervalMinutes, 60)
  assert.equal(view.dailyModelWakeLimit, 12)
  assert.equal(view.dailyNoticeLimit, 3)
  assert.equal(view.compactionPercent, 50)
  assert.equal(view.limitGuard, 'auto')
  assert.deepEqual(view.focus, { kind: 'all' })
  assert.equal(view.offerOpenChat, false)
  assert.equal(view.role.length, 4000)
  assert.equal(view.status.tokensThisWeek, 0)
  assert.equal(view.status.lessons, 0)
})

test('a view without a revision cannot be saved, so it is refused', () => {
  assert.throws(() => parseDirectorView({ mode: 'learning' }))
  assert.throws(() => parseDirectorView(null))
  assert.throws(() => parseDirectorView({ revision: '3' }))
})

test('max and ultra never come through as a level, and unknown engines are left out', () => {
  assert.deepEqual(
    parseDirectorModels([
      { engine: 'claude-code', model: 'opus', effort: 'max' },
      { engine: 'codex', effort: 'ultra' },
      { engine: 'skynet', model: 'x' },
      'berga',
    ]),
    [{ engine: 'claude-code', model: 'opus' }, { engine: 'codex' }],
  )
  assert.deepEqual(parseDirectorModels([]), [{ engine: 'berga' }])
  assert.equal(
    parseDirectorModels(Array.from({ length: 6 }, () => ({ engine: 'berga' }))).length,
    4,
  )
})

test('the log keeps what each wake looked at, hides a task the person cannot open, and drops bad lines', () => {
  const log = parseDirectorLog({
    entries: [
      {
        id: 'l1',
        at: '2026-12-17T20:00:00Z',
        kind: 'wake',
        via: 'schedule',
        outcome: 'summarized',
        looked: 6,
        items: [
          { sessionId: 's1', title: 'Deploy', verdict: 'needs_you', reason: 'Pede a chave' },
          { sessionId: 's2', title: 'Sem veredito', verdict: 'maybe' },
          { verdict: 'finished', reason: 'Terminou' },
          { sessionId: 7, title: 'Id inválido', verdict: 'finished' },
        ],
      },
      { id: 'l2', kind: 'settings', note: 'mode: learning → off' },
      { kind: 'wake' },
      { id: 'l3', kind: 'unknown' },
    ],
  })

  assert.equal(log.length, 2)
  assert.equal(log[0].looked, 6)
  assert.deepEqual(log[0].items, [
    { sessionId: 's1', title: 'Deploy', verdict: 'needs_you', reason: 'Pede a chave' },
    { sessionId: '', title: '', verdict: 'finished', reason: 'Terminou' },
  ])
  assert.equal(log[1].note, 'mode: learning → off')
  assert.equal(log[1].looked, 0)
  assert.deepEqual(parseDirectorLog({}), [])
  assert.throws(() => parseDirectorLog(null))
})

test('lessons need an id and a known scope, and parse optional grounding metadata safely', () => {
  const lessons = parseDirectorLessons({
    lessons: [
      {
        id: 'a',
        scope: 'project',
        projectId: 'p1',
        words: 'subir',
        meaning: 'publicar',
        evidence: `  ${'e'.repeat(600)}  `,
        confidence: 'medium',
        confounded: true,
        via: 'chat',
      },
      {
        id: 'legacy',
        scope: 'general',
        words: 'antiga',
        meaning: 'sem metadados',
        evidence: '   ',
        confidence: 'very_high',
        confounded: 'yes',
      },
      { id: 'b', scope: 'galaxy', words: 'x', meaning: 'y' },
      { scope: 'general', words: 'x', meaning: 'y' },
    ],
  })

  assert.equal(lessons.length, 2)
  assert.equal(lessons[0].projectId, 'p1')
  assert.equal(lessons[0].via, 'chat')
  assert.equal(lessons[0].evidence?.length, 500)
  assert.equal(lessons[0].confidence, 'medium')
  assert.equal(lessons[0].confounded, true)
  assert.equal(lessons[1].evidence, undefined)
  assert.equal(lessons[1].confidence, undefined)
  assert.equal(lessons[1].confounded, undefined)
  assert.equal(
    parseDirectorLessonAnswer({ lesson: { id: 'c', scope: 'general', words: 'a', meaning: 'b' } })
      .via,
    'window',
  )
  assert.throws(() => parseDirectorLessonAnswer({ lesson: { id: 'c' } }))
})

const brief = (items: unknown[]) => ({ items, preferences: {}, sources: {}, cadence: {} })

const line = (n: number) => ({
  sessionId: `s${String(n)}`,
  title: `Tarefa ${String(n)}`,
  verdict: 'unblocked',
  reason: 'Respondeu',
})

test('the brief reads the Director summary, up to five lines, and accepts an older server', () => {
  const [withLines, empty, old, other] = parseBrief(
    brief([
      {
        id: 'director.a',
        kind: 'director',
        title: 'Resumo',
        director: { lines: [1, 2, 3, 4, 5, 6].map(line) },
      },
      { id: 'director.b', kind: 'director', title: 'Resumo', director: { lines: [] } },
      { id: 'director.c', kind: 'director', title: 'Resumo' },
      { id: 'x', kind: 'meeting', director: { lines: [line(1)] } },
    ]),
  ).items

  assert.equal(withLines.director?.lines.length, 5)
  assert.deepEqual(empty.director, { lines: [] })
  assert.equal(old.director, undefined)
  assert.equal(other.director, undefined, 'only a director item carries lines')
})

test('personal models and decision choices only carry recognized connection metadata', () => {
  const runtimeId = 'local_owner_device'
  const id = 'ab'.repeat(32)
  const model = { engine: 'mexerica-engine', runtimeId, model: 'provider/model' }
  const decision = { id, route: 'vercel-gemini', label: 'Laptop' }
  const fields = {
    revision: 1,
    models: [model],
    personalModels: [
      { runtimeId, label: 'One', models: ['provider/model', null, ''] },
      { runtimeId: '!', label: 'Two', models: ['other'] },
    ],
    decisionConnection: id,
    decisionConnections: [
      { ...decision, unexpected: true },
      { ...decision, route: 'arbitrary' },
      { ...decision, id: 'none' },
    ],
  }

  const view = parseDirectorView(fields)

  assert.deepEqual(view.models, [model])
  assert.deepEqual(view.personalModels, [{ runtimeId, label: 'One', models: ['provider/model'] }])
  assert.equal(view.decisionConnection, id)
  assert.deepEqual(view.decisionConnections, [decision])
  const cloud = parseDirectorView({ ...fields, managedModels: true })

  assert.deepEqual(cloud.models, [{ engine: 'mexerica-ai' }])
  assert.equal(cloud.personalModels, undefined)
  assert.equal(cloud.decisionConnections, undefined)
  assert.equal(cloud.decisionConnection, undefined)
  assert.equal(parseDirectorView({ revision: 1 }).decisionConnections, undefined)
})
