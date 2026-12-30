import { expect, mock, test } from 'bun:test'

import { routineCatalogHandler } from './routine-catalog'

type Send = Parameters<typeof routineCatalogHandler>[0]

test('routes routine catalog requests to the existing team API without choosing a connection', async () => {
  const send = mock(async (_request: Parameters<Send>[0]) =>
    Response.json({ connections: [{ id: 'work' }] }),
  )
  const handle = routineCatalogHandler(send)

  await handle({ operation: 'list' })
  await handle({ operation: 'detail', connection: 'work', action: 'GMAIL_GET_PROFILE' })
  await handle({ operation: 'execute', connection: 'work', action: 'GMAIL_GET_PROFILE' })
  expect(send.mock.calls.map(([request]) => request)).toEqual([
    { path: '/connections', method: 'GET' },
    { path: '/actions/GMAIL_GET_PROFILE?connection=work', method: 'GET' },
    {
      path: '/execute',
      method: 'POST',
      body: JSON.stringify({ connection: 'work', action: 'GMAIL_GET_PROFILE', arguments: {} }),
    },
  ])
})

test('requires a named connection and does not forward a denied provider response', async () => {
  const send = mock(async (_request: Parameters<Send>[0]) =>
    Response.json({ details: 'fixture-only' }, { status: 403 }),
  )
  const handle = routineCatalogHandler(send)

  expect((await handle({ operation: 'execute', action: 'GMAIL_GET_PROFILE' })).isError).toBe(true)
  expect(send).not.toHaveBeenCalled()
  const denied = await handle({ operation: 'list' })

  expect(denied.isError).toBe(true)
  expect(JSON.stringify(denied)).not.toContain('fixture-only')
})
