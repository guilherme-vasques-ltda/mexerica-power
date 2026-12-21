import assert from 'node:assert/strict'
import { test } from 'node:test'

import { mcpCallsPath, mcpCallsSummaryPath, readableToolName } from './mcp-call-audit.ts'

test('tool names are readable and never show a raw mcp__ name', () => {
  assert.equal(readableToolName('mcp__billing__list_invoices'), 'List invoices')
  assert.equal(readableToolName('list_invoices'), 'List invoices')
  assert.equal(readableToolName('nuphos_ask'), 'Ask')
  assert.equal(readableToolName('getUserById'), 'Get User By Id')
  assert.ok(!readableToolName('mcp__a__b').includes('mcp__'))
})

test('the request carries only validated filters and caps the limit', () => {
  const path = mcpCallsPath('team1', {
    serverId: 'srv1',
    failuresOnly: true,
    since: '2026-01-01T00:00:00Z',
    afterId: 'abc',
    limit: 9999,
  })

  assert.ok(path.startsWith('/mexerica-mcp-calls/calls?'))
  assert.match(path, /serverId=srv1/u)
  assert.match(path, /failuresOnly=true/u)
  assert.match(path, /limit=100/u)
  assert.throws(() => mcpCallsPath('bad/team', {}))
  assert.throws(() => mcpCallsPath('team1', { serverId: '../x' }))
  assert.equal(mcpCallsSummaryPath('team1'), '/mexerica-mcp-calls/summary?teamId=team1')
})
