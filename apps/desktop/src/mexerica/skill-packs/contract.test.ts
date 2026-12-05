import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  defaultPackSelection,
  installedVersion,
  packDescription,
  parseSkillPackCapabilities,
  parseSkillPackNotices,
  pendingUpdates,
  parseSkillPacks,
  skillCategory,
  updatable,
} from './contract.ts'

import type { SkillPackPreview, SkillPackUpdate } from './contract.ts'

const pack = {
  id: 'mattpocock-skills',
  repo: 'mattpocock/skills',
  title: 'Matt Pocock skills',
  publisher: 'Matt Pocock',
  description: { en: 'English', 'pt-BR': 'Português' },
  homepage: 'https://github.com/mattpocock/skills',
  license: 'MIT',
  installed: [
    {
      name: 'tdd',
      path: 'skills/engineering/tdd',
      commitSha: 'a'.repeat(40),
      installedAt: '2026-12-01T00:00:00Z',
    },
    {
      name: 'pr',
      path: 'skills/engineering/pr',
      commitSha: 'b'.repeat(40),
      installedAt: '2026-12-05T00:00:00Z',
    },
  ],
}

test('packs are on only when the server announces them', () => {
  assert.equal(parseSkillPackCapabilities({ skillPacks: 1 }), true)
  // An old server answers nothing new, or 404 (read as null by the main process).
  assert.equal(parseSkillPackCapabilities({}), false)
  assert.equal(parseSkillPackCapabilities(null), false)
  assert.equal(parseSkillPackCapabilities({ skillPacks: true }), false)
})

test('the list the server sends is read, and an entry this app cannot read is dropped', () => {
  assert.deepEqual(parseSkillPacks({ packs: [pack, { id: 1 }] }), [pack])
  assert.deepEqual(parseSkillPacks({}), [])
  assert.deepEqual(parseSkillPacks(null), [])
})

test('the version shown is the newest install, as a short commit', () => {
  assert.equal(installedVersion(pack), 'bbbbbbb')
  assert.equal(installedVersion({ ...pack, installed: [] }), null)
})

test('the description follows the app language, English otherwise', () => {
  assert.equal(packDescription(pack, 'pt-BR'), 'Português')
  assert.equal(packDescription(pack, 'ja'), 'English')
})

test('in-progress skills and ones that cannot install are not picked by default', () => {
  const skill = (
    name: string,
    path: string,
    problem: { code: string; message: string } | null = null,
  ) => ({
    name,
    path,
    description: null,
    fileCount: 1,
    totalBytes: 1,
    skipped: [],
    problem,
    executables: [],
  })
  const preview = {
    skills: [
      skill('tdd', 'skills/engineering/tdd'),
      skill('loop-me', 'skills/in-progress/loop-me'),
      skill('pr', 'skills/engineering/pr', { code: 'exists', message: 'exists' }),
    ],
  } as unknown as SkillPackPreview

  assert.deepEqual(defaultPackSelection(preview), ['tdd'])
  assert.equal(skillCategory('skills/misc/setup-pre-commit'), 'misc')
  assert.equal(skillCategory('root'), null)
})

test('an update found by the server is counted; an old server sends none', () => {
  assert.equal(pendingUpdates(pack), 0)
  assert.equal(pendingUpdates({ ...pack, update: null }), 0)
  assert.equal(
    pendingUpdates({
      ...pack,
      update: { latestCommit: 'c'.repeat(40), names: ['tdd'], checkedAt: '' },
    }),
    1,
  )
})

test('a skill edited here is never offered for update, so its edits are not replaced', () => {
  const update = {
    name: 'tdd',
    status: 'update_available',
    problem: null,
    edited: false,
    latestCommit: 'b'.repeat(40),
  } as unknown as SkillPackUpdate

  assert.equal(updatable(update), true)
  assert.equal(updatable({ ...update, edited: true }), false)
})

test('notices are read, and anything unreadable is dropped', () => {
  const notice = {
    id: 'u1',
    teamId: 't',
    packId: 'p',
    title: 'Pack',
    latestCommit: 'b'.repeat(40),
    count: 2,
  }

  assert.deepEqual(parseSkillPackNotices({ notices: [notice, { id: 'x' }] }), [notice])
  assert.deepEqual(parseSkillPackNotices(undefined), [])
})
