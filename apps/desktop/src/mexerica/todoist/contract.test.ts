import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  parseTodoistAccount,
  parseTodoistLink,
  parseTodoistPreview,
  parseTodoistProjects,
  parseTodoistState,
} from '../../../shared/mexerica/todoist-parse.ts'
import { isTodoistAuthorizeUrl, todoistError } from '../../../shared/mexerica/todoist.ts'

const account = {
  email: 'ana@example.com',
  name: 'Ana',
  status: 'active',
  readOnly: false,
  bots: [{ botId: 'b1', effects: ['read', 'edit'] }],
  allProjects: false,
  projectIds: ['p1'],
}
const link = {
  project: { id: 'p1', name: 'Casa' },
  listId: 'inbox',
  state: 'active',
  problem: null,
  running: false,
  linked: 2,
  held: [{ side: 'todoist', title: 'Regar', reason: 'repeats' }],
  ended: { deleted_todoist: 1, moved_mexerica: 2 },
  conflicts: [
    {
      pairId: 'pair',
      title: 'Pagar',
      field: 'title',
      mexerica: 'Pagar luz',
      todoist: 'Pagar água',
      token: 'k',
    },
  ],
  syncedAt: '2026-12-24T12:00:00.000Z',
}
const state = {
  version: 1,
  available: true,
  bots: account,
  sync: { available: true, account, lists: [{ id: 'l1', name: 'Trabalho' }], link },
}

test('the server’s Todoist is read as sent; an unknown shape is refused', () => {
  const parsed = parseTodoistState(state)

  assert.equal(parsed?.openTasks, undefined)
  assert.equal(parseTodoistState({ ...state, openTasks: true })?.openTasks, true)
  assert.deepEqual(parsed?.bots, account)
  assert.equal(parsed?.sync.link?.ended, 3)
  assert.deepEqual(parsed?.sync.link?.conflicts, link.conflicts)
  assert.equal(parseTodoistState({ ...state, version: 2 }), null)
  assert.equal(parseTodoistState({ ...state, bots: { ...account, status: 'closing' } }), null)
  assert.equal(
    parseTodoistState({ ...state, sync: { ...state.sync, link: { ...link, state: 'x' } } }),
    null,
  )
})

test('a server with Todoist off, or a person with nothing connected, is a valid state', () => {
  const parsed = parseTodoistState({
    version: 1,
    available: false,
    bots: null,
    sync: { available: false, account: null, lists: [], link: null },
  })

  assert.deepEqual(parsed, {
    available: false,
    bots: null,
    sync: { available: false, account: null, lists: [], link: null },
  })
})

test('a reason from a newer server is kept as unknown instead of hiding the sync', () => {
  const parsed = parseTodoistLink({
    ...link,
    problem: 'new_problem',
    held: [{ side: 'mexerica', title: 'X', reason: 'new_reason' }],
  })

  assert.equal(parsed?.problem, 'failed')
  assert.equal(parsed?.held[0]?.reason, 'other')
})

test('the app never keeps a token the server might send by mistake', () => {
  const parsed = parseTodoistAccount({ ...account, accessToken: 'secret', grant: { a: 1 } })

  assert.deepEqual(Object.keys(parsed ?? {}).sort(), Object.keys(account).sort())
})

test('projects and the preview are read as sent', () => {
  assert.deepEqual(
    parseTodoistProjects({ projects: [{ id: 'p1', name: 'Inbox', shared: false, inbox: true }] }),
    [{ id: 'p1', name: 'Inbox', shared: false, inbox: true }],
  )
  assert.equal(parseTodoistProjects({}), null)
  const preview = {
    project: { id: 'p1', name: 'Casa' },
    listId: 'inbox',
    toMexerica: { count: 1, titles: ['A'] },
    toTodoist: { count: 0, titles: [] },
    joined: 1,
    differing: 0,
    held: [],
    fits: true,
    token: 't',
  }

  assert.deepEqual(parseTodoistPreview(preview), preview)
  assert.equal(parseTodoistPreview({ ...preview, token: undefined }), null)
  assert.equal(parseTodoistPreview({ ...preview, joined: -1 }), null)
})

test('only Todoist’s own page opens in the browser', () => {
  assert.ok(isTodoistAuthorizeUrl('https://app.todoist.com/oauth/authorize?client_id=x'))
  for (const url of [
    'http://app.todoist.com/oauth/authorize',
    'https://app.todoist.com.evil.example/oauth/authorize',
    'https://app.todoist.com:8443/oauth/authorize',
    'https://user@app.todoist.com/oauth/authorize',
    'file:///etc/passwd',
    '',
    null,
  ])
    assert.equal(isTodoistAuthorizeUrl(url), false, String(url))
})

test('the server’s error codes become reasons the app explains', () => {
  assert.equal(todoistError('access_denied'), 'canceled')
  assert.equal(todoistError('todoist_read_only'), 'read_only')
  assert.equal(todoistError('todoist_sync_running'), 'running')
  assert.equal(todoistError('todoist_preview_changed'), 'changed')
  assert.equal(todoistError('toString'), 'failed')
  assert.equal(todoistError(undefined), 'failed')
})
