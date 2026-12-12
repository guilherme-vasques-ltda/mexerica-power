import assert from 'node:assert/strict'
import { test } from 'node:test'

import { isBranchName, parseProject, projectRequest } from './contract.ts'

const id = '00000000-0000-4000-8000-000000000001'
const draft = {
  name: ' Loja ',
  repos: [{ fullName: 'acme/loja', branch: 'main' }],
  instructions: 'Use pnpm.',
  visibility: 'members' as const,
  memberIds: ['u1'],
}

test('the routes are the ones the server mounts, per team', () => {
  const base = '/teams/t1/mexerica-projects'

  assert.deepEqual(projectRequest('t1', { kind: 'capabilities' }), {
    method: 'GET',
    path: `${base}/capabilities`,
  })
  assert.deepEqual(projectRequest('t1', { kind: 'list' }), { method: 'GET', path: base })
  assert.deepEqual(projectRequest('t1', { kind: 'create', project: draft }), {
    method: 'POST',
    path: base,
    body: { ...draft, name: 'Loja' },
  })
  assert.deepEqual(
    projectRequest('t1', { kind: 'update', id, expectedRevision: 3, project: draft }),
    {
      method: 'PATCH',
      path: `${base}/${id}`,
      body: { expectedRevision: 3, ...draft, name: 'Loja' },
    },
  )
  assert.deepEqual(projectRequest('t1', { kind: 'remove', id }), {
    method: 'DELETE',
    path: `${base}/${id}`,
  })
  assert.deepEqual(projectRequest('t1', { kind: 'moveBot', sessionId: 'bot-1', projectId: null }), {
    method: 'PUT',
    path: `${base}/bots/bot-1`,
    body: { projectId: null },
  })
})

test('only people chosen by hand travel, and only with members visibility', () => {
  const sent = projectRequest('t1', {
    kind: 'create',
    project: { ...draft, visibility: 'team' },
  }).body as { memberIds: string[] }

  assert.deepEqual(sent.memberIds, [])
})

test('nothing but what the contract allows crosses to a route', () => {
  const create = (project: unknown) => projectRequest('t', { kind: 'create', project } as never)

  assert.throws(() => projectRequest('../x', { kind: 'list' }))
  assert.throws(() => projectRequest('t', { kind: 'other' } as never))
  assert.throws(() => projectRequest('t', null as never))
  assert.throws(() => projectRequest('t', { kind: 'remove', id: '../x' }))
  assert.throws(() => projectRequest('t', { kind: 'moveBot', sessionId: 'a/b', projectId: null }))
  assert.throws(() =>
    projectRequest('t', { kind: 'update', id, expectedRevision: 0, project: draft }),
  )
  assert.throws(() => create({ ...draft, name: '  ' }))
  assert.throws(() => create({ ...draft, visibility: 'public' }))
  assert.throws(() => create({ ...draft, repos: [{ fullName: 'o/..', branch: 'main' }] }))
  assert.throws(() => create({ ...draft, repos: [{ fullName: 'a/b', branch: '--upload-pack=x' }] }))
  assert.throws(() => create({ ...draft, memberIds: ['a b'] }))
  assert.throws(() => create({ ...draft, instructions: 'x'.repeat(8_001) }))
  // localFolder never becomes a route: main answers it itself.
  assert.throws(() => projectRequest('t', { kind: 'localFolder', folder: 'Mexerica/x' }))
})

test('branch names follow the server', () => {
  for (const ok of ['main', 'feat/mep-1', 'release-1.2']) assert.equal(isBranchName(ok), true)
  for (const bad of ['', '-x', 'a..b', 'a b', 'x.lock', '/a', 'a/', 'a@{1}'])
    assert.equal(isBranchName(bad), false)
})

test('a project from a server reads back, and anything else is dropped', () => {
  const sent = {
    id,
    name: 'Loja',
    folder: 'Mexerica/loja',
    repos: [{ fullName: 'acme/loja', branch: 'main' }, { nope: 1 }],
    instructions: 'x',
    visibility: 'members',
    memberIds: ['u1'],
    createdBy: 'u0',
    canEdit: true,
    revision: 2,
    createdAt: '2026-12-12T18:00:00.000Z',
    futureField: true,
  }

  assert.deepEqual(parseProject(sent), {
    id,
    name: 'Loja',
    folder: 'Mexerica/loja',
    repos: [{ fullName: 'acme/loja', branch: 'main' }],
    instructions: 'x',
    visibility: 'members',
    memberIds: ['u1'],
    createdBy: 'u0',
    canEdit: true,
    revision: 2,
  })
  assert.equal(parseProject({ ...sent, folder: '../../etc' }), null)
  assert.equal(parseProject({ ...sent, folder: '/Users/x' }), null)
  assert.equal(parseProject({ ...sent, id: 'x' }), null)
  assert.equal(parseProject(null), null)
})

test('every route the app asks for is one the server declares', async () => {
  const { readFile } = await import('node:fs/promises')
  const declared = JSON.parse(
    await readFile(
      new URL('../../../../backend/src/routes/route-access.json', import.meta.url),
      'utf8',
    ),
  ) as Record<string, string>
  const asked = [
    projectRequest('t1', { kind: 'capabilities' }),
    projectRequest('t1', { kind: 'list' }),
    projectRequest('t1', { kind: 'create', project: draft }),
    projectRequest('t1', { kind: 'update', id, expectedRevision: 1, project: draft }),
    projectRequest('t1', { kind: 'remove', id }),
    projectRequest('t1', { kind: 'moveBot', sessionId: 's1', projectId: id }),
  ].map(
    ({ method, path }) =>
      `${method} ${path.replace('/teams/t1/', '/teams/:teamId/').replace(id, ':projectId').replace('/bots/s1', '/bots/:sessionId')}`,
  )

  for (const route of asked) assert.ok(route in declared, route)
})
