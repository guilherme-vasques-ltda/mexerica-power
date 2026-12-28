import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  publishTeamNotice,
  readTeamNotice,
  removeTeamNotice,
} from '../../../electron/mexerica/team-notice.ts'
import { noticeEnd, parseTeamNotice } from '../../../shared/mexerica/team-notice.ts'

const notice = { text: 'Oi', until: '2026-12-30T02:59:59.999Z', revision: 'r1' }

test('asks the routes the server has, with what the person saw', async () => {
  const calls: unknown[] = []
  const send = (async (...args: unknown[]) => {
    calls.push([args[0], args[1], args[2]])

    return { version: 1, maxChars: 200, notice: args[0] === 'DELETE' ? null : notice }
  }) as never

  assert.deepEqual(await readTeamNotice('t/1', send), { maxChars: 200, notice })
  await publishTeamNotice('t1', { text: 'Oi', until: notice.until, seen: null }, send)
  assert.equal((await removeTeamNotice('t1', 'r1', send)).notice, null)
  assert.deepEqual(calls, [
    ['GET', '/teams/t%2F1/notice', undefined],
    ['PUT', '/teams/t1/notice', { text: 'Oi', until: notice.until, seen: null }],
    ['DELETE', '/teams/t1/notice?seen=r1', undefined],
  ])
})

test('a version or a shape this app does not know is not a notice', () => {
  for (const answer of [
    null,
    '<html>',
    {},
    { version: 2, maxChars: 200, notice },
    { version: 1, maxChars: 200, notice: { ...notice, until: 'soon' } },
    { version: 1, maxChars: 200, notice: { ...notice, text: 1 } },
  ])
    assert.throws(() => parseTeamNotice(answer))
})

test('a notice ends with the person’s own day', () => {
  const end = new Date(noticeEnd(7, new Date(2026, 11, 28, 22, 30)))

  assert.deepEqual(
    [end.getFullYear(), end.getMonth(), end.getDate(), end.getHours(), end.getMinutes()],
    [2027, 0, 4, 23, 59],
  )
})
