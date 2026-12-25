import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import {
  DELIVERABLE_KINDS,
  DELIVERABLE_LIMITS,
  deliverablesRequest,
  isDeliverablesOperation,
} from './contract.ts'
import { parseDeliverable, parseDeliverableAnswer, parseDeliverableList } from './parse.ts'

import type { Deliverable, DeliverablesOperation } from './contract.ts'

const team = 'team-1'
const projectId = '00000000-0000-4000-8000-000000000001'
const deliverableId = '00000000-0000-4000-8000-000000000002'
const base = `/teams/${team}/mexerica-project-deliverables`

const source = { by: 'person' as const, userId: 'ana' }
const summary = {
  id: deliverableId,
  projectId,
  folder: 'documentos',
  kind: 'plan' as const,
  title: 'Plano da vitrine',
  status: 'in_progress' as const,
  link: null,
  source,
  revision: 2,
  createdAt: '2026-12-19T18:00:00.000Z',
  updatedAt: '2026-12-19T19:00:00.000Z',
  canManage: true,
}
const item: Deliverable = {
  ...summary,
  content: '# Plano\n\nPrimeiro passo.',
}
const draft = {
  kind: 'plan' as const,
  title: '  Plano da vitrine  ',
  folder: 'documentos',
  status: 'todo' as const,
  content: 'Texto',
}

test('deliverables operations are the ones the server mounts, per team', () => {
  assert.deepEqual(deliverablesRequest(team, { kind: 'deliverables', projectId }), {
    method: 'GET',
    path: `${base}/${projectId}`,
  })
  assert.deepEqual(
    deliverablesRequest(team, {
      kind: 'deliverables',
      projectId,
      filter: { kind: 'plan', status: 'in_progress', folder: 'documentos/v1' },
    }),
    {
      method: 'GET',
      path: `${base}/${projectId}?kind=plan&status=in_progress&folder=documentos%2Fv1`,
    },
  )
  assert.deepEqual(deliverablesRequest(team, { kind: 'deliverable', projectId, deliverableId }), {
    method: 'GET',
    path: `${base}/${projectId}/${deliverableId}`,
  })
  assert.deepEqual(deliverablesRequest(team, { kind: 'createDeliverable', projectId, draft }), {
    method: 'POST',
    path: `${base}/${projectId}`,
    body: { ...draft, title: 'Plano da vitrine' },
  })
  assert.deepEqual(
    deliverablesRequest(team, {
      kind: 'updateDeliverable',
      projectId,
      deliverableId,
      expectedRevision: 2,
      changes: { title: 'Novo', status: 'done' },
    }),
    {
      method: 'PATCH',
      path: `${base}/${projectId}/${deliverableId}`,
      body: { expectedRevision: 2, title: 'Novo', status: 'done' },
    },
  )
  assert.deepEqual(
    deliverablesRequest(team, {
      kind: 'removeDeliverable',
      projectId,
      deliverableId,
      expectedRevision: 3,
    }),
    {
      method: 'DELETE',
      path: `${base}/${projectId}/${deliverableId}?expectedRevision=3`,
    },
  )
  assert.equal(isDeliverablesOperation({ kind: 'deliverables', projectId }), true)
  assert.equal(isDeliverablesOperation({ kind: 'capabilities' }), false)
  assert.equal(isDeliverablesOperation(null), false)
})

test('nothing but what the contract allows crosses to a deliverable route', () => {
  const create = (value: unknown) =>
    deliverablesRequest(team, { kind: 'createDeliverable', projectId, draft: value } as never)

  assert.throws(() => deliverablesRequest('../x', { kind: 'deliverables', projectId }))
  assert.throws(() => deliverablesRequest(team, { kind: 'deliverables', projectId: '../x' }))
  assert.throws(() => deliverablesRequest(team, { kind: 'other' } as never))
  assert.throws(() => deliverablesRequest(team, null as never))
  assert.throws(() =>
    deliverablesRequest(team, {
      kind: 'removeDeliverable',
      projectId,
      deliverableId,
      expectedRevision: 0,
    }),
  )
  assert.throws(() => create({ ...draft, title: '   ' }))
  assert.throws(() => create({ ...draft, title: 'x'.repeat(DELIVERABLE_LIMITS.title + 1) }))
  assert.throws(() => create({ ...draft, kind: 'note' }))
  assert.throws(() => create({ ...draft, folder: 'a/b/c/d' }))
  assert.throws(() => create({ ...draft, folder: '../etc' }))
  assert.throws(() =>
    create({ ...draft, content: 'x'.repeat(DELIVERABLE_LIMITS.contentBytes + 1) }),
  )
  assert.throws(() => create({ ...draft, link: 'https://example.com' }))
  const unsafe = ['java', 'script:alert(1)'].join('')

  assert.throws(() => create({ ...draft, kind: 'file', link: unsafe }))
  assert.deepEqual(
    (
      deliverablesRequest(team, {
        kind: 'createDeliverable',
        projectId,
        draft: { ...draft, kind: 'file', link: 'https://example.com/pagina' },
      }).body as { link?: string }
    ).link,
    'https://example.com/pagina',
  )
  assert.deepEqual(
    deliverablesRequest(team, {
      kind: 'updateDeliverable',
      projectId,
      deliverableId,
      expectedRevision: 1,
      changes: { link: null },
    }).body,
    { expectedRevision: 1, link: null },
  )
})

test('every deliverable route the app asks for is one the server declares', async () => {
  const declared = JSON.parse(
    await readFile(
      new URL('../../../../../backend/src/routes/route-access.json', import.meta.url),
      'utf8',
    ),
  ) as Record<string, string>
  const ops: DeliverablesOperation[] = [
    { kind: 'deliverables', projectId },
    { kind: 'deliverable', projectId, deliverableId },
    { kind: 'createDeliverable', projectId, draft },
    {
      kind: 'updateDeliverable',
      projectId,
      deliverableId,
      expectedRevision: 1,
      changes: { title: 'Novo' },
    },
    { kind: 'removeDeliverable', projectId, deliverableId, expectedRevision: 1 },
  ]

  for (const op of ops) {
    const { method, path } = deliverablesRequest(team, op)
    const target = path
      .split('?')[0]
      .replace(`/teams/${team}/`, '/teams/:teamId/')
      .replace(`/${projectId}/${deliverableId}`, '/:projectId/:deliverableId')
      .replace(`/${projectId}`, '/:projectId')
    const route = `${method} ${target}`

    assert.ok(route in declared, route)
  }
  assert.equal(DELIVERABLE_KINDS.length, 6)
})

test('a deliverable reads back and unknown fields are ignored, never kept', () => {
  const sent = {
    ...item,
    futureField: 'ignored',
    source: { ...source, extra: true },
  }

  assert.deepEqual(parseDeliverable(sent), item)
  assert.deepEqual(parseDeliverableAnswer({ item: sent }), item)
  assert.equal(parseDeliverable({ ...item, kind: 'unknown' }), null)
  assert.equal(parseDeliverable({ ...item, revision: 0 }), null)
  assert.equal(parseDeliverable(null), null)
  assert.equal(parseDeliverable({ ...item, source: { by: 'robot', userId: 'ana' } }), null)
  assert.equal(parseDeliverable({ ...item, canManage: 'yes' }), null)
  assert.equal(
    parseDeliverable({ ...item, kind: 'file', link: ['java', 'script:alert(1)'].join('') })?.link,
    null,
  )
  assert.equal(
    parseDeliverable({ ...item, kind: 'file', link: 'https://example.com/a' })?.link,
    'https://example.com/a',
  )
  assert.equal(parseDeliverableAnswer({ item: null }), null)
})

test('a list keeps every well-formed deliverable and drops the rest', () => {
  assert.deepEqual(
    parseDeliverableList({
      items: [
        summary,
        { ...summary, id: 'bad', kind: 'note' },
        { ...summary, id: deliverableId, status: 'done', future: 1 },
      ],
      extra: true,
    }),
    [summary, { ...summary, status: 'done' }],
  )
  assert.deepEqual(parseDeliverableList({ items: 'nope' }), [])
  assert.deepEqual(parseDeliverableList(null), [])
})

test('an older server that does not announce deliverables hides them', async () => {
  const { projectCapabilities } = await import('../../projects/client.ts')
  let answer: unknown = { projects: 1 }
  let ok = true
  let status = 200

  Object.assign(globalThis, {
    window: {
      api: {
        mexericaProjects: async (_teamId: string, op: { kind: string }) => {
          assert.equal(op.kind, 'capabilities')
          if (!ok) return { ok: false, status, message: 'Not found' }

          return { ok: true, value: answer }
        },
      },
    },
  })

  assert.equal((await projectCapabilities(team)).deliverables, false)
  answer = { projects: 1, deliverables: 1 }
  assert.equal((await projectCapabilities(team)).deliverables, true)
  ok = false
  status = 404
  assert.equal((await projectCapabilities(team)).deliverables, false)
  status = 0
  await assert.rejects(projectCapabilities(team), 'a check without an answer is not a no')
})

test('mentions, comments and history need deliverables, and workflows do not', async () => {
  const { projectCapabilities } = await import('../../projects/client.ts')
  const extras = { deliverableMentions: 1, deliverableComments: 1, deliverableHistory: 1 }
  const read = async (value: unknown) => {
    Object.assign(globalThis, {
      window: { api: { mexericaProjects: async () => ({ ok: true, value }) } },
    })
    const all = await projectCapabilities(team)

    return [
      all.deliverables,
      all.deliverableMentions,
      all.deliverableComments,
      all.deliverableHistory,
      all.workflows,
    ]
  }

  assert.deepEqual(await read({ ...extras, projectWorkflows: 1 }), [
    false,
    false,
    false,
    false,
    true,
  ])
  assert.deepEqual(await read({ ...extras, deliverables: 1 }), [true, true, true, true, false])
  assert.deepEqual(await read({ deliverables: 1 }), [true, false, false, false, false])
  assert.deepEqual(await read({ ...extras, deliverables: 2 }), [false, false, false, false, false])
})
