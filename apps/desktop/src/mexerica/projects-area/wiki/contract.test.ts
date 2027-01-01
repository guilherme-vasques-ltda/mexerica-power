import assert from 'node:assert/strict'
import { test } from 'node:test'

import { isWikiOperation, wikiRequest } from '../../../../shared/mexerica/project-wiki.ts'

import {
  parseWikiBlockAnswer,
  parseWikiUndo,
  parseWikiVersion,
  parseWikiVersions,
} from './parse-versions.ts'
import { parseWikiAnswer, parseWikiBlock } from './parse.ts'

const P = '11111111-1111-1111-1111-111111111111'
const base = `/teams/team/mexerica-projects/${P}/wiki`
const source = { kind: 'project' }

const doc = {
  revision: 4,
  state: 'idle',
  pending: false,
  canEdit: true,
  auto: { on: true, perDay: 6, mine: true, runtimeId: 'rt1', model: 'm1' },
  usedToday: 0,
  pages: [
    {
      id: 'comecando',
      title: 'Começando',
      about: 'O primeiro passo.',
      depends: [],
      related: ['o-que-e'],
      sources: [source],
      changedAt: '2026-12-20T12:00:00.000Z',
    },
  ],
  blocks: [
    {
      id: 'blk1',
      page: 'comecando',
      text: 'Texto.',
      by: 'ai',
      sources: [source],
    },
  ],
  closedRepos: [],
  changes: [{ page: 'comecando', reason: 'Algo mudou.', at: '2026-12-20T12:00:00.000Z' }],
}

test('Wiki operations name only the project Wiki routes', () => {
  assert.deepEqual(wikiRequest('team', { kind: 'wiki', projectId: P }), {
    method: 'GET',
    path: base,
  })
  assert.deepEqual(
    wikiRequest('team', { kind: 'saveWikiSettings', projectId: P, settings: { on: true } }),
    { method: 'PUT', path: `${base}/settings`, body: { on: true } },
  )
  assert.deepEqual(
    wikiRequest('team', {
      kind: 'saveWikiSettings',
      projectId: P,
      settings: { perDay: null, runtimeId: null, model: null },
    }),
    {
      method: 'PUT',
      path: `${base}/settings`,
      body: { perDay: null, runtimeId: null, model: null },
    },
  )
  assert.deepEqual(wikiRequest('team', { kind: 'refreshWiki', projectId: P }), {
    method: 'POST',
    path: `${base}/refresh`,
  })
  assert.deepEqual(
    wikiRequest('team', {
      kind: 'patchWikiBlock',
      projectId: P,
      blockId: 'blk1',
      expectedRevision: 4,
      text: 'Novo.',
    }),
    {
      method: 'PATCH',
      path: `${base}/blocks/blk1`,
      body: { expectedRevision: 4, text: 'Novo.' },
    },
  )
  assert.deepEqual(
    wikiRequest('team', {
      kind: 'answerWikiSuggestion',
      projectId: P,
      blockId: 'blk1',
      expectedRevision: 4,
      suggestion: 'accept',
    }),
    {
      method: 'PATCH',
      path: `${base}/blocks/blk1`,
      body: { expectedRevision: 4, suggestion: 'accept' },
    },
  )
  assert.deepEqual(wikiRequest('team', { kind: 'wikiVersions', projectId: P }), {
    method: 'GET',
    path: `${base}/versions`,
  })
  assert.deepEqual(wikiRequest('team', { kind: 'wikiVersion', projectId: P, revision: 2 }), {
    method: 'GET',
    path: `${base}/versions/2`,
  })
  assert.deepEqual(
    wikiRequest('team', {
      kind: 'undoWikiVersion',
      projectId: P,
      revision: 2,
      expectedRevision: 4,
    }),
    { method: 'POST', path: `${base}/versions/2/undo`, body: { expectedRevision: 4 } },
  )
  assert.equal(isWikiOperation({ kind: 'wiki' }), true)
  assert.equal(isWikiOperation({ kind: 'patchWikiBlock' }), true)
  assert.equal(isWikiOperation({ kind: 'update' }), false)
  assert.equal(isWikiOperation(null), false)
})

test('a Wiki operation that is not what it says never becomes a request', () => {
  assert.throws(() => wikiRequest('../team', { kind: 'wiki', projectId: P }))
  assert.throws(() => wikiRequest('team', { kind: 'wiki', projectId: '../x' }))
  assert.throws(() =>
    wikiRequest('team', {
      kind: 'patchWikiBlock',
      projectId: P,
      blockId: 'a/b',
      expectedRevision: 1,
      text: 'x',
    }),
  )
  assert.throws(() =>
    wikiRequest('team', {
      kind: 'patchWikiBlock',
      projectId: P,
      blockId: 'b',
      expectedRevision: 0,
      text: 'x',
    }),
  )
  assert.throws(() =>
    wikiRequest('team', {
      kind: 'patchWikiBlock',
      projectId: P,
      blockId: 'b',
      expectedRevision: 1,
      text: 4 as never,
    }),
  )
  assert.throws(() =>
    wikiRequest('team', {
      kind: 'answerWikiSuggestion',
      projectId: P,
      blockId: 'b',
      expectedRevision: 1,
      suggestion: 'other' as never,
    }),
  )
  assert.throws(() => wikiRequest('team', { kind: 'wikiVersion', projectId: P, revision: -1 }))
  assert.throws(() => wikiRequest('team', { kind: 'saveWikiSettings', projectId: P, settings: {} }))
  assert.throws(() =>
    wikiRequest('team', { kind: 'saveWikiSettings', projectId: P, settings: { perDay: 25 } }),
  )
  assert.throws(() =>
    wikiRequest('team', {
      kind: 'saveWikiSettings',
      projectId: P,
      settings: { on: 'yes' as never },
    }),
  )
  assert.throws(() =>
    wikiRequest('team', { kind: 'saveWikiSettings', projectId: P, settings: { runtimeId: 'a/b' } }),
  )
})

test('a Wiki answer keeps what it knows and ignores what it does not', () => {
  const parsed = parseWikiAnswer({
    ...doc,
    future: true,
    pages: [{ ...doc.pages[0], extra: 1, sources: [source, { kind: 'unknown', x: 1 }] }],
    blocks: [{ ...doc.blocks[0], heading: 'Abertura', unknown: 'x' }],
  })

  assert.ok(parsed)
  assert.equal(parsed.revision, 4)
  assert.equal(parsed.pages[0].extra === undefined, true)
  assert.deepEqual(parsed.pages[0].sources, [source])
  assert.equal(parsed.blocks[0].heading, 'Abertura')
  assert.equal(parsed.future === undefined, true)
  assert.equal(parseWikiAnswer({ ...doc, state: 'idle', revision: 4, pages: [{ id: 'x' }] }), null)
  assert.equal(parseWikiAnswer({ ...doc, blocks: 'no' }), null)
  assert.equal(parseWikiAnswer({ ...doc, auto: { on: true } }), null)
  assert.equal(parseWikiAnswer({ ...doc, changes: [{ page: 'x' }] }), null)
  assert.equal(parseWikiAnswer(null), null)
  assert.equal(
    parseWikiBlock({
      ...doc.blocks[0],
      outdated: { at: '2026-12-20T12:00:00.000Z', suggestion: 'Novo' },
    })?.outdated?.suggestion,
    'Novo',
  )
  assert.equal(parseWikiBlock({ ...doc.blocks[0], outdated: { reason: 'x' } }), null)
})

test('versions, one version, undo and block answers are read whole', () => {
  const change = {
    id: 'c1',
    page: 'comecando',
    title: 'Começando',
    kind: 'changed',
    reason: 'Ficou mais curto.',
  }
  const version = {
    revision: 4,
    author: 'auto',
    at: '2026-12-20T12:00:00.000Z',
    canUndo: true,
    changes: [change],
  }
  const versions = parseWikiVersions({ revision: 4, items: [version], extra: 1 })

  assert.ok(versions)
  assert.equal(versions.items[0].revision, 4)
  assert.equal(parseWikiVersions({ revision: 4, items: [{ ...version, changes: [{}] }] }), null)
  assert.equal(parseWikiVersions({ lower: 1 }), null)
  assert.deepEqual(
    parseWikiVersion({ ...version, changes: [{ ...change, before: null, after: 'Texto.' }] })
      ?.changes[0].after,
    'Texto.',
  )
  assert.equal(parseWikiVersion({ ...version, author: 2 }), null)

  const undo = parseWikiUndo({
    ...doc,
    undo: {
      revision: 5,
      undone: [{ page: 'comecando', title: 'Começando', kind: 'changed' }],
      notUndone: [],
    },
  })

  assert.ok(undo)
  assert.equal(undo.undo.revision, 5)
  assert.equal(undo.undo.undone[0].page, 'comecando')
  assert.equal(parseWikiUndo({ ...doc }), null)
  assert.equal(parseWikiUndo({ ...doc, undo: { revision: 5, undone: [{}], notUndone: [] } }), null)
  assert.deepEqual(
    parseWikiBlockAnswer({ revision: 5, block: { ...doc.blocks[0], by: 'ana' } })?.block.by,
    'ana',
  )
  assert.equal(parseWikiBlockAnswer({ revision: 5, block: {} }), null)
})
