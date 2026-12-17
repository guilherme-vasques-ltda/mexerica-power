import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'

import {
  forgetSkillManifests,
  keepSkillManifest,
  keptSkillManifest,
} from './skill-manifest-cache.ts'

import type { TeamSkillManifest } from '../api'

const manifest = (name: string) =>
  ({
    scope: 'teams/t1',
    skills: [{ name }],
    orphans: [],
    truncated: false,
    limit: 5000,
  }) as unknown as TeamSkillManifest

beforeEach(() => forgetSkillManifests())

test('returns the list last loaded for the same person, team and tab', () => {
  keepSkillManifest('u1', 't1', 'team', manifest('a'))

  assert.equal(keptSkillManifest('u1', 't1', 'team')?.skills[0]?.name, 'a')
})

test('never shows one person or tab the list kept for another', () => {
  keepSkillManifest('u1', 't1', 'personal', manifest('mine'))

  assert.equal(keptSkillManifest('u2', 't1', 'personal'), null)
  assert.equal(keptSkillManifest('u1', 't1', 'team'), null)
  assert.equal(keptSkillManifest('u1', 't2', 'personal'), null)
})

test('a newer load replaces the kept list', () => {
  keepSkillManifest('u1', 't1', 'team', manifest('old'))
  keepSkillManifest('u1', 't1', 'team', manifest('new'))

  assert.equal(keptSkillManifest('u1', 't1', 'team')?.skills[0]?.name, 'new')
})

test('keeps at most 20 lists, dropping the least recently stored', () => {
  for (let i = 0; i < 21; i++) keepSkillManifest('u1', `t${i}`, 'team', manifest(String(i)))

  assert.equal(keptSkillManifest('u1', 't0', 'team'), null)
  assert.equal(keptSkillManifest('u1', 't20', 'team')?.skills[0]?.name, '20')
})
