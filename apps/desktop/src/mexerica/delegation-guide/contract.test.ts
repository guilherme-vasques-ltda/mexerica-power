import assert from 'node:assert/strict'
import { test } from 'node:test'

import { bergaRequest } from '../berga/request.ts'

import { GUIDE_MAX, parseDelegationGuide } from './contract.ts'

let answer: unknown = null

Object.assign(globalThis, {
  window: { api: { mexericaBerga: () => Promise.resolve({ ok: true, value: answer }) } },
})

const { bergaCapabilities } = await import('../berga/client.ts')
const base = '/teams/team/berga'

test('the page shows only where the server announces the guide: a new app on an old server hides it', async () => {
  answer = { berga: 1, delegationGuide: 1 }
  assert.equal((await bergaCapabilities('team')).delegationGuide, true)
  answer = { berga: 1 }
  assert.equal((await bergaCapabilities('team')).delegationGuide, false, 'an older server')
  answer = { berga: 0, delegationGuide: 1 }
  assert.equal((await bergaCapabilities('team')).delegationGuide, false, 'no Berga, no guide')
  answer = { berga: 1, delegationGuide: true }
  assert.equal((await bergaCapabilities('team')).delegationGuide, false, 'only the announced 1')
})

test('main sends a read, a save and a restore to the routes the server mounts, with the body it accepts', () => {
  assert.deepEqual(bergaRequest('team', { kind: 'delegationGuide' }), {
    method: 'GET',
    path: `${base}/delegation-guide`,
  })
  assert.deepEqual(
    bergaRequest('team', { kind: 'setDelegationGuide', scope: 'personal', text: ' one\r\ntwo ' }),
    { method: 'PUT', path: `${base}/delegation-guide/personal`, body: { text: 'one\ntwo' } },
  )
  assert.deepEqual(
    bergaRequest('team', { kind: 'setDelegationGuide', scope: 'team', text: null }),
    {
      method: 'DELETE',
      path: `${base}/delegation-guide/team`,
    },
  )
})

test('main refuses a guide the server would refuse, and any other scope or path', () => {
  for (const op of [
    { kind: 'setDelegationGuide', scope: 'team', text: 'a'.repeat(GUIDE_MAX + 1) },
    { kind: 'setDelegationGuide', scope: 'team', text: '   ' },
    { kind: 'setDelegationGuide', scope: 'everyone', text: 'ok' },
    { kind: 'setDelegationGuide', scope: '../other', text: 'ok' },
    { kind: 'setDelegationGuide', scope: 'team', text: 42 },
  ])
    assert.throws(() => bergaRequest('team', op as never))
  assert.equal(
    (
      bergaRequest('team', {
        kind: 'setDelegationGuide',
        scope: 'team',
        text: 'a'.repeat(GUIDE_MAX),
      }).body as { text: string }
    ).text.length,
    2000,
  )
})

test('the server’s answer is read as it sends it, and anything unexpected falls back safely', () => {
  const at = '2026-12-20T00:00:00.000Z'

  assert.deepEqual(
    parseDelegationGuide({
      team: { text: 'Team', updatedAt: at },
      personal: null,
      canEditTeam: true,
      maxLength: 2000,
    }),
    { team: { text: 'Team', updatedAt: at }, personal: null, canEditTeam: true, maxLength: 2000 },
  )
  assert.deepEqual(
    parseDelegationGuide({ team: { text: 1 }, canEditTeam: 'yes', maxLength: 1e9 }),
    {
      team: null,
      personal: null,
      canEditTeam: false,
      maxLength: 2000,
    },
  )
  assert.deepEqual(parseDelegationGuide(null), {
    team: null,
    personal: null,
    canEditTeam: false,
    maxLength: 2000,
  })
})
