import assert from 'node:assert/strict'
import test from 'node:test'

import { readCapabilities } from '../../../shared/mexerica/bot-bridge-capabilities.ts'
import { bridgeRequest } from '../../../shared/mexerica/bot-bridge.ts'

import {
  capyConnectionState,
  duringCapyConnectionChange,
  editDraft,
  nextCapyPage,
  previousCapyPage,
  readDraft,
  selectedCaptains,
  selectCaptain,
  sendDraft,
} from './personal-capy-session.ts'

const team = '0'.repeat(24)
const revision = 'a'.repeat(64)

test('the personal Capy panel requires an explicit server contract', () => {
  assert.equal(readCapabilities({ agents: ['capy'] }).personalCapy, undefined)
  assert.equal(readCapabilities({ personalCapy: true }).personalCapy, undefined)
  assert.equal(readCapabilities({ personalCapy: 1 }).personalCapy, undefined)
  assert.equal(readCapabilities({ personalCapy: 2 }).personalCapy, undefined)
  assert.equal(readCapabilities({ personalCapy: 3 }).personalCapy, 3)
})

test('project links are offered only when the server says so', () => {
  assert.equal(readCapabilities({ personalCapy: 3 }).capyProjects, undefined)
  assert.equal(readCapabilities({ capyProjects: true }).capyProjects, undefined)
  assert.equal(readCapabilities({ personalCapy: 3, capyProjects: 1 }).capyProjects, 1)
})

test('a link names one source and a team project, and forwards nothing else', () => {
  const link = {
    kind: 'capy-link',
    revision,
    source: 'captain',
    sourceId: 'jam_fiction',
    mexericaProject: '11111111-1111-4111-8111-111111111111',
  }
  const body = (op: object) => bridgeRequest(team, { ...op, name: 'not-forwarded' }).body

  assert.deepEqual(body(link), link)
  assert.deepEqual(body({ ...link, mexericaProject: null }), { ...link, mexericaProject: null })
  assert.deepEqual(body({ kind: 'capy-tree' }), { kind: 'capy-tree' })
  assert.deepEqual(body({ kind: 'capy-sources', revision }), { kind: 'capy-sources', revision })
  for (const bad of [
    { ...link, source: 'thread' },
    { ...link, sourceId: '../other' },
    { ...link, mexericaProject: 'Orchard' },
    { ...link, mexericaProject: undefined },
    { ...link, revision: undefined },
    { kind: 'capy-sources' },
  ])
    assert.throws(() => body(bad))
})

test('personal reads bind project, revision and original Captain without forwarding credentials', () => {
  const history = { kind: 'capy-history', captain: 'jam_fiction', projectId: null, revision }

  assert.deepEqual(
    bridgeRequest(team, { ...history, key: 'not-forwarded', host: 'not-forwarded' }).body,
    history,
  )
  assert.throws(() => bridgeRequest(team, { ...history, captain: '../other' }))
  assert.throws(() => bridgeRequest(team, { ...history, kind: 'capy-send' }))
  assert.throws(() => bridgeRequest(team, { ...history, projectId: undefined }))
  assert.throws(() => bridgeRequest(team, { ...history, before: 'not a cursor' }))
  assert.throws(() =>
    bridgeRequest(team, { ...history, after: '1'.repeat(13), before: '2'.repeat(13) }),
  )
  assert.throws(() => bridgeRequest(team, { ...history, kind: 'capy-subagents' }))
  assert.throws(() => bridgeRequest(team, { ...history, kind: 'capy-select' }))
  assert.throws(() =>
    bridgeRequest(team, { kind: 'capy-captains', revision, pinned: Array(11).fill('jam_fiction') }),
  )
  assert.throws(() => bridgeRequest(team, { ...history, revision: undefined }))
  assert.throws(() => bridgeRequest(team, { ...history, after: 'not a cursor' }))
})

test('a send has one destination and no model or author override', () => {
  const send = {
    kind: 'capy-send',
    revision,
    captain: 'captain',
    projectId: 'project',
    clientKey: crypto.randomUUID(),
    text: 'Question',
  }

  assert.deepEqual(
    bridgeRequest(team, { ...send, authorId: 'other', model: 'other', text: ' Question ' }).body,
    send,
  )
  for (const bad of [
    { text: '' },
    { text: 'x'.repeat(4001) },
    { clientKey: 'bad' },
    { captain: '' },
    { projectId: '..' },
  ])
    assert.throws(() => bridgeRequest(team, { ...send, ...bad }))
})

test('task reads require a scoped thread and a bounded cursor', () => {
  const crew = { kind: 'capy-crew', captain: 'captain', revision, projectId: null }
  const children = { ...crew, kind: 'capy-subagents', thread: 'front', after: '1.2' }

  assert.deepEqual(bridgeRequest(team, crew).body, crew)
  assert.deepEqual(bridgeRequest(team, children).body, children)
  assert.throws(() => bridgeRequest(team, { ...children, after: 'x'.repeat(201) }))
  assert.throws(() => bridgeRequest(team, { ...children, thread: '../other' }))
})

test('only selected ids are shared between the two panels of one connection', () => {
  selectCaptain('first', 'captain', true)
  selectCaptain('first', 'captain', true)
  assert.deepEqual(selectedCaptains('first'), ['captain'])
  assert.deepEqual(selectedCaptains('second'), [])
  selectCaptain('first', 'captain', false)
  assert.deepEqual(selectedCaptains('first'), [])
  selectCaptain('first', 'captain', true)
  selectCaptain('second', 'new', true)
  assert.deepEqual(selectedCaptains('first'), [])
})

test('going back opens the immediately previous cursor and never follows a loop', () => {
  const second = nextCapyPage([undefined], 'event-2')
  const third = nextCapyPage(second, 'event-3')

  assert.deepEqual(previousCapyPage(third), second)
  assert.deepEqual(previousCapyPage(second), [undefined])
  assert.equal(nextCapyPage(third, 'event-2'), third)
})

test('a local connection change invalidates the previous scope before and after the wait', async () => {
  const before = capyConnectionState()
  let release!: () => void
  const waiting = duringCapyConnectionChange(
    () =>
      new Promise<void>((resolve) => {
        release = resolve
      }),
  )

  assert.equal(capyConnectionState().pending, 1)
  assert.notEqual(capyConnectionState().version, before.version)
  release()
  await waiting
  assert.deepEqual(capyConnectionState(), { pending: 0, version: before.version + 2 })
})

test('drafts are scoped and late send results cannot restore a disconnected draft', async () => {
  const id = 'team:user:window:captain'
  const other = 'team:other:window:captain'
  let release!: () => void
  const wait = new Promise<void>((resolve) => {
    release = resolve
  })

  editDraft(id, 'First')
  editDraft(other, 'Second')
  assert.equal(readDraft(id).text, 'First')
  assert.equal(readDraft(other).text, 'Second')
  const pending = sendDraft(id, async () => {
    await wait
    throw new Error('timeout')
  })

  assert.equal(readDraft(id).pending, true)
  await duringCapyConnectionChange(() => Promise.resolve())
  release()
  await pending
  assert.deepEqual(readDraft(id), { text: '' })
  assert.deepEqual(readDraft(other), { text: '' })
})

test('a rejected replacement keeps the draft unless a concurrent connection change succeeds', async () => {
  const id = 'same-connection'
  const reject = () => Promise.reject(new Error('rejected'))

  editDraft(id, 'Keep this')
  selectCaptain(id, 'captain', true)
  await assert.rejects(duringCapyConnectionChange(reject))
  assert.equal(readDraft(id).text, 'Keep this')
  assert.deepEqual(selectedCaptains(id), ['captain'])

  const late = duringCapyConnectionChange(async () => {
    await duringCapyConnectionChange(() => Promise.resolve())

    return reject()
  })

  await assert.rejects(late)
  assert.equal(readDraft(id).text, '')
  assert.deepEqual(selectedCaptains(id), [])
})
