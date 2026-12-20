import { expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { registrationRevision, toolRevision } from './registration'

import type { TeamMcpServer } from '@/lib/mcp/team-servers'

const row = {
  _id: new ObjectId(),
  teamId: 'fixture-team',
  name: 'Library',
  url: 'https://library.example/mcp',
  headers: [],
  createdBy: 'fixture-actor',
  createdAt: new Date(0),
  updatedAt: new Date(0),
}

test('connection revision changes for effective registration changes, not only timestamps', () => {
  const before = registrationRevision(row)

  expect(registrationRevision({ ...row, updatedAt: new Date(1) })).toBe(before)
  expect(registrationRevision({ ...row, url: 'https://books.example/mcp' })).not.toBe(before)
  expect(registrationRevision({ ...row, mexericaQueryRevision: 'new-profile' })).not.toBe(before)
  const header = { name: 'X-Fixture', value: 'sealed-fixture-value' as never }

  expect(registrationRevision({ ...row, headers: [header] })).not.toBe(before)
  expect(registrationRevision({ ...row, headers: [header] } satisfies TeamMcpServer)).not.toContain(
    'sealed-fixture-value',
  )
})

test('a tool revision reflects the declared call schema and identity, not object key order', () => {
  const first = { name: 'lookup', inputSchema: { type: 'object', required: ['word'] } }
  const same = { name: 'lookup', inputSchema: { required: ['word'], type: 'object' } }

  expect(toolRevision(first)).toBe(toolRevision(same))
  expect(toolRevision({ ...same, name: 'find' })).not.toBe(toolRevision(first))
  expect(toolRevision({ ...same, inputSchema: { ...same.inputSchema, required: [] } })).not.toBe(
    toolRevision(first),
  )
})
