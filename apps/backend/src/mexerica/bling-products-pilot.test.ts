import { expect, mock, test } from 'bun:test'

import { executeBlingProductsPilot } from './bling-products-pilot'

type Ports = Parameters<typeof executeBlingProductsPilot>[2]
const binding = { teamId: 'team-a', botId: 'bot-a', connectionId: 'connection-a' }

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
  const grants = new Set<string>()
  const authorize: Ports['authorizeAndDispatch'] = async (auth, dispatch) => {
    const { teamId, botId, connectionId } = auth.binding

    if (grants.has(`${teamId}/${botId}/${connectionId}/${auth.effect}`)) return dispatch()
  }
  const send = mock(sendResponse)
  const authorizeAndDispatch = mock(authorize)

  return {
    grants,
    ports: { send, authorizeAndDispatch },
    grant: (...effects: string[]) => {
      for (const effect of effects) grants.add(`team-a/bot-a/connection-a/${effect}`)
    },
  }
}

test('sends only the four documented product requests with the right permission and connection', async () => {
  const { ports, grant } = fixture()

  grant('read', 'create', 'edit', 'delete')
  for (const [input, data] of [
    [
      { action: 'get', id: 42 },
      { id: 42, nome: 'Produto teste' },
    ],
    [{ action: 'create', name: 'Produto teste' }, { id: 42 }],
    [{ action: 'rename', id: 42, name: 'Nome novo' }, { id: 42 }],
    [{ action: 'delete', id: 42 }, { id: 42 }],
  ] as const) {
    expect(await executeBlingProductsPilot(binding, input, ports)).toEqual({ ok: true, data })
  }

  expect(ports.authorizeAndDispatch.mock.calls.map(([auth]) => auth)).toEqual([
    { binding, service: 'bling', operation: 'get', effect: 'read' },
    { binding, service: 'bling', operation: 'create', effect: 'create' },
    { binding, service: 'bling', operation: 'rename', effect: 'edit' },
    { binding, service: 'bling', operation: 'delete', effect: 'delete' },
  ])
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

test('denies by default, keeps effects separate, and honors revocation on the next action', async () => {
  const { ports, grant, grants } = fixture()
  const remove = { action: 'delete', id: 42 }
  const denied = { ok: false, reason: 'denied' } as const

  expect(await executeBlingProductsPilot(binding, remove, ports)).toEqual(denied)
  grant('read', 'create', 'edit')
  expect(await executeBlingProductsPilot(binding, remove, ports)).toEqual(denied)
  expect(ports.send).not.toHaveBeenCalled()

  grants.clear()
  grant('delete')
  expect(
    await executeBlingProductsPilot(binding, { action: 'create', name: 'Produto teste' }, ports),
  ).toEqual(denied)
  expect(
    await executeBlingProductsPilot(binding, { action: 'rename', id: 42, name: 'Novo' }, ports),
  ).toEqual(denied)
  expect(await executeBlingProductsPilot({ ...binding, botId: 'bot-b' }, remove, ports)).toEqual(
    denied,
  )
  expect(
    await executeBlingProductsPilot({ ...binding, connectionId: 'connection-b' }, remove, ports),
  ).toEqual(denied)
  expect(await executeBlingProductsPilot({ ...binding, teamId: 'team-b' }, remove, ports)).toEqual(
    denied,
  )
  expect(await executeBlingProductsPilot(binding, remove, ports)).toEqual({
    ok: true,
    data: { id: 42 },
  })
  grants.clear()
  expect(await executeBlingProductsPilot(binding, remove, ports)).toEqual(denied)
  expect(ports.send).toHaveBeenCalledTimes(1)
})

test('rejects unknown, generic and bulk operations even with every simulated grant', async () => {
  const { ports, grant } = fixture()

  grant('read', 'create', 'edit', 'delete', 'dangerous')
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
  expect(ports.authorizeAndDispatch).not.toHaveBeenCalled()
  expect(ports.send).not.toHaveBeenCalled()
})

test('fails closed when authorization is unavailable', async () => {
  const { ports } = fixture()

  ports.authorizeAndDispatch.mockRejectedValueOnce(new Error('unavailable'))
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
