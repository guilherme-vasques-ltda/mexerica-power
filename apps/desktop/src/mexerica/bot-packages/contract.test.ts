import assert from 'node:assert/strict'
import { test } from 'node:test'

import { filterBotTemplates } from '../../components/channels/botTemplateSearch.ts'

import {
  isNewer,
  mergeNotes,
  parseBotPackage,
  parseInstalledBots,
  parsePackagesOffer,
  parseRoutineReviewOffer,
  providerName,
  searchable,
  withPackageCommands,
} from './contract.ts'

test('packages are offered only where the server announces this version of them', () => {
  assert.equal(parsePackagesOffer({ botPackages: { version: 1, limits: {} } }), true)
  for (const answer of [undefined, null, {}, { botPackages: {} }, { botPackages: { version: 2 } }])
    assert.equal(parsePackagesOffer(answer), false)
  assert.equal(parseRoutineReviewOffer({ botPackages: { version: 1 } }), false)
  assert.equal(parseRoutineReviewOffer({ botPackages: { version: 1, routineReview: true } }), true)
})

test('a newer server may add fields and states without breaking this app', () => {
  const read = parseBotPackage({
    packageId: 'humanana',
    version: '1.2.0',
    revision: 3,
    later: true,
    requirements: [{ provider: 'gmail', required: true, reason: 'Mail', state: 'paused' }],
    commands: [{ key: 'review', description: 'Reviews' }],
    memories: [{ id: 'a', text: 'Note', edited: false }],
  })

  assert.equal(read.requirements[0]?.state, 'unknown')
  assert.deepEqual(read.commands[0]?.needs, [])
  assert.deepEqual(read.memories, [{ id: 'a', text: 'Note' }])
  assert.deepEqual(read.routineChecks, [])
  assert.throws(() => parseBotPackage({}))
  assert.deepEqual(parseInstalledBots({ bots: [{ botId: 'b' }, null] }), [])
})

test('the package can link only routine results with a known state and an automation id', () => {
  const read = parseBotPackage({
    packageId: 'humanana',
    revision: 1,
    routineChecks: [
      { key: 'rascunhos-do-dia', state: 'on', name: 'Drafts', id: 'trigger' },
      { key: 'voz-em-dia', state: 'on', name: 'Review' },
      { key: 'other', state: 'later', name: 'Other', id: 'other' },
      { key: 'unread', state: 'unread', id: 'untrusted' },
      { key: 'gone', state: 'deleted', id: 'untrusted' },
    ],
  })

  assert.deepEqual(read.routineChecks, [
    { key: 'rascunhos-do-dia', state: 'on', name: 'Drafts', id: 'trigger' },
    { key: 'voz-em-dia', state: 'unverified' },
    { key: 'other', state: 'unverified' },
    { key: 'unread', state: 'unread' },
    { key: 'gone', state: 'deleted' },
  ])
})

test('versions compare by number', () => {
  assert.equal(isNewer('1.10.0', '1.9.0'), true)
  assert.equal(isNewer('1.0.0', '1.0.0'), false)
  assert.equal(isNewer('1.0.0', '2.0.0'), false)
})

test('a package command replaces an agent command with its name, and changes nothing without one', () => {
  const own = [{ name: 'review' }, { name: 'compact' }]

  assert.deepEqual(withPackageCommands(own, []), own)
  assert.deepEqual(
    withPackageCommands(own, [{ key: 'review', description: 'Reviews', needs: [] }]),
    [{ name: 'review', description: 'Reviews' }, { name: 'compact' }],
  )
})

test('a service has a readable name', () => {
  assert.equal(providerName('googledrive'), 'Google Drive')
  assert.equal(providerName('notion'), 'Notion')
})

test('notes changed or deleted here stay so, and the others follow the server', () => {
  const base = [
    { id: 'a', text: 'A' },
    { id: 'b', text: 'B' },
    { id: 'c', text: 'C' },
  ]
  const mine = [
    { id: 'a', text: 'My A', row: 'a' },
    { id: 'b', text: 'B', row: 'b' },
    { text: 'New', row: 'n' },
  ]
  const now = [
    { id: 'a', text: 'Their A' },
    { id: 'b', text: 'Their B' },
    { id: 'c', text: 'Their C' },
    { id: 'd', text: 'D' },
  ]

  assert.deepEqual(
    mergeNotes(base, mine, now).map((note) => note.text),
    ['My A', 'Their B', 'New', 'D'],
  )
  assert.deepEqual(
    mergeNotes(base, mine, []).map((note) => note.text),
    ['My A', 'New'],
  )
})

test('the template search finds a complete Bot by its words and connections', () => {
  const card = searchable({
    id: 'r',
    version: '1.0.0',
    name: 'Reviewer',
    author: 'Mexerica',
    category: 'Writing',
    role: '',
    summary: 'Reviews texts',
    highlights: [],
    examples: [],
    instructions: '',
    skills: [],
    commands: [],
    memories: [],
    routines: [],
    requirements: [{ provider: 'googledrive', required: false, reason: '' }],
  })

  assert.equal(filterBotTemplates([card], 'google reviewer').length, 1)
  assert.equal(filterBotTemplates([card], 'calendar').length, 0)
})

test('the Bot keeps the skills of its installed package and the connections each needs', () => {
  const pkg = { packageId: 'review', revision: 1 }

  assert.deepEqual(parseBotPackage(pkg).skills, [])
  const skill = { key: 'review', description: 'Summarize', needs: ['gmail'] }

  assert.deepEqual(parseBotPackage({ ...pkg, skills: [skill, null] }).skills, [skill])
})
