import assert from 'node:assert/strict'
import { test } from 'node:test'

import { canUpdate, reviewedCommits } from '../views/skills/githubSkillUpdates.ts'

import { skillProblemText } from './skill-problem.ts'

import type { GithubSkillUpdate } from '../api/plan-types.ts'

test('uses local copy for scan outcomes and unknown problem codes', () => {
  assert.match(skillProblemText('scan_review'), /needs changes/)
  assert.match(skillProblemText('scan_incomplete'), /could not be checked/)
  assert.match(skillProblemText('scan_blocked', true), /installed version is still available/)
  assert.equal(skillProblemText('synthetic server message'), skillProblemText(undefined))
})

test('unknown problems neither apply the update nor prevent a clean neighbor from applying', () => {
  const blocked = {
    name: 'blocked',
    status: 'update_available',
    latestCommit: 'a'.repeat(40),
    problem: { code: 'unknown', message: 'synthetic server message' },
  } as GithubSkillUpdate
  const good = { ...blocked, name: 'safe', problem: null }

  assert.equal(canUpdate(blocked), false)
  assert.deepEqual(reviewedCommits([blocked, good], ['blocked', 'safe']), {
    safe: good.latestCommit,
  })
})
