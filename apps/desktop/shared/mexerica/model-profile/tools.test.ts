// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import test from 'node:test'

import { validateExecutionOptions, validateToolCall, validateToolResult } from './index.ts'

const name = 'synthetic-tool'
const libraryRevision = '1'
const callId = 'call-a'
const requestRevision = 'request-a'
const inputSchema = {
  type: 'object',
  properties: {
    names: {
      type: 'array',
      minItems: 1,
      maxItems: 2,
      items: { type: 'string', minLength: 1, maxLength: 3 },
    },
    detail: {
      type: 'object',
      properties: {
        kind: { type: 'string', enum: ['a', 'b'] },
        count: { type: 'integer', minimum: 0 },
      },
      required: ['kind', 'count'],
      additionalProperties: false,
    },
  },
  required: ['names'],
  additionalProperties: false,
}
const definition = {
  name,
  libraryRevision,
  inputSchema,
  outputSchema: { type: 'string' },
  consentRequired: true,
}
const dispatch = { callId, libraryRevision, requestRevision, state: 'unsent' } as const
const call = {
  id: callId,
  name,
  requestRevision,
  arguments: { names: ['a'], detail: { kind: 'a', count: 0 } },
}
const approval = { callId, libraryRevision, requestRevision, decision: 'granted' } as const
const request = { definition, dispatch, call, approval, phase: 'ready' } as const

test('tool validation accepts only values matching a supported, closed JSON schema', () => {
  assert.deepEqual(validateToolCall(request), { valid: true })
  assert.deepEqual(
    validateToolCall({ ...request, call: { ...call, arguments: { names: ['🌿'] } } }),
    { valid: true },
  )

  for (const args of [
    { names: [''], detail: { kind: 'a', count: 0 } },
    { names: ['a', 'b', 'c'] },
    { names: ['a'], detail: { kind: 'a', count: 0, extra: true } },
    { names: ['a'], detail: { kind: 'invalid', count: 0 } },
    { names: ['a'], detail: { kind: 'a', count: Number.NaN } },
    { names: ['a'], detail: { kind: 'a', count: 0.5 } },
    { names: [undefined] },
    { names: Array.from({ length: 1 }) },
    Object.create({ names: ['a'] }),
    JSON.parse('{"names":["a"],"__proto__":{}}'),
    '{"names":["a"]}',
  ]) {
    assert.deepEqual(validateToolCall({ ...request, call: { ...call, arguments: args } }), {
      valid: false,
      reason: 'invalid-arguments',
    })
  }
})

test('schema validation fails closed on unsupported keywords, cycles and invalid optional subschemas', () => {
  const cycle = { type: 'object', properties: {}, additionalProperties: false }

  Object.assign(cycle.properties, { cycle })

  for (const schema of [
    { ...inputSchema, $ref: 'elsewhere' },
    { ...inputSchema, additionalProperties: true },
    { ...inputSchema, required: ['missing'] },
    {
      ...inputSchema,
      properties: { ...inputSchema.properties, optional: { type: 'string', pattern: '[a]' } },
    },
    {
      ...inputSchema,
      properties: {
        ...inputSchema.properties,
        optional: { type: 'string', minLength: 4, maxLength: 2 },
      },
    },
    { ...inputSchema, properties: { ...inputSchema.properties, optional: cycle } },
  ]) {
    assert.deepEqual(
      validateToolCall({ ...request, definition: { ...definition, inputSchema: schema } }),
      {
        valid: false,
        reason: 'invalid-schema',
      },
    )
  }
})

test('approval does not transfer across call IDs or library revisions and refusal stays a refusal', () => {
  assert.deepEqual(validateToolCall({ ...request, approval: undefined }), {
    valid: false,
    reason: 'consent-required',
  })
  assert.deepEqual(
    validateToolCall({ ...request, approval: { ...approval, callId: 'other-call' } }),
    { valid: false, reason: 'consent-required' },
  )
  assert.deepEqual(
    validateToolCall({ ...request, approval: { ...approval, decision: 'refused' } }),
    { valid: false, reason: 'refused' },
  )
  assert.deepEqual(
    validateToolCall({ ...request, definition: { ...definition, libraryRevision: '2' } }),
    { valid: false, reason: 'library-changed' },
  )
  const changed = { ...call, requestRevision: 'request-b', arguments: { names: ['b'] } }

  assert.deepEqual(validateToolCall({ ...request, call: changed }), {
    valid: false,
    reason: 'request-changed',
  })
  assert.deepEqual(
    validateToolCall({
      ...request,
      call: changed,
      dispatch: { ...dispatch, requestRevision: changed.requestRevision },
    }),
    { valid: false, reason: 'consent-required' },
  )
})

test('pause and interruption do not dispatch; only a known unsent call can resume', () => {
  assert.deepEqual(validateToolCall({ ...request, phase: 'paused' }), {
    valid: false,
    reason: 'paused',
  })
  assert.deepEqual(validateToolCall({ ...request, phase: 'interrupted' }), {
    valid: false,
    reason: 'interrupted',
  })
  assert.deepEqual(validateToolCall({ ...request, phase: 'resumed' }), { valid: true })
  assert.deepEqual(
    validateToolCall({
      ...request,
      phase: 'resumed',
      dispatch: { ...dispatch, state: 'uncertain' },
    }),
    { valid: false, reason: 'dispatch-uncertain' },
  )
  for (const state of ['sent', 'completed'] as const) {
    assert.deepEqual(
      validateToolCall({ ...request, phase: 'resumed', dispatch: { ...dispatch, state } }),
      { valid: false, reason: 'already-dispatched' },
    )
  }
})

test('a result is validated against the matching call, dispatch and schema, not trusted as approval', () => {
  const result = { callId, name, requestRevision, outcome: 'returned', value: 'synthetic' } as const
  const observation = { definition, dispatch: { ...dispatch, state: 'sent' } as const, result }

  assert.deepEqual(validateToolResult(observation), { valid: true })
  assert.deepEqual(
    validateToolResult({ ...observation, dispatch: { ...dispatch, state: 'uncertain' } }),
    { valid: true },
  )
  assert.deepEqual(validateToolResult({ ...observation, dispatch }), {
    valid: false,
    reason: 'not-dispatched',
  })
  assert.deepEqual(
    validateToolResult({ ...observation, result: { ...result, callId: 'other-call' } }),
    { valid: false, reason: 'result-mismatch' },
  )
  assert.deepEqual(validateToolResult({ ...observation, result: { ...result, value: 1 } }), {
    valid: false,
    reason: 'invalid-result',
  })
  assert.deepEqual(
    validateToolResult({ ...observation, result: { ...result, outcome: 'refused' } }),
    { valid: false, reason: 'refused' },
  )
  assert.deepEqual(
    validateToolResult({ ...observation, definition: { ...definition, outputSchema: undefined } }),
    { valid: false, reason: 'invalid-schema' },
  )
})

test('malformed call phase, consent policy or result outcome cannot validate', () => {
  for (const phase of ['running', undefined] as unknown as (typeof request.phase)[]) {
    assert.deepEqual(validateToolCall({ ...request, phase }), {
      valid: false,
      reason: 'invalid-phase',
    })
  }
  for (const consentRequired of [undefined, null, 'false'] as unknown as boolean[]) {
    assert.deepEqual(
      validateToolCall({ ...request, definition: { ...definition, consentRequired } }),
      {
        valid: false,
        reason: 'invalid-consent-policy',
      },
    )
  }
  for (const outcome of ['unknown', undefined] as unknown as 'returned'[]) {
    assert.deepEqual(
      validateToolResult({
        definition,
        dispatch: { ...dispatch, state: 'sent' },
        result: { callId, name, requestRevision, outcome, value: 'synthetic' },
      }),
      { valid: false, reason: 'invalid-result' },
    )
  }
  assert.deepEqual(
    validateToolCall({
      ...request,
      approval: undefined,
      definition: { ...definition, consentRequired: false },
    }),
    { valid: true },
  )
})

test('effort follows the profile and explicit citations/strict-schema incompatibility', () => {
  const execution = {
    protocol: 'sample-protocol',
    features: ['citations', 'strict-schema'],
    incompatible: [['citations', 'strict-schema']],
    reasoning: { mode: 'adjustable', levels: ['low', 'high'], defaultLevel: 'low' },
    prohibitedParameters: ['forbidden'],
  } as const

  assert.deepEqual(validateExecutionOptions({ execution }), { valid: true })
  assert.deepEqual(
    validateExecutionOptions({ execution, effort: 'high', features: ['citations'] }),
    { valid: true },
  )
  assert.deepEqual(validateExecutionOptions({ execution, effort: 'none' }), {
    valid: false,
    reason: 'unsupported-effort',
  })
  assert.deepEqual(
    validateExecutionOptions({
      execution: { ...execution, reasoning: { mode: 'fixed' } },
      effort: 'low',
    }),
    { valid: false, reason: 'unsupported-effort' },
  )
  assert.deepEqual(
    validateExecutionOptions({ execution, features: ['citations', 'strict-schema'] }),
    { valid: false, reason: 'incompatible-features' },
  )
  assert.deepEqual(validateExecutionOptions({ execution, features: ['forced-tool'] }), {
    valid: false,
    reason: 'unsupported-feature',
  })
  assert.deepEqual(
    validateExecutionOptions({
      execution: { ...execution, features: ['reasoning'], reasoning: { mode: 'unsupported' } },
      features: ['reasoning'],
    }),
    { valid: false, reason: 'unsupported-feature' },
  )
  assert.deepEqual(validateExecutionOptions({ execution, parameters: ['forbidden'] }), {
    valid: false,
    reason: 'prohibited-parameter',
  })
})
