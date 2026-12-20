import assert from 'node:assert/strict'
import { test } from 'node:test'

import { config, setup } from './test-host.ts'
import { TOOL_EXCHANGE_VERSION } from './tool-exchange-contract.ts'

import type { NativeToolAdapter } from './native-tool-turn.ts'
import type { ToolCheckpoint, ToolTurnRef } from './tool-exchange-contract.ts'

const credential = 'fixture-provider-key-0123456789'
const request = {
  conversation: 'fixture-chat',
  prompt: 'fixture prompt',
  text: () => assert.fail('unexpected native output'),
}

test('old peers never enter the native exchange and the existing worker remains usable', async (t) => {
  const { host, id } = setup(t)
  const parts: string[] = []

  await host.connect(id, config, credential)
  await assert.rejects(
    host.turnWithToolExchange(id, request, {
      id: 'fixture-adapter',
      revision: '1',
      peerVersion: undefined,
      authority: () => ({ team: 'team', credentialRevision: '1', termsRevision: '1' }),
      authorizeTool: () => true,
      tools: [],
      run: async () => assert.fail('no call into an older peer'),
    }),
  )
  await host.turn(id, { ...request, text: (part) => parts.push(part) })
  assert.deepEqual(parts, ['[]', request.prompt])
})

test('a selected attachment cannot be downgraded to a native tool exchange', async (t) => {
  const { host, id } = setup(t)
  const run = t.mock.fn(async () => {})

  await host.connect(id, config, credential)
  await assert.rejects(
    host.turnWithToolExchange(
      id,
      {
        ...request,
        attachments: { version: 1, receipt: 'fixture-receipt', turnId: 'fixture-turn' },
      },
      {
        id: 'fixture-adapter',
        revision: '1',
        peerVersion: TOOL_EXCHANGE_VERSION,
        authority: () => ({ team: 'team', credentialRevision: '1', termsRevision: '1' }),
        authorizeTool: () => true,
        tools: [],
        run,
      },
    ),
  )
  assert.equal(run.mock.callCount(), 0)
})

test('the native host resumes a verified tool without repeating it and drops access on authority changes', async (t) => {
  const { host, id } = setup(t)
  let credentialRevision = '1'
  let termsRevision = '1'
  let runs = 0
  let ref!: ToolTurnRef
  let checkpoint!: ToolCheckpoint
  const adapter: NativeToolAdapter = {
    id: 'fixture-adapter',
    revision: '1',
    peerVersion: TOOL_EXCHANGE_VERSION,
    authority: () => ({ team: 'team', credentialRevision, termsRevision }),
    authorizeTool: () => true,
    tools: [
      {
        definition: {
          name: 'fixture',
          libraryRevision: '1',
          inputSchema: { type: 'object', properties: {}, additionalProperties: false },
          output: 'json',
          outputSchema: {
            type: 'object',
            properties: { count: { type: 'integer' } },
            required: ['count'],
            additionalProperties: false,
          },
          consentRequired: false,
        },
        async run({ version, key, name }) {
          runs++

          return { version, key, name, outcome: 'returned', output: 'json', value: { count: runs } }
        },
      },
    ],
    async run({ exchange, connection }) {
      assert.equal(connection.model, config.model)
      assert.equal(await connection.key(), credential)
      ref = exchange.ref
      const call = exchange.prepare('external-call', 'fixture', {})
      const result = await exchange.dispatch(call)

      assert.equal(result.outcome, 'returned')
      checkpoint = exchange.checkpoint(call)
    },
  }

  await host.connect(id, config, credential)
  await host.turnWithToolExchange(id, request, adapter)
  const resume = {
    ...adapter,
    resume: ref,
    async run({ exchange }: Parameters<NativeToolAdapter['run']>[0]) {
      assert.deepEqual(exchange.resume(checkpoint), {
        next: 'reuse',
        outcome: {
          version: 1,
          key: checkpoint.key,
          name: checkpoint.name,
          outcome: 'returned',
          output: 'json',
          value: { count: 1 },
        },
      })
    },
  }

  await host.turnWithToolExchange(id, request, resume)
  assert.equal(runs, 1)
  termsRevision = '2'
  await assert.rejects(host.turnWithToolExchange(id, request, resume))
  termsRevision = '1'
  credentialRevision = '2'
  await assert.rejects(host.turnWithToolExchange(id, request, resume))
  credentialRevision = '1'
  await host.connect(id, config, `${credential}-rotated`)
  await assert.rejects(host.turnWithToolExchange(id, request, resume))
  assert.equal(runs, 1)
})
