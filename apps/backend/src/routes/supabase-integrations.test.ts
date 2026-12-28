// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

import { describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { createBinderOnlyAccess } from '@/lib/byos/access'
import { mexericaConnectorAvailability } from '@/mexerica/connector-availability'

import { composioIntegrationView } from './connector-oauth-shared'
import { installSupabaseHarness, MEMBER, TEAM, app, s, start } from './supabase-app-testing'
import { persistSupabaseBinding } from './supabase-integrations'

import type { SupabaseIntegrationBinding } from '@/models'

installSupabaseHarness()
const draft = {
  supabaseOrgId: 'supabase-org',
  handle: 'Fixture',
  email: null,
  authorizedBy: MEMBER,
  composioAccountId: 'ca_fixture',
  composioUserId: `${TEAM.toHexString()}:${MEMBER}`,
}
const cancel = (state: string) =>
  app().request(`/supabase-integrations/start-oauth/${state}`, { method: 'DELETE' })

test('Supabase can be paused without making OAuth or binding data calls', async () => {
  mexericaConnectorAvailability.supabaseAndVercel = false
  const routes = app()
  const state = 'a'.repeat(48)
  const catalog = await routes.request('/supabase-integrations')
  const started = await routes.request('/supabase-integrations/start-oauth', { method: 'POST' })
  const callback = await routes.request(`/supabase-app/setup?state=${state}`)

  expect(await catalog.json()).toEqual({ integrations: [] })
  expect(started.status).toBe(503)
  expect(await callback.text()).toContain('error=connector_unavailable')
  expect(s.reads).toBe(0)
  expect(s.writes).toBe(0)
  expect(s.calls).toEqual([])
})

describe('Supabase authorization cancel', () => {
  test('cancel removes the pending connection and prevents late approval', async () => {
    const { state } = await start()

    expect((await cancel(state)).status).toBe(204)
    await app().request(`/supabase-app/setup?state=${state}&status=success`)
    expect(s.staged).toHaveLength(0)
    expect(s.deleted).toEqual(['/api/v3.1/connected_accounts/ca_fixture'])
  })
  test('cancel after the browser step discards the staged grant and its connection', async () => {
    const { state } = await start()

    await app().request(`/supabase-app/setup?state=${state}&status=success`)
    expect(s.staged).toHaveLength(1)
    expect((await cancel(state)).status).toBe(204)
    expect(s.staged).toHaveLength(0)
    expect(s.deleted).toEqual(['/api/v3.1/connected_accounts/ca_fixture'])
  })
  test('cancel leaves a staged grant of another provider alone', async () => {
    s.staged.push({
      _id: 'other-state',
      provider: 'trello',
      binding: { composioAccountId: 'ca_x' },
    })
    expect((await cancel('other-state')).status).toBe(204)
    expect(s.staged).toHaveLength(1)
    expect(s.deleted).toHaveLength(0)
  })
})

describe('Supabase bindings', () => {
  test('an explicit decision to reduce sharing is kept on reconnection', async () => {
    const old = createBinderOnlyAccess(MEMBER, new Date(100))
    const reduced = createBinderOnlyAccess(MEMBER, new Date(200))

    await persistSupabaseBinding(TEAM, draft, {
      ...old,
      memberAllowList: [MEMBER, 'fixture-member'],
    })
    await persistSupabaseBinding(
      TEAM,
      { ...draft, composioAccountId: 'ca_reconnected', requestedAccessAt: reduced.updatedAt },
      reduced,
    )

    expect(s.stored[0]?.access?.memberAllowList).toEqual([MEMBER])
    expect(s.stored[0]).not.toHaveProperty('requestedAccessAt')
  })

  test('newer access decisions are kept before and during reconnection', async () => {
    const request = createBinderOnlyAccess(MEMBER, new Date(100))
    const newer = { ...createBinderOnlyAccess(MEMBER, new Date(200)), memberAllowList: [] }
    const independentEdit = { ...newer, updatedAt: new Date(300) }
    const reconnect = {
      ...draft,
      composioAccountId: 'ca_reconnected',
      requestedAccessAt: request.updatedAt,
    }

    await persistSupabaseBinding(TEAM, draft, newer)
    await persistSupabaseBinding(TEAM, reconnect, request)
    expect(s.stored[0]?.access).toEqual(newer)
    s.deleted = []
    s.accessAtWrite = independentEdit

    await expect(
      persistSupabaseBinding(TEAM, { ...reconnect, composioAccountId: 'ca_later' }, request),
    ).rejects.toMatchObject({ code: 'supabase_reconnect_conflict' })
    expect(s.stored[0]?.access).toEqual(independentEdit)
    expect(s.stored[0]?.composioAccountId).toBe('ca_reconnected')
    expect(s.deleted).toEqual([])
  })

  test('reconnecting preserves the selected binding and explicit ACL', async () => {
    const first = await persistSupabaseBinding(TEAM, draft, createBinderOnlyAccess(MEMBER))

    s.stored[0]!.access!.memberAllowList = ['chosen-member']
    const second = await persistSupabaseBinding(
      TEAM,
      { ...draft, composioAccountId: 'ca_reconnected' },
      createBinderOnlyAccess(MEMBER),
    )

    expect(second.binding_id).toBe(first.binding_id)
    expect(s.stored).toHaveLength(1)
    expect(s.stored[0]!.access!.memberAllowList).toEqual(['chosen-member'])
    expect(s.calls).toContain('/api/v3.1/connected_accounts/ca_fixture')
  })
  test('public metadata does not expose the Composio connection or credentials', () => {
    const view = composioIntegrationView({
      id: new ObjectId(),
      label: 'Fixture',
      supabaseOrgId: 'org',
      handle: 'fixture',
      email: null,
      authorizedBy: MEMBER,
      createdAt: new Date(),
      composioAccountId: 'ca_private',
      composioUserId: 'private-user',
    } as SupabaseIntegrationBinding)

    expect(JSON.stringify(view)).not.toContain('ca_private')
    expect(JSON.stringify(view)).not.toContain('private-user')
  })
})

describe('Supabase disconnect', () => {
  async function bound() {
    const { binding_id } = await persistSupabaseBinding(
      TEAM,
      { ...draft, composioAccountId: 'ca_bound' },
      createBinderOnlyAccess(MEMBER),
    )

    s.deleted = []

    return (id = binding_id) => app().request(`/supabase-integrations/${id}`, { method: 'DELETE' })
  }

  test('removes the binding and then its Composio connection', async () => {
    const disconnect = await bound()

    expect((await disconnect()).status).toBe(204)
    expect(s.stored).toHaveLength(0)
    expect(s.deleted).toEqual(['/api/v3.1/connected_accounts/ca_bound'])
  })
  test('a disconnect that loses to an access change keeps the Composio connection', async () => {
    const disconnect = await bound()

    s.accessChanged = true
    expect((await disconnect()).status).toBe(409)
    expect(s.stored).toHaveLength(1)
    expect(s.deleted).toEqual([])
  })
  test('a reconnect that lands before the pull keeps the new binding and its connection', async () => {
    const disconnect = await bound()

    s.beforePull = async () => {
      s.beforePull = undefined
      await persistSupabaseBinding(
        TEAM,
        { ...draft, composioAccountId: 'ca_reconnected' },
        createBinderOnlyAccess(MEMBER),
      )
      s.deleted = []
    }
    expect((await disconnect()).status).toBe(409)
    expect(s.stored.map((b) => b.composioAccountId)).toEqual(['ca_reconnected'])
    expect(s.deleted).toEqual([])
  })
  test('a Composio failure after the binding is gone still disconnects', async () => {
    const disconnect = await bound()

    s.cleanupFails = true
    const response = await disconnect()

    expect(response.status).toBe(204)
    expect(s.stored).toHaveLength(0)
    expect(s.deleted).toHaveLength(1)
  })
})
