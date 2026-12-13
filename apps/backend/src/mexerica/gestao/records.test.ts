import { describe, expect, test } from 'bun:test'

import { NOW, OWNER_TOKEN, setup, signedRequest } from './app-test-support'

import type { GestaoAccountProfile, GestaoTeamProfile } from './profiles'

const ID = '64b5f1c2e4b0a1d2c3e4f5ab'
const ACCOUNT = { id: ID, email: 'a•••@e•••.com' } as GestaoAccountProfile
const TEAM = { id: ID, name: 'Estúdio' } as GestaoTeamProfile
const data = {
  account: (id: string) => Promise.resolve(id === ID ? ACCOUNT : null),
  team: (id: string) => Promise.resolve(id === ID ? TEAM : null),
}
const post = (path: string, body: unknown) =>
  signedRequest(path, { method: 'POST', body: JSON.stringify(body), session: OWNER_TOKEN })

describe('account and team records', () => {
  test('an operator reads an account and a team; each read is recorded with its target', async () => {
    const { app, entries } = setup({ data })

    expect(await (await app.fetch(post('/v1/accounts/read', { id: ID }))).json()).toEqual({
      account: ACCOUNT,
    })
    expect(await (await app.fetch(post('/v1/teams/read', { id: ID }))).json()).toEqual({
      team: TEAM,
    })
    expect(entries.map((e) => [e.action, e.target])).toEqual([
      ['accounts.read', { kind: 'account', id: ID }],
      ['teams.read', { kind: 'team', id: ID }],
    ])
    expect(entries[0]?.at).toEqual(NOW)
  })

  test('an unknown record answers null; a malformed id answers 400', async () => {
    const { app } = setup({ data })
    const other = '64b5f1c2e4b0a1d2c3e4f5ac'

    expect(await (await app.fetch(post('/v1/accounts/read', { id: other }))).json()).toEqual({
      account: null,
    })
    for (const body of [{}, { id: 'x' }, { id: 7 }, { id: `${ID}0` }])
      expect((await app.fetch(post('/v1/teams/read', body))).status).toBe(400)
  })

  test('a viewer without the capability is refused; nothing found leaves without the record', async () => {
    const viewer = setup({
      data,
      grants: { 'u-owner': { id: 'op', userId: 'u-owner', role: 'unknown' as never } },
    })

    expect((await viewer.app.fetch(post('/v1/accounts/read', { id: ID }))).status).toBe(403)
    const unrecorded = setup({ data, recordFails: true })
    const response = await unrecorded.app.fetch(post('/v1/accounts/read', { id: ID }))

    expect(response.status).toBe(503)
    expect(JSON.stringify(await response.json())).not.toContain('e•••')
  })
})

describe('usage', () => {
  const usage = {
    usage: (subject: { kind: string; id: string }) =>
      Promise.resolve({ since: 's', until: 'u', services: [], includedAi: null, subject }),
  }

  test('reads usage of an account or a team, recorded with its target; a bad subject is 400', async () => {
    const { app, entries } = setup({ data: usage as never })
    const ok = await app.fetch(post('/v1/usage/read', { kind: 'team', id: ID }))

    expect((await ok.json()) as unknown).toMatchObject({ subject: { kind: 'team', id: ID } })
    expect(entries.at(-1)).toMatchObject({ action: 'usage.read', target: { kind: 'team', id: ID } })
    for (const body of [{ kind: 'bot', id: ID }, { kind: 'account' }, { kind: 'account', id: 'x' }])
      expect((await app.fetch(post('/v1/usage/read', body))).status).toBe(400)
  })
})

describe('sessions and computers', () => {
  const access = {
    access: (subject: { kind: string; id: string }) =>
      Promise.resolve({ sessions: [], computers: [], subject }),
  }

  test('reads them with the sessions capability, recorded with the target; a bad subject is 400', async () => {
    const { app, entries } = setup({ data: access as never })

    expect(
      (await (
        await app.fetch(post('/v1/access/read', { kind: 'account', id: ID }))
      ).json()) as unknown,
    ).toMatchObject({
      subject: { kind: 'account', id: ID },
    })
    expect(entries.at(-1)).toMatchObject({
      action: 'access.read',
      target: { kind: 'account', id: ID },
    })
    expect((await app.fetch(post('/v1/access/read', { kind: 'team', id: 'x' }))).status).toBe(400)
  })

  test('a viewer, who does not hold the sessions capability, is refused', async () => {
    const { app } = setup({
      data: access as never,
      grants: { 'u-owner': { id: 'op-v', userId: 'u-owner', role: 'viewer' } },
    })

    expect((await app.fetch(post('/v1/access/read', { kind: 'account', id: ID }))).status).toBe(403)
  })
})

describe('the access record', () => {
  const audit = {
    audit: (options: unknown) => Promise.resolve({ entries: [], nextCursor: null, options }),
  }

  test('only the owner reads it, and reading it is itself recorded', async () => {
    const owner = setup({ data: audit as never })
    const ok = await owner.app.fetch(post('/v1/audit/read', { action: 'accounts.read', limit: 10 }))

    expect(ok.status).toBe(200)
    expect(owner.entries.at(-1)).toMatchObject({ action: 'audit.read', outcome: 'allowed' })
    const viewer = setup({
      data: audit as never,
      grants: { 'u-owner': { id: 'op-v', userId: 'u-owner', role: 'viewer' } },
    })

    expect((await viewer.app.fetch(post('/v1/audit/read', {}))).status).toBe(403)
  })

  test('bad filters answer 400', async () => {
    const { app } = setup({ data: audit as never })

    for (const body of [
      { limit: 0 },
      { limit: 'x' },
      { from: 'ontem' },
      { outcome: 'maybe' },
      { targetKind: 'bot', targetId: ID },
      { targetKind: 'account' },
      { before: 'nope' },
      { action: 'x'.repeat(81) },
    ])
      expect((await app.fetch(post('/v1/audit/read', body))).status).toBe(400)
  })
})

describe('reads by id share the search limit', () => {
  test('an operator cannot walk account → team → members without a brake', async () => {
    const { app, entries } = setup({ data, searchesPer10Minutes: 2 })
    const statuses = []

    for (const path of ['/v1/accounts/read', '/v1/teams/read', '/v1/accounts/read'])
      statuses.push((await app.fetch(post(path, { id: ID }))).status)
    expect(statuses).toEqual([200, 200, 429])
    expect(entries.at(-1)).toMatchObject({ outcome: 'refused', reason: 'rate-limited' })
  })
})
