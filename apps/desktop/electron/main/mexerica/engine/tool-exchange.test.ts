import assert from 'node:assert/strict'
import { test } from 'node:test'

import { TOOL_EXCHANGE_VERSION } from './tool-exchange-contract.ts'
import { ToolExchange } from './tool-exchange.ts'

import type { ToolDefinition, ToolDispatch, ToolOutcome } from './tool-exchange-contract.ts'

const definition: ToolDefinition = {
  name: 'lookup',
  libraryRevision: 'library-1',
  inputSchema: {
    type: 'object',
    additionalProperties: false,
    properties: { label: { type: 'string', maxLength: 32 } },
    required: ['label'],
  },
  output: 'text',
  outputSchema: { type: 'string', maxLength: 32 },
  consentRequired: true,
}

const answer = ({ version, key, name }: ToolDispatch, value: string): ToolOutcome => ({
  version,
  key,
  name,
  outcome: 'returned',
  output: 'text',
  value,
})

function fixture(run: (call: ToolDispatch) => Promise<ToolOutcome>) {
  const controller = new AbortController()
  const ledger = new ToolExchange()
  const options = {
    peerVersion: TOOL_EXCHANGE_VERSION,
    scope: ['person', 'team', 'credential-1', 'terms-1', 'adapter-1'],
    request: ['fixture prompt'],
    signal: controller.signal,
    current: () => true,
    authorize: () => true,
    approval: ({ version, key, name }: ToolDispatch) =>
      ({ version, key, name, decision: 'granted' }) as const,
    tools: [{ definition, run }] as const,
  }

  return { controller, ledger, options }
}

test('same-name calls bind their own results even when they complete out of order', async () => {
  const pending = new Map<string, (outcome: ToolOutcome) => void>()
  const { ledger, options } = fixture(
    (call) => new Promise((resolve) => pending.set(call.key.callId, resolve)),
  )
  const turn = ledger.open(options)
  const first = turn.prepare('external-1', 'lookup', { label: 'first' })
  const second = turn.prepare('external-2', 'lookup', { label: 'second' })
  const a = turn.dispatch(first)
  const b = turn.dispatch(second)

  await assert.rejects(turn.dispatch(first))
  const settleSecond = pending.get(second.key.callId)

  assert.ok(settleSecond)
  settleSecond(answer(second, '{"looks":"json"}'))
  assert.deepEqual(await b, answer(second, '{"looks":"json"}'))
  const settleFirst = pending.get(first.key.callId)

  assert.ok(settleFirst)
  settleFirst(answer(first, 'one'))
  assert.deepEqual(await a, answer(first, 'one'))
  const checkpoint = turn.checkpoint(first)
  const other = turn.checkpoint(second)

  assert.ok(checkpoint.state === 'completed' && other.state === 'completed')
  assert.notEqual(checkpoint.receiptRef, other.receiptRef)
  assert.deepEqual(turn.resume(checkpoint), {
    next: 'reuse',
    outcome: answer(first, 'one'),
  })
  assert.deepEqual(turn.checkpoint(first), checkpoint)
})

test('older envelopes, changed requests, wrong approval, and revocation do not dispatch', async () => {
  let calls = 0
  const { ledger, options } = fixture(async (call) => {
    calls++

    return answer(call, 'returned')
  })

  for (const peerVersion of [undefined, true, '1', 0, 2]) {
    assert.throws(() => ledger.open({ ...options, peerVersion }))
  }
  const turn = ledger.open(options)
  const call = turn.prepare('external-1', 'lookup', { label: 'first' })

  assert.throws(() => turn.prepare('invalid-input', 'lookup', { label: 7 }))
  await assert.rejects(turn.dispatch({ ...call, phase: 'paused' }))
  await assert.rejects(turn.dispatch({ name: call.name, arguments: call.arguments }))
  await assert.rejects(turn.dispatch({ ...call, arguments: { label: 'changed' } }))
  await assert.rejects(turn.dispatch({ ...call, key: { ...call.key, requestRevision: 'other' } }))
  assert.throws(() => turn.prepare('external-1', 'lookup', { label: 'changed' }))
  assert.throws(() => ledger.open({ ...options, scope: ['another-person'] }, turn.ref))
  assert.throws(() => ledger.open({ ...options, request: ['changed prompt'] }, turn.ref))
  const wrongApproval = ledger.open(
    {
      ...options,
      approval: ({ version, key, name }) => ({
        version,
        key: { ...key, turnId: 'other-turn' },
        name,
        decision: 'granted',
      }),
    },
    turn.ref,
  )

  await assert.rejects(wrongApproval.dispatch(call))
  const revoked = ledger.open({ ...options, authorize: () => false }, turn.ref)

  assert.throws(() => revoked.resume(turn.checkpoint(call)))
  await assert.rejects(revoked.dispatch(call))
  assert.equal(calls, 0)
})

test('only an unsent call can run after interruption, and uncertain work is reconciled once', async () => {
  let calls = 0
  const { ledger, options, controller } = fixture(async () => {
    calls++
    throw new Error('transport disconnected')
  })
  const turn = ledger.open(options)
  const call = turn.prepare('external-1', 'lookup', { label: 'first' })
  const unsent = turn.checkpoint(call)

  controller.abort()
  await assert.rejects(turn.dispatch(call))
  assert.equal(calls, 0)
  const resumed = ledger.open({ ...options, signal: new AbortController().signal }, turn.ref)

  const retry = resumed.resume(unsent)

  assert.deepEqual(retry, { next: 'revalidate', dispatch: { ...call, phase: 'resumed' } })
  assert.ok(retry.next === 'revalidate')
  await assert.rejects(resumed.dispatch(retry.dispatch))
  const uncertain = resumed.checkpoint(call)

  assert.equal(uncertain.state, 'uncertain')
  assert.deepEqual(resumed.resume(uncertain), { next: 'reconcile' })
  await assert.rejects(resumed.dispatch(call))
  assert.throws(() =>
    resumed.reconcile(uncertain, {
      ...answer(call, 'found'),
      key: { ...call.key, turnId: 'other' },
    }),
  )
  assert.deepEqual(resumed.reconcile(uncertain, answer(call, 'found')), answer(call, 'found'))
  assert.throws(() => resumed.reconcile(uncertain, answer(call, 'late')))
  assert.deepEqual(resumed.resume(resumed.checkpoint(call)), {
    next: 'reuse',
    outcome: answer(call, 'found'),
  })
  assert.equal(calls, 1)
})

test('an outstanding decision cannot be reused and fresh authorization is required after it', async () => {
  let calls = 0
  let current = true
  const { ledger, options } = fixture(async (call) => {
    calls++

    return answer(call, 'returned')
  })
  let resolveDecision: () => void = () => undefined
  const decision = new Promise<void>((resolve) => {
    resolveDecision = resolve
  })
  const turn = ledger.open({
    ...options,
    authorize: () => current,
    async approval(call) {
      await decision

      return options.approval(call)
    },
  })
  const call = turn.prepare('external-1', 'lookup', { label: 'first' })
  const first = turn.dispatch(call)

  await assert.rejects(turn.dispatch(call))
  assert.equal(calls, 0)
  current = false
  resolveDecision()
  await assert.rejects(first)
  assert.equal(calls, 0)
})

test('result schema, mode, and revisions are checked and refusals have no value', async () => {
  let calls = 0
  const { ledger, options } = fixture(async (call) => {
    calls++

    return answer(call, 'x'.repeat(33))
  })
  const turn = ledger.open(options)
  const call = turn.prepare('external-1', 'lookup', { label: 'first' })
  const newer = ledger.open(
    {
      ...options,
      tools: [{ ...options.tools[0], definition: { ...definition, libraryRevision: 'library-2' } }],
    },
    turn.ref,
  )

  const invalidOutput = ledger.open({
    ...options,
    tools: [
      {
        ...options.tools[0],
        definition: { ...definition, output: 'json', outputSchema: { $ref: 'anywhere' } },
      },
    ],
  })

  assert.throws(() => invalidOutput.prepare('external-1', 'lookup', { label: 'first' }))
  await assert.rejects(newer.dispatch(call))
  await assert.rejects(turn.dispatch(call))
  const uncertain = turn.checkpoint(call)

  assert.equal(uncertain.state, 'uncertain')
  assert.throws(() => turn.reconcile(uncertain, { name: call.name, result: 'legacy answer' }))
  assert.throws(() => turn.reconcile(uncertain, { ...answer(call, 'right-value'), output: 'json' }))
  assert.throws(() => turn.reconcile(uncertain, { ...answer(call, 'no'), outcome: 'refused' }))

  const refusedOptions = {
    ...options,
    approval: ({ version, key, name }: ToolDispatch) =>
      ({ version, key, name, decision: 'refused' }) as const,
  }
  const refused = ledger.open(refusedOptions)
  const other = refused.prepare('external-2', 'lookup', { label: 'second' })
  const { version, key, name } = other

  assert.deepEqual(await refused.dispatch(other), { version, key, name, outcome: 'refused' })
  await assert.rejects(refused.dispatch(other))
  assert.equal(calls, 1)
})

test('aborting after dispatch hides a late result until independent reconciliation', async () => {
  let resolve!: (value: ToolOutcome) => void
  const { ledger, options, controller } = fixture(
    () =>
      new Promise((done) => {
        resolve = done
      }),
  )
  const turn = ledger.open(options)
  const call = turn.prepare('external-1', 'lookup', { label: 'first' })
  const sent = turn.dispatch(call)

  assert.equal(turn.checkpoint(call).state, 'sent')
  controller.abort()
  resolve(answer(call, 'late'))
  await assert.rejects(sent)
  const paused = turn.checkpoint(call)
  const resumed = ledger.open({ ...options, signal: new AbortController().signal }, turn.ref)

  assert.deepEqual(resumed.resume(paused), { next: 'reconcile' })
  assert.deepEqual(resumed.reconcile(paused, answer(call, 'confirmed')), answer(call, 'confirmed'))
  resumed.close()
  assert.throws(() => resumed.prepare('external-2', 'lookup', { label: 'first' }))
  assert.throws(() => ledger.open({ ...options, signal: new AbortController().signal }, turn.ref))
})
