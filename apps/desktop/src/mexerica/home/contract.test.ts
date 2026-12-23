import assert from 'node:assert/strict'
import { test } from 'node:test'

import { homeRequest } from './contract.ts'

const section = { id: 'a1', name: 'Loja', collapsed: false, sessionIds: ['x'] }

test('the routes are the ones the server mounts, per team', () => {
  assert.deepEqual(homeRequest('team1', { kind: 'capabilities' }), {
    method: 'GET',
    path: '/teams/team1/mexerica-home/capabilities',
  })
  assert.deepEqual(homeRequest('team1', { kind: 'sections' }), {
    method: 'GET',
    path: '/teams/team1/mexerica-home/sections',
  })
  assert.deepEqual(
    homeRequest('team1', { kind: 'saveSections', expectedRevision: 3, sections: [section] }),
    {
      method: 'PUT',
      path: '/teams/team1/mexerica-home/sections',
      body: { expectedRevision: 3, sections: [section] },
    },
  )
})

test('the status summary is read from the team home route', () => {
  assert.deepEqual(homeRequest('team1', { kind: 'statusSummary' }), {
    method: 'GET',
    path: '/teams/team1/mexerica-home/status-summary',
  })
  assert.throws(() => homeRequest('../x', { kind: 'statusSummary' }))
})

test('Loops: the list and one action per loop, on the routes the server mounts', () => {
  const id = 'a'.repeat(24)

  assert.deepEqual(homeRequest('team1', { kind: 'loops' }), {
    method: 'GET',
    path: '/teams/team1/mexerica-home/loops',
  })
  assert.deepEqual(homeRequest('team1', { kind: 'pauseLoop', loopId: id }), {
    method: 'POST',
    path: `/teams/team1/mexerica-home/loops/${id}/pause`,
  })
  assert.deepEqual(homeRequest('team1', { kind: 'resumeLoop', loopId: id }), {
    method: 'POST',
    path: `/teams/team1/mexerica-home/loops/${id}/resume`,
  })
  assert.deepEqual(homeRequest('team1', { kind: 'removeLoop', loopId: id }), {
    method: 'DELETE',
    path: `/teams/team1/mexerica-home/loops/${id}`,
  })
  for (const loopId of ['../x', 'a'.repeat(23), 'A'.repeat(24), 7, undefined])
    assert.throws(() => homeRequest('t', { kind: 'pauseLoop', loopId } as never))
})

test('one-time checks: only known fields and one check at a time cross', () => {
  const checkId = 'b'.repeat(24)
  const base = '/teams/team1/mexerica-home/scheduled-checks'
  const check = {
    sessionId: 's1',
    label: 'Loja',
    dueAt: '2026-12-22T12:00:00.000Z',
    check: { kind: 'http' as const, url: 'https://loja.example/' },
    ownerConsent: true as const,
  }

  assert.deepEqual(homeRequest('team1', { kind: 'checks' }), { method: 'GET', path: base })
  assert.deepEqual(
    homeRequest('team1', {
      kind: 'createCheck',
      check: { ...check, extra: 1, check: { ...check.check, method: 'POST' } } as never,
    }),
    { method: 'POST', path: base, body: check },
  )
  assert.deepEqual(homeRequest('team1', { kind: 'approveCheck', checkId }), {
    method: 'POST',
    path: `${base}/${checkId}/approve`,
  })
  assert.deepEqual(homeRequest('team1', { kind: 'cancelCheck', checkId }), {
    method: 'DELETE',
    path: `${base}/${checkId}`,
  })
  assert.throws(() => homeRequest('t', { kind: 'approveCheck', checkId: '../x' }))
  for (const bad of [null, { ...check, ownerConsent: false }, { ...check, label: '' }])
    assert.throws(() => homeRequest('t', { kind: 'createCheck', check: bad } as never))
})

test('the calendar reads only the person’s own reminders still to come, with no write', () => {
  assert.deepEqual(homeRequest('team1', { kind: 'reminders' }), {
    method: 'GET',
    path: '/teams/team1/agent-reminders?status=pending',
  })
  assert.throws(() => homeRequest('../x', { kind: 'reminders' }))
})

test('nothing but what the contract allows crosses to a route', () => {
  const save = (sections: unknown, expectedRevision: unknown = 0) =>
    homeRequest('t', { kind: 'saveSections', expectedRevision, sections } as never)

  assert.throws(() => homeRequest('../x', { kind: 'sections' }))
  assert.throws(() => homeRequest('t', { kind: 'other' } as never))
  assert.throws(() => homeRequest('t', null as never))
  assert.throws(() => save([section], -1))
  assert.throws(() => save([section], 1.5))
  assert.throws(() => save([{ ...section, id: 'a/b' }]))
  assert.throws(() => save([{ ...section, name: '' }]))
  assert.throws(() => save([{ ...section, name: 'x'.repeat(41) }]))
  assert.throws(() => save([{ ...section, sessionIds: ['x'.repeat(65)] }]))
  assert.throws(() =>
    save(Array.from({ length: 51 }, (_, i) => ({ ...section, id: `s${String(i)}` }))),
  )
  assert.throws(() => save('no'))
})

test('the check before waking: its status and a dry test, on the routes the server mounts', () => {
  const id = 'b'.repeat(24)
  const gate = { steps: [{ op: 'notes_changed' }] }

  assert.deepEqual(homeRequest('team1', { kind: 'gateReadsStatus', triggerId: id }), {
    method: 'GET',
    path: `/teams/team1/mexerica-home/trigger-gate-reads/${id}`,
  })
  assert.deepEqual(
    homeRequest('team1', { kind: 'gateReadsTest', triggerId: id, scheduledGate: gate }),
    {
      method: 'POST',
      path: `/teams/team1/mexerica-home/trigger-gate-reads/${id}/test`,
      body: { scheduledGate: gate },
    },
  )
  for (const triggerId of ['../x', 'b'.repeat(23), 7])
    assert.throws(() => homeRequest('t', { kind: 'gateReadsStatus', triggerId } as never))
  for (const scheduledGate of [null, [], {}, { steps: [] }, { steps: new Array(5).fill({}) }])
    assert.throws(() =>
      homeRequest('t', { kind: 'gateReadsTest', triggerId: id, scheduledGate } as never),
    )
  assert.throws(() =>
    homeRequest('t', {
      kind: 'gateReadsTest',
      triggerId: id,
      scheduledGate: { steps: [{ op: 'x'.repeat(5000) }] },
    }),
  )
})

test('held messages: the list and the four decisions, on the routes the server mounts', () => {
  const heldId = 'c'.repeat(24)
  const decide = (decision: unknown, id: unknown = heldId) =>
    homeRequest('team1', { kind: 'decideHeldMessage', heldId: id, decision } as never)

  assert.deepEqual(homeRequest('team1', { kind: 'heldMessages' }), {
    method: 'GET',
    path: '/teams/team1/mexerica-home/held-messages',
  })
  for (const decision of [
    { action: 'run' },
    { action: 'read' },
    { action: 'edit', text: 'Hello' },
    { action: 'reply', text: 'Only say hello' },
  ])
    assert.deepEqual(decide(decision), {
      method: 'POST',
      path: `/teams/team1/mexerica-home/held-messages/${heldId}/decision`,
      body: decision,
    })
  for (const decision of [null, {}, { action: 'delete' }, { action: 'edit' }])
    assert.throws(() => decide(decision))
  assert.throws(() => decide({ action: 'run' }, '../x'))
})

test('automation permissions: list, allow one and take one back, with nothing else crossing', () => {
  const triggerId = 'b'.repeat(24)
  const permissionId = 'c'.repeat(24)
  const path = `/teams/team1/mexerica-home/automation-permissions/${triggerId}`
  const action = { kind: 'save_folder', target: '/Users/ana/Reports' } as const
  const allow = (value: unknown) =>
    homeRequest('team1', { kind: 'allowAutomationAction', triggerId, action: value } as never)
  const remove = (id: unknown) =>
    homeRequest('team1', {
      kind: 'removeAutomationPermission',
      triggerId,
      permissionId: id,
    } as never)

  assert.deepEqual(homeRequest('team1', { kind: 'automationPermissions', triggerId }), {
    method: 'GET',
    path,
  })
  assert.deepEqual(allow({ ...action, userId: 'other' }), { method: 'POST', path, body: action })
  // Which computer it is stays in the app.
  assert.deepEqual(
    homeRequest('team1', {
      kind: 'allowAutomationAction',
      triggerId,
      action,
      onThisComputer: true,
    }),
    { method: 'POST', path, body: action },
  )
  const rehearsed = { ...action, basis: 'a'.repeat(64) }

  assert.deepEqual(allow(rehearsed), { method: 'POST', path, body: rehearsed })
  assert.throws(() => allow({ ...action, basis: 'x' }))
  assert.deepEqual(remove(permissionId), { method: 'DELETE', path: `${path}/${permissionId}` })
  for (const value of [null, {}, { ...action, kind: 'run_command' }, { ...action, target: '' }])
    assert.throws(() => allow(value))
  for (const id of [undefined, '../x', 7]) assert.throws(() => remove(id))
  const rehearse = (requestId: unknown) =>
    homeRequest('team1', { kind: 'rehearseAutomation', triggerId, requestId } as never)

  assert.deepEqual(rehearse('press-0001'), {
    method: 'POST',
    path: `${path}/rehearse`,
    body: { requestId: 'press-0001' },
  })
  for (const id of [undefined, '../x', 7]) assert.throws(() => rehearse(id))
})
