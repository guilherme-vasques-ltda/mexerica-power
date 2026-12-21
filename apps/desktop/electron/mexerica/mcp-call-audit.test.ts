import assert from 'node:assert/strict'
import { test } from 'node:test'

import { AtlasHttpError } from '../agent/http.ts'
import { runMcpCalls, runMcpCallsAvailable, runMcpCallsSummary } from './mcp-call-audit.ts'

const account = async () => ({ api: 'https://api.test', token: 't', userId: 'u' }) as never

test('forwards a read and returns the value', async () => {
  const paths: string[] = []
  const page = { calls: [], nextCursor: null }
  const res = await runMcpCalls(
    'team1',
    { failuresOnly: true },
    {
      getAccount: account,
      callApi: (async (_m: string, path: string) => {
        paths.push(path)

        return page
      }) as never,
    },
  )

  assert.deepEqual(res, { ok: true, value: page })
  assert.ok(paths[0]!.includes('failuresOnly=true'))
})

test('an older server (404) and a network failure become structured results', async () => {
  const old = await runMcpCallsSummary('team1', undefined, {
    getAccount: account,
    callApi: (async () => {
      throw new AtlasHttpError('Not found', 404, 'not_found')
    }) as never,
  })
  const down = await runMcpCalls(
    'team1',
    {},
    {
      getAccount: account,
      callApi: (async () => {
        throw new Error('boom')
      }) as never,
    },
  )

  assert.equal(old.ok, false)
  assert.equal(old.ok === false && old.status, 404)
  assert.equal(down.ok, false)
})

test('the tab is offered only when the server announces the audit as 1', async () => {
  const answer = (features: unknown) =>
    runMcpCallsAvailable({ getAccount: account, callApi: (async () => features) as never })

  assert.equal(await answer({ mcpCallAudit: 1 }), true)
  assert.equal(await answer({ mcpCallAudit: 0 }), false)
  assert.equal(await answer({ turnUndo: 2 }), false)
  assert.equal(await answer(null), false)
  assert.equal(
    await runMcpCallsAvailable({
      getAccount: account,
      callApi: (async () => {
        throw new AtlasHttpError('Not found', 404)
      }) as never,
    }),
    false,
  )
})
