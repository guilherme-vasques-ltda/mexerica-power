import { expect, test } from 'bun:test'
import * as sky from '@mexerica/skyberga/v1.3'
import * as v11 from './index.ts'
import * as v12 from './v1.2.ts'
import { createV13Fixtures, skybergaFixtures, v12Fixtures, v13Fixtures } from './fixtures.ts'

const scope = { sessionId: 'session-demo', generation: 3 }
const pending = { ...scope, requestId: 'request-demo', minConfidence: 0.9 }
const direct = ['gemini', 'openai'] as const
const { keys, reuse, snapshots, results } = v13Fixtures

test('1.3 exports a new vocabulary without widening older IPC readers', () => {
  expect(sky.SKYBERGA_CONTRACT_VERSION).toBe('1.3')
  expect(sky.SKYBERGA_VERSION).toBe(2)
  expect(v11.v13.isSessionSnapshot).toBe(sky.isSessionSnapshot)
  expect(sky.SKYBERGA_IPC).toEqual(v12.SKYBERGA_IPC)
  expect(sky.SKYBERGA_POINT_IPC).toEqual(v12.SKYBERGA_POINT_IPC)
  for (const s of [...Object.values(skybergaFixtures), ...Object.values(v12Fixtures.snapshots)])
    expect(sky.isSessionSnapshot(s)).toBe(true)
  for (const source of direct) {
    const command = { ...scope, type: 'configureDecision', source, consent: true }
    expect(sky.isSessionCommand(command)).toBe(true)
    expect(sky.isSessionCommand({ ...command, reuseMexericaKey: true })).toBe(false)
    for (const old of [v11, v12]) {
      expect(old.isJevSource(source)).toBe(false)
      expect(old.isJevKeySource(source)).toBe(false)
      expect(old.isDecisionConfig(snapshots[source].decision)).toBe(false)
      expect(old.isDecisionResult(results[source])).toBe(false)
      expect(old.isSessionCommand(command)).toBe(false)
      expect(old.isSessionSnapshot(snapshots[source])).toBe(false)
      expect(old.isJevKeyStatus(keys[source])).toBe(false)
      expect(old.keyPromptSource([source])).toBeNull()
    }
  }
})

test('all five origins pin one model across configuration and every result branch', () => {
  expect(sky.JEV_SOURCES).toEqual(['cloud', 'byok', 'openrouter', 'gemini', 'openai'])
  expect(sky.JEV_MODELS).toEqual({
    cloud: 'jev-1.14.0',
    byok: 'jev-1.16.0',
    openrouter: 'typesafe/jev-1.14',
    gemini: 'gemini-decision-2',
    openai: 'gpt-6-luna',
  })
  expect(sky.DECISION_PRIMITIVES).toEqual({
    gemini: ['noul', 'choice'],
    openai: ['predicate', 'choice'],
  })
  for (const source of sky.JEV_SOURCES) {
    expect(sky.isJevSource(source)).toBe(true)
    expect(sky.isJevKeySource(source)).toBe(source !== 'cloud')
    for (const model of [...Object.values(sky.JEV_MODELS), 'auto', null]) {
      const matches = model === sky.JEV_MODELS[source]
      expect(sky.isJevModel(model)).toBe(model !== null && model !== 'auto')
      expect(sky.isJevModelFor(source, model)).toBe(matches)
      expect(
        sky.isDecisionConfig({ source, model, consent: true, availability: 'available' }),
      ).toBe(matches)
      for (const answer of [
        results.gemini,
        results.openai_failed,
        { ...scope, requestId: 'r', status: 'abstained', reason: 'ambiguous', confidence: 0.3 },
      ]) {
        expect(
          sky.isDecisionResult({
            ...answer,
            source,
            model,
            ...(answer.status === 'error' ? { code: 'unavailable' } : {}),
          }),
        ).toBe(matches)
      }
    }
  }
  for (const value of ['auto', 'Gemini', 'OPENAI', 'constructor', null, {}]) {
    expect(sky.isJevSource(value)).toBe(false)
    expect(sky.isJevModelFor(value, undefined)).toBe(false)
    expect(sky.isDecisionConfig({ ...snapshots.gemini.decision, source: value })).toBe(false)
  }
})

test('only an empty prompt defaults to TypeSafe and the four Keychain destinations are isolated', () => {
  expect(sky.keyPromptSource([])).toBe('byok')
  const fields = {
    byok: 'keySaved',
    openrouter: 'openrouterKeySaved',
    gemini: 'geminiKeySaved',
    openai: 'openaiKeySaved',
  } as const satisfies Record<sky.JevKeySource, keyof sky.JevKeyStatus>
  for (const source of sky.JEV_SOURCES) {
    if (source === 'cloud') continue
    const field = fields[source]
    expect(sky.keyPromptSource([source])).toBe(source)
    for (const other of sky.JEV_SOURCES)
      expect(sky.hasJevKey({ keySaved: false, [field]: true }, other)).toBe(other === source)
  }
  for (const args of [
    null,
    'gemini',
    ['cloud'],
    [undefined],
    ['openai', 'gemini'],
    ['auto'],
    Object.assign(['openai'], { key: 'x' }),
  ]) {
    expect(sky.isKeyPromptArgs(args)).toBe(false)
    expect(sky.keyPromptSource(args)).toBeNull()
  }
})

test('closed boolean projections reject secret fields and conflicting discovery facts', () => {
  for (const value of [
    {},
    { keySaved: 1 },
    { keySaved: false, geminiOAuthOnly: 'true' },
    { ...keys.openai, openaiKeySaved: undefined },
    { ...keys.gemini_mexerica, geminiOAuthOnly: true },
    { ...keys.openai_mexerica, openaiOAuthOnly: true },
    { ...keys.openai, openaiMexericaKeyAvailable: 'yes' },
    { ...keys.gemini, reuseMexericaKey: true },
  ]) {
    expect(sky.isJevKeyStatus(value)).toBe(false)
    expect(sky.hasJevKey(value, 'gemini')).toBe(false)
  }
  for (const field of ['apiKey', 'token', 'authorization', 'GEMINI_API_KEY', 'OPENAI_API_KEY']) {
    const extra = { [field]: 'private' }
    expect(sky.isJevKeyStatus({ ...keys.gemini, ...extra })).toBe(false)
    expect(sky.isMexericaKeyReuse({ ...reuse.openai, ...extra })).toBe(false)
    expect(sky.isDecisionConfig({ ...snapshots.openai.decision, ...extra })).toBe(false)
    expect(sky.isDecisionResult({ ...results.gemini, ...extra })).toBe(false)
    expect(sky.isSessionSnapshot({ ...snapshots.openai, ...extra })).toBe(false)
  }
})

for (const source of direct) {
  const other = source === 'gemini' ? 'openai' : 'gemini'
  const discovered = source === 'gemini' ? keys.gemini_mexerica : keys.openai_mexerica
  const oauth = source === 'gemini' ? keys.antigravity_oauth : keys.codex_oauth
  const own = keys[source]
  const config = snapshots[source].decision
  const answer = results[source]

  test(source + ' requires current matching opt-in and never switches credential stores', () => {
    expect(sky.jevKeyOrigin(discovered, source)).toBeNull()
    expect(sky.hasJevKey(discovered, source, reuse[source])).toBe(true)
    expect(sky.jevKeyOrigin(discovered, source, reuse[source])).toBe('mexerica')
    expect(sky.jevKeyOrigin({ ...own, ...discovered }, source)).toBe('keychain')
    expect(sky.jevKeyOrigin({ ...own, ...discovered }, source, reuse[source])).toBe('mexerica')
    expect(sky.jevKeyOrigin(own, source, reuse[source])).toBeNull()
    expect(sky.hasJevKey(oauth, source)).toBe(false)
    expect(sky.hasJevKey(oauth, source, reuse[source])).toBe(false)
    expect(sky.jevKeyOrigin({ ...oauth, ...own }, source)).toBe('keychain')
    for (const invalid of [
      true,
      false,
      null,
      {},
      reuse[other],
      { source, consent: true },
      { ...reuse[source], consent: false },
      { ...reuse[source], reuseMexericaKey: false },
    ]) {
      expect(sky.hasJevKey({ ...own, ...discovered }, source, invalid)).toBe(false)
    }
    for (const dest of ['cloud', 'byok', 'openrouter', other])
      expect(
        sky.hasJevKey(
          { ...discovered, keySaved: true, openrouterKeySaved: true },
          dest,
          reuse[source],
        ),
      ).toBe(false)
  })

  test(source + ' denies stale requests, revoked consent and cross-provider decisions', () => {
    expect(sky.decisionRisk('allow', config, pending, answer)).toBe('approval')
    expect(sky.decisionRisk('deny', config, pending, answer)).toBe('deny')
    expect(sky.decisionRisk('approval', config, pending, { ...answer, risk: 'allow' })).toBe(
      'approval',
    )
    expect(sky.decisionRisk('allow', { ...config, consent: false }, pending, answer)).toBe('deny')
    for (const availability of ['missing_key', 'invalid_key', 'offline'] as const)
      expect(sky.decisionRisk('allow', { ...config, availability }, pending, answer)).toBe('deny')
    expect(sky.isDecisionConfig({ ...config, availability: 'budget_exhausted' })).toBe(false)
    for (const alternate of sky.JEV_SOURCES) {
      const result = { ...answer, source: alternate, model: sky.JEV_MODELS[alternate] }
      expect(sky.decisionRisk('allow', config, pending, result)).toBe(
        alternate === source ? 'approval' : 'deny',
      )
    }
    for (const change of [
      { generation: 4 },
      { requestId: 'stale' },
      { sessionId: 'other' },
      { confidence: 0.1 },
      { confidence: Infinity },
      { risk: 'deny' },
    ])
      expect(sky.decisionRisk('allow', config, pending, { ...answer, ...change })).toBe('deny')
  })

  test(source + ' normalizes failures into valid source-bound HUD, action and IPC errors', () => {
    for (const [reason, error] of Object.entries(sky.DECISION_ERRORS[source])) {
      const result = { ...scope, requestId: 'request-demo', source, status: 'error', code: reason }
      expect(sky.isDecisionResult(result)).toBe(true)
      expect(sky.decisionRisk('allow', config, pending, result)).toBe('deny')
      expect(sky.decisionErrorFor(source, reason)).toBe(error)
      expect(sky.isErrorCode(error)).toBe(true)
      expect(sky.isErrorForSource(other, error)).toBe(false)
      expect(
        sky.isSessionSnapshot({
          ...snapshots.gemini_missing,
          jevSource: source,
          decision: config,
          error,
        }),
      ).toBe(true)
      expect(
        sky.isSessionSnapshot({
          ...snapshots.gemini_missing,
          jevSource: other,
          decision: snapshots[other].decision,
          error,
        }),
      ).toBe(false)
      expect(sky.isActionResult({ ...v12Fixtures.results.uncertain, error })).toBe(true)
      expect(sky.isCommandReply({ ok: false, error })).toBe(true)
      expect(v12.isCommandReply({ ok: false, error })).toBe(false)
    }
    for (const reason of [
      'cloud_unavailable',
      'byok_unavailable',
      'budget_exhausted',
      sky.DECISION_ERRORS[other].failed,
      'unexpected',
    ]) {
      expect(sky.isErrorForSource(source, reason)).toBe(false)
      expect(sky.decisionErrorFor(source, reason)).toBe('comm_error')
      expect(
        sky.isDecisionResult({
          ...results.gemini_failed,
          source,
          model: answer.model,
          code: reason,
        }),
      ).toBe(false)
    }
    expect(sky.decisionErrorFor(source, 'consent_required')).toBe('consent_required')
    expect(sky.decisionErrorFor(source, 'offline')).toBe(sky.DECISION_ERRORS[source].unavailable)
    expect(sky.decisionErrorFor(source, 'timeout')).toBe(sky.DECISION_ERRORS[source].unavailable)
    expect(sky.decisionErrorFor(source, 'invalid_response')).toBe(
      sky.DECISION_ERRORS[source].failed,
    )
  })
}

test('1.3 fixture round trips preserve provider, crop expiration and IPC boundaries', () => {
  const copy = JSON.parse(JSON.stringify(createV13Fixtures(42))) as typeof v13Fixtures
  for (const status of Object.values(copy.keys)) expect(sky.isJevKeyStatus(status)).toBe(true)
  for (const permit of Object.values(copy.reuse)) expect(sky.isMexericaKeyReuse(permit)).toBe(true)
  for (const result of Object.values(copy.results)) expect(sky.isDecisionResult(result)).toBe(true)
  for (const snapshot of Object.values(copy.snapshots)) {
    expect(sky.isSessionSnapshot(snapshot)).toBe(true)
    expect(sky.isCommandReply({ ok: true, snapshot })).toBe(true)
    expect(sky.isPointPinResult({ ok: true, snapshot })).toBe(true)
    expect(sky.isSessionSnapshot({ ...snapshot, jevSource: 'cloud' })).toBe(false)
  }
  for (const crop of [copy.snapshots.gemini_crop, copy.snapshots.openai_crop]) {
    const confirm = {
      ...scope,
      type: 'confirmPointingCrop',
      selectionId: crop.selection.selectionId,
      confirmed: true,
    }
    expect(sky.confirmsCurrentCrop(crop, confirm, 42)).toBe(true)
    expect(sky.confirmsCurrentCrop(crop, confirm, 42 + sky.CROP_TTL_MS)).toBe(false)
  }
})

test('OpenRouter defaults to Jev and binds the exact choice to the pending decision', () => {
  const [jev, gemini] = sky.OPENROUTER_DECISION_MODELS
  expect([jev, gemini]).toEqual(['typesafe/jev-1.14', 'google/gemini-decision-2'])
  expect(sky.JEV_MODELS.openrouter).toBe(jev)
  const base = { source: 'openrouter', consent: true, availability: 'available' } as const
  const answer = { ...results.gemini, source: base.source, model: gemini }
  for (const model of [jev, gemini, sky.JEV_MODELS.gemini, 'auto', null]) {
    const allowed = model === jev || model === gemini
    expect(sky.isOpenRouterDecisionModel(model)).toBe(allowed)
    expect(sky.isJevModelFor(base.source, model)).toBe(allowed)
    expect(sky.isDecisionConfig({ ...base, model })).toBe(allowed)
    expect(sky.isDecisionResult({ ...answer, model })).toBe(allowed)
  }
  expect(sky.isJevModelFor('gemini', gemini)).toBe(false)
  expect(sky.decisionRisk('allow', base, pending, answer)).toBe('deny')
  expect(sky.decisionRisk('allow', { ...base, model: gemini }, pending, answer)).toBe('approval')
  expect(
    sky.decisionRisk('allow', { ...base, model: gemini }, pending, { ...answer, model: jev }),
  ).toBe('deny')
})
