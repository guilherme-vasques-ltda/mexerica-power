import { expect, mock, test } from 'bun:test'

import { executeBlingProductsPilot } from './bling-products-pilot'

import type { ConnectionEffect, ConnectionPolicy } from './connection-policy'
import type { ConnectionPolicyStore } from './connection-policy-store'

type Ports = Parameters<typeof executeBlingProductsPilot>[2]
const binding = {
  teamId: 'team-a',
  botId: 'bot-a',
  connection: 'personal:000000000000000000000001',
  service: 'bling',
} as const
const operations = [
  { effect: 'read', input: { action: 'get', id: 42 }, data: { id: 42, nome: 'Produto teste' } },
  { effect: 'create', input: { action: 'create', name: 'Produto teste' }, data: { id: 42 } },
  { effect: 'edit', input: { action: 'rename', id: 42, name: 'Nome novo' }, data: { id: 42 } },
  { effect: 'delete', input: { action: 'delete', id: 42 }, data: { id: 42 } },
] as const
const denied = { ok: false, reason: 'denied' } as const

const sendResponse: Ports['send'] = (_, request) => {
  switch (request.method) {
    case 'GET':
      return Promise.resolve({
        status: 200,
        body: { data: { id: 42, nome: 'Produto teste', extra: 'omit' } },
      })
    case 'POST':
      return Promise.resolve({ status: 201, body: { data: { id: 42 } } })
    case 'PATCH':
      return Promise.resolve({ status: 200, body: { data: { id: 42 } } })
    case 'DELETE':
      return Promise.resolve({ status: 204 })
  }
}

function fixture() {
  let policy: ConnectionPolicy | null = null
  const readPolicy: ConnectionPolicyStore['read'] = (pair) => {
    const matches =
      pair.teamId === binding.teamId &&
      pair.botId === binding.botId &&
      pair.connection === binding.connection

    return Promise.resolve(matches ? policy : null)
  }
  const send = mock(sendResponse)
  const read = mock(readPolicy)

  return {
    ports: { send, policyStore: { read, save: () => Promise.resolve(null) } },
    grant: (...effects: ConnectionEffect[]) => {
      policy = { mode: 'selected', effects, revision: 1 }
    },
    revoke: () => {
      policy = { mode: 'none', effects: [], revision: 2 }
    },
  }
}

test('each category grants only its own documented product operation', async () => {
  const { ports, grant } = fixture()

  for (const { effect } of operations) {
    grant(effect)
    for (const operation of operations) {
      const result = await executeBlingProductsPilot(binding, operation.input, ports)

      expect(result).toEqual(
        effect === operation.effect ? { ok: true, data: operation.data } : denied,
      )
    }
  }

  expect(ports.policyStore.read.mock.calls).toEqual(Array.from({ length: 16 }, () => [binding]))
  expect(ports.send.mock.calls).toEqual([
    [binding, { method: 'GET', path: '/produtos/42' }],
    [
      binding,
      {
        method: 'POST',
        path: '/produtos',
        body: { nome: 'Produto teste', tipo: 'P', formato: 'S', situacao: 'I' },
      },
    ],
    [binding, { method: 'PATCH', path: '/produtos/42', body: { nome: 'Nome novo' } }],
    [binding, { method: 'DELETE', path: '/produtos/42' }],
  ])
})

test('denies all four operations by default without contacting the provider', async () => {
  const { ports } = fixture()

  for (const { input } of operations) {
    expect(await executeBlingProductsPilot(binding, input, ports)).toEqual(denied)
  }
  expect(ports.policyStore.read).toHaveBeenCalledTimes(4)
  expect(ports.send).not.toHaveBeenCalled()
})

test('is bound to the exact team, bot and connection and rereads after revocation', async () => {
  const { ports, grant, revoke } = fixture()
  const remove = { action: 'delete', id: 42 }

  grant('delete')
  expect(await executeBlingProductsPilot({ ...binding, botId: 'bot-b' }, remove, ports)).toEqual(
    denied,
  )
  expect(
    await executeBlingProductsPilot(
      { ...binding, connection: 'personal:000000000000000000000002' },
      remove,
      ports,
    ),
  ).toEqual(denied)
  expect(await executeBlingProductsPilot({ ...binding, teamId: 'team-b' }, remove, ports)).toEqual(
    denied,
  )
  expect(await executeBlingProductsPilot(binding, remove, ports)).toEqual({
    ok: true,
    data: { id: 42 },
  })
  revoke()
  expect(await executeBlingProductsPilot(binding, remove, ports)).toEqual(denied)
  expect(ports.send).toHaveBeenCalledTimes(1)
})

test('rejects unknown, generic and bulk operations even in all-actions mode', async () => {
  const { ports } = fixture()

  ports.policyStore.read.mockResolvedValue({ mode: 'all', effects: [], revision: 1 })
  for (const input of [
    { action: 'deleteAccount' },
    { action: 'deleteAllTables' },
    { action: 'deleteProducts', ids: [1, 2] },
    { action: 'request', method: 'DELETE', path: '/produtos' },
    { action: 'delete', id: 42, ids: [1, 2] },
    { action: 'delete', id: '42/../../contas' },
    { action: 'delete', id: Number.MAX_SAFE_INTEGER + 1 },
    { action: 'rename', id: 42, name: 'Novo', variacoes: [] },
    { action: 'create', name: ' ' },
    { action: 'create', name: 'a'.repeat(121) },
  ]) {
    expect(await executeBlingProductsPilot(binding, input, ports)).toEqual({
      ok: false,
      reason: 'unsupported-input',
    })
  }
  expect(ports.policyStore.read).not.toHaveBeenCalled()
  expect(ports.send).not.toHaveBeenCalled()
})

test('rejects a different provider or an invalid reference before consulting the policy', async () => {
  const { ports } = fixture()

  for (const invalid of [
    { ...binding, connection: 'Bling 1' },
    { ...binding, service: 'other-provider' },
  ]) {
    expect(await executeBlingProductsPilot(invalid, operations[0].input, ports)).toEqual({
      ok: false,
      reason: 'unsupported-input',
    })
  }
  expect(ports.policyStore.read).not.toHaveBeenCalled()
  expect(ports.send).not.toHaveBeenCalled()
})

test('fails closed when authorization is unavailable', async () => {
  const { ports } = fixture()

  ports.policyStore.read.mockRejectedValueOnce(new Error('unavailable'))
  expect(await executeBlingProductsPilot(binding, { action: 'delete', id: 42 }, ports)).toEqual({
    ok: false,
    reason: 'dispatch-failed',
  })
  expect(ports.send).not.toHaveBeenCalled()
})

test('does not retry provider denial or expose raw response errors', async () => {
  const { ports, grant } = fixture()

  grant('delete')
  ports.send.mockResolvedValueOnce({ status: 403, body: { detail: 'not for output' } })
  expect(await executeBlingProductsPilot(binding, { action: 'delete', id: 42 }, ports)).toEqual({
    ok: false,
    reason: 'provider-rejected',
  })
  expect(ports.send).toHaveBeenCalledTimes(1)
})

test('rejects malformed and mismatched provider responses', async () => {
  const { ports, grant } = fixture()

  grant('read')
  for (const body of [{ data: { id: 42 } }, { data: { id: 43, nome: 'Outro' } }]) {
    ports.send.mockResolvedValueOnce({ status: 200, body })
    expect(await executeBlingProductsPilot(binding, { action: 'get', id: 42 }, ports)).toEqual({
      ok: false,
      reason: 'invalid-response',
    })
  }
})
