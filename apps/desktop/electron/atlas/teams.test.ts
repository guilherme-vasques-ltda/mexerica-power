// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

const calls: unknown[][] = []
const pages: unknown[] = []

mock.module('./client.ts', {
  namedExports: {
    call: async (...args: unknown[]) => {
      calls.push(args)

      return pages.shift()
    },
  },
})
const { listMyInvitations, listTeamInvitations, transferTeamOwnership, joinDiscoverableTeam } =
  await import('./teams.ts')

test('the inbox and member list walk every pending page, including the 201st invitation', async () => {
  for (const path of ['/invitations', '/teams/t1/invitations']) {
    calls.length = 0
    const first = Array.from({ length: 200 }, (_, i) => ({ id: String(i) }))

    pages.push({ invitations: first, nextCursor: 'a+b' }, { invitations: [{ id: 'last' }] })
    const result =
      path === '/invitations' ? await listMyInvitations() : await listTeamInvitations('t1')

    assert.equal(result.length, 201)
    assert.equal(result.at(-1)?.id, 'last')
    assert.deepEqual(calls, [
      ['GET', path + '?pending=true'],
      ['GET', path + '?pending=true&cursor=a%2Bb'],
    ])
  }
})

test('an older server can return a single mixed page', async () => {
  for (const count of [199, 200, 201]) {
    pages.push({
      invitations: [
        ...Array.from({ length: count }, () => ({ acceptedAt: 'date' })),
        { rejectedAt: 'date' },
        { id: 'pending' },
      ],
    })
    assert.deepEqual(await listMyInvitations(), [{ id: 'pending' }])
  }
})

test('stops on repeated cursors', async () => {
  pages.push({ invitations: [], nextCursor: 'a' }, { invitations: [], nextCursor: 'a' })
  await assert.rejects(listMyInvitations(), /Repeated invitation cursor/)
})

test('a transfer names only the new owner and is not retried', async () => {
  calls.length = 0
  await transferTeamOwnership('t1', 'u2')
  assert.deepEqual(calls, [
    ['POST', '/teams/t1/transfer-ownership', { userId: 'u2' }, { retry: false }],
  ])
})

test('an existing domain membership retains the actual role', async () => {
  const team = { id: 't1', name: 'Pomar', role: 'VIEWER' }

  pages.push({ team, alreadyMember: true })
  assert.deepEqual(await joinDiscoverableTeam('t1'), { ...team, alreadyMember: true })
})
