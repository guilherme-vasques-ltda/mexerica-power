import assert from 'node:assert/strict'
import { test } from 'node:test'

import { decideErrorToast, safeApiErrorDescription } from '../api/errors.ts'
import { canUpdate, reviewedCommits } from '../views/skills/githubSkillUpdates.ts'

import { skillPreviewTitle, skillProblemText } from './skill-problem.ts'

import type { GithubSkillUpdate } from '../../shared/types/plan-types.ts'

test('uses local copy for scan outcomes and unknown problem codes', () => {
  assert.match(skillProblemText('scan_review'), /needs changes/)
  assert.match(skillProblemText('scan_incomplete'), /Check that its files are text/)
  assert.match(
    skillProblemText('scan_incomplete', true),
    /files are text.*installed version is unchanged/,
  )
  assert.match(skillProblemText('scan_blocked', true), /installed version is still available/)
  assert.equal(skillProblemText('synthetic server message'), skillProblemText(undefined))
})

test('keeps the global toast gate and gives skill errors safe, distinct local copy', () => {
  const raw = 'synthetic detail that must not escape'
  const api = (code: string, message = raw) =>
    new Error(`__ATLAS_API_ERROR__${JSON.stringify({ code, message })}`)
  const description = (error: unknown) =>
    safeApiErrorDescription(error, skillProblemText, 'Check your connection.')
  const cases = [
    'source_not_found',
    'source_unavailable',
    'skill_edited',
    'forbidden',
    'scan_incomplete',
    'unknown_code',
  ].map((code) => description(api(code)))

  assert.equal(new Set(cases).size, cases.length)
  assert.ok(cases.every((text) => text && !text.includes(raw)))
  assert.equal(description(new Error(raw)), undefined)
  assert.equal(description(api('route_not_found', 'Route POST /fixture not found')), undefined)
  assert.equal(description(new Error('TypeError: fetch failed')), 'Check your connection.')
  assert.equal(description(new Error('AccountChangedError: fetch failed')), undefined)
  assert.deepEqual(decideErrorToast(api('other_business_error')), {
    action: 'show',
    description: raw,
  })
  assert.deepEqual(decideErrorToast(new Error('fetch failed')), {
    action: 'suppress',
    reason: 'unexpected_error',
  })
})

test('the masked preview label does not change the names of clean or installed rows', () => {
  assert.equal(skillPreviewTitle('#2', true), 'Unavailable #2')
  assert.equal(skillPreviewTitle('existing', true), 'existing')
  assert.equal(skillPreviewTitle('clean', false), 'clean')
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
