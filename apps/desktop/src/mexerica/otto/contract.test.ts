import assert from 'node:assert/strict'
import { test } from 'node:test'

import { parseOttoScheduled, parseOttoState } from '../../../shared/mexerica/otto.ts'
import { ottoOccurrences, ottoTitle } from '../calendar/calendarOtto.ts'

import { ottoApprovalShowsPost, ottoToolLabel } from './tool-labels.ts'

const account = {
  id: 'acc1',
  name: 'Otto',
  status: 'active',
  accountName: 'Ana',
  accountEmail: null,
  networks: [{ network: 'threads', status: 'active', name: null, handle: 'ana' }],
  pages: [],
  canPublish: false,
  botIds: ['b1'],
  createdAt: '2026-12-01T00:00:00.000Z',
}

test('the server state is read only in the shape both sides agree on', () => {
  assert.deepEqual(
    parseOttoState({ version: 1, available: true, maxAccounts: 10, accounts: [account] }),
    {
      available: true,
      maxAccounts: 10,
      accounts: [account],
    },
  )
  assert.equal(parseOttoState({ version: 2, available: true, accounts: [] }), null)
  assert.equal(
    parseOttoState({
      version: 1,
      available: true,
      accounts: [{ ...account, key: undefined, status: 'x' }],
    }),
    null,
  )
  assert.equal(
    parseOttoState({
      version: 1,
      available: true,
      accounts: [
        {
          ...account,
          networks: [{ network: 'myspace', status: 'active', name: null, handle: null }],
        },
      ],
    }),
    null,
  )
})

test('scheduled posts flatten for the Calendar; a foreign link is dropped', () => {
  const posts = parseOttoScheduled({
    accounts: [
      {
        accountId: 'acc1',
        name: 'Otto',
        ok: true,
        posts: [
          {
            postId: 'p1',
            network: 'x',
            items: ['Primeira linha', 'segunda'],
            scheduledAt: '2026-12-21T12:00:00.000Z',
            ottoUrl: 'https://otto.doti.gg/p/p1',
          },
          {
            postId: 'p2',
            network: 'x',
            items: ['Outro'],
            scheduledAt: '2026-12-22T12:00:00.000Z',
            ottoUrl: 'https://evil.example/p2',
          },
          { postId: 'p3', items: ['Sem hora'] },
        ],
      },
      { accountId: 'acc2', name: 'Loja', ok: false, posts: [] },
    ],
  })

  assert.deepEqual(
    posts?.map((post) => [post.postId, post.ottoUrl]),
    [
      ['p1', 'https://otto.doti.gg/p/p1'],
      ['p2', null],
    ],
  )
  assert.equal(ottoTitle(posts![0]!), 'Primeira linha')
  const inWindow = ottoOccurrences(
    posts!,
    new Date('2026-12-21T00:00:00Z'),
    new Date('2026-12-22T00:00:00Z'),
  )

  assert.deepEqual(
    inWindow.map((row) => row.otto.postId),
    ['p1'],
  )
})

test('every Otto tool has a plain label, never its raw name', () => {
  for (const tool of [
    'otto_accounts',
    'otto_create_post',
    'otto_edit_post',
    'otto_drafts',
    'otto_delete_draft',
    'otto_calendar',
    'otto_suggest_times',
    'otto_radar',
    'otto_schedule',
    'otto_unschedule',
    'otto_publish_now',
  ]) {
    const label = ottoToolLabel(tool)

    assert.ok(label && !label.includes('otto_'), tool)
  }
  assert.equal(ottoToolLabel('calendar_events'), null)
})

test('a post to publish or schedule opens its approval card with the whole post', () => {
  for (const name of [
    'mcp__nuphos-tools__otto_publish_now',
    'mcp__nuphos-tools__otto_schedule',
    'nuphos-tools: otto_schedule',
  ])
    assert.equal(ottoApprovalShowsPost(name), true, name)
  for (const name of ['mcp__nuphos-tools__otto_drafts', 'otto_schedule_extra', 'bash'])
    assert.equal(ottoApprovalShowsPost(name), false, name)
})
