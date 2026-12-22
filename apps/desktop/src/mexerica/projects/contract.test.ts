import assert from 'node:assert/strict'
import { test } from 'node:test'

import { isBranchName, parseNotes, parseProject, projectRequest } from './contract.ts'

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

test('the existing project routes carry only valid, optional categories', () => {
  const create = (category: unknown) =>
    projectRequest('t1', { kind: 'create', project: { ...draft, category } } as never).body
  const update = (category: null | undefined) =>
    projectRequest('t1', {
      kind: 'update',
      id,
      expectedRevision: 3,
      project: { ...draft, category },
    }).body

  assert.deepEqual(create('sales'), { ...draft, name: 'Loja', category: 'sales' })
  assert.deepEqual(create({ name: ' Parcerias ' }), {
    ...draft,
    name: 'Loja',
    category: { name: 'Parcerias' },
  })
  for (const invalid of [
    'custom',
    1,
    { name: ' ' },
    { name: 'x'.repeat(41) },
    { name: 'two\nlines' },
    { name: 'OK', extra: true },
  ])
    assert.throws(() => create(invalid))
  assert.deepEqual(update(undefined), { ...draft, name: 'Loja', expectedRevision: 3 })
  assert.deepEqual(update(null), { ...draft, name: 'Loja', expectedRevision: 3, category: null })
  const reply = { ...draft, id, folder: 'Mexerica/loja', revision: 1 }

  assert.deepEqual(parseProject({ ...reply, category: { name: 'Parcerias' } })?.category, {
    name: 'Parcerias',
  })
  assert.deepEqual(parseProject({ ...reply, category: 'future-type' }), parseProject(reply))
})

test('the Drive folder travels only when changed, and null removes it only in an update', () => {
  const create = (driveFolder: unknown) =>
    projectRequest('t1', { kind: 'create', project: { ...draft, driveFolder } } as never).body
  const update = (driveFolder: unknown) =>
    projectRequest('t1', {
      kind: 'update',
      id,
      expectedRevision: 3,
      project: { ...draft, driveFolder },
    } as never).body
  const sent = { ...draft, name: 'Loja' }

  assert.deepEqual(create('Clientes/Aurora'), { ...sent, driveFolder: 'Clientes/Aurora' })
  assert.deepEqual(create(null), sent)
  assert.deepEqual(update(undefined), { ...sent, expectedRevision: 3 })
  assert.deepEqual(update(null), { ...sent, expectedRevision: 3, driveFolder: null })
  for (const invalid of ['', 1, {}, 'x'.repeat(1_025)]) assert.throws(() => update(invalid))
  const reply = { ...draft, id, folder: 'Mexerica/loja', revision: 1 }

  assert.equal(parseProject({ ...reply, driveFolder: 'Marca' })?.driveFolder, 'Marca')
  assert.deepEqual(parseProject({ ...reply, driveFolder: 7 }), parseProject(reply))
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
      `${method} ${path
        .replace('/teams/t1/', '/teams/:teamId/')
        .split('?')[0]
        .replace(`/notes/${id}`, '/notes/:noteId')
        .replace(id, ':projectId')
        .replace('/bots/s1', '/bots/:sessionId')}`,
  )

  for (const route of asked) assert.ok(route in declared, route)
})

test('project notes travel only checked, and read back without anything extra', () => {
  const base = `/teams/t1/mexerica-projects/${id}/notes`

  assert.deepEqual(projectRequest('t1', { kind: 'notes', projectId: id, state: 'forgotten' }), {
    method: 'GET',
    path: `${base}?state=forgotten`,
  })
  assert.deepEqual(
    projectRequest('t1', { kind: 'dropNote', projectId: id, noteId: id, version: 3, purge: false }),
    { method: 'DELETE', path: `${base}/${id}?version=3` },
  )
  const add = (note: unknown) =>
    projectRequest('t1', { kind: 'addNote', projectId: id, note } as never)

  assert.deepEqual(add({ kind: 'decision', text: '  A API calcula.  ' }).body, {
    kind: 'decision',
    text: 'A API calcula.',
  })
  assert.throws(() => add({ kind: 'decision', text: 'x'.repeat(501) }))
  assert.throws(() => add({ kind: 'summary', text: 'x' }))
  assert.throws(() => add({ kind: 'note', text: '   ' }))
  assert.throws(() =>
    projectRequest('t1', {
      kind: 'dropNote',
      projectId: id,
      noteId: '../x',
      version: 1,
      purge: true,
    }),
  )
  assert.deepEqual(
    parseNotes({
      items: [
        { id, kind: 'note', text: 'a', version: 1, canManage: true, sealed: true },
        { id, kind: 'summary', text: 'b', version: 1 },
      ],
    }),
    [
      {
        id,
        kind: 'note',
        text: 'a',
        version: 1,
        authorId: '',
        updatedAt: '',
        forgottenAt: null,
        canManage: true,
      },
    ],
  )
})

test('a repository turned off for Bots travels as said; one that says nothing stays silent', () => {
  const repos = [
    { fullName: 'acme/loja', branch: 'main', useWithBots: false },
    { fullName: 'acme/site', branch: 'dev', useWithBots: true },
    { fullName: 'acme/blog', branch: 'main' },
    { fullName: 'acme/app', branch: 'main', useWithBots: 'no' },
  ] as { fullName: string; branch: string; useWithBots?: boolean }[]
  const sent = projectRequest('t1', { kind: 'create', project: { ...draft, repos } }).body as {
    repos: unknown
  }

  assert.deepEqual(sent.repos, [
    { fullName: 'acme/loja', branch: 'main', useWithBots: false },
    { fullName: 'acme/site', branch: 'dev', useWithBots: true },
    { fullName: 'acme/blog', branch: 'main' },
    { fullName: 'acme/app', branch: 'main' },
  ])
  const read = parseProject({
    id,
    name: 'Loja',
    folder: 'Mexerica/loja',
    revision: 1,
    repos: [...repos, { fullName: 'acme/x' }, null],
  })

  assert.deepEqual(read?.repos, sent.repos)
})
