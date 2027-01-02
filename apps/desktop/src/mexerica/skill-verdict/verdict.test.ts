import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  acceptedNames,
  canInstall,
  parseSkillNotes,
  safetyNotes,
  verdictOf,
} from '../../../shared/mexerica/skill-verdict.ts'
import { installableNames } from '../../views/skills/githubSkillInstall.ts'

import { skillLoads } from './loads.ts'

const note = { code: 'stays_active', path: 'SKILL.md' }
const review = (reason: string) => ({ code: 'scan_review', message: '', reason })
const clean = { name: 'clean', problem: null, notes: [] }
const warned = { name: 'warned', problem: null, notes: [note] }
const runs = { name: 'runs', problem: review('remote_execution'), askable: true, notes: [note] }
const worse = { name: 'worse', problem: review('permission_override'), notes: [] }
const taken = { name: 'taken', problem: { code: 'exists', message: '' }, notes: [] }
const fromOldServer = { name: 'old', problem: null }

test('the verdict says what the check knows, and nothing when it knows nothing', () => {
  assert.deepEqual([clean, warned, runs, worse, taken, fromOldServer].map(verdictOf), [
    'ok',
    'attention',
    'attention',
    'refused',
    null,
    null,
  ])
  assert.deepEqual([clean, warned, runs, worse, taken, fromOldServer].map(canInstall), [
    true,
    true,
    true,
    false,
    false,
    true,
  ])
})

test('only the chosen skills with an askable problem are sent as accepted', () => {
  assert.deepEqual(acceptedNames([clean, runs, worse], ['clean', 'runs', 'worse']), ['runs'])
  assert.deepEqual(acceptedNames([clean, runs], ['clean']), [])
})

test('among several skills, one that asks for attention is not picked for the person', () => {
  const rest = { description: null, path: '', fileCount: 1, totalBytes: 1, skipped: [] }
  const preview = { repo: 'o/r', ref: null, subpath: null, commitSha: 'a', truncated: false }
  const names = (...skills: (typeof clean | typeof runs)[]) =>
    installableNames({ ...preview, skills: skills.map((skill) => ({ ...rest, ...skill })) })

  assert.deepEqual(names(clean, warned, runs, worse), ['clean'])
  assert.deepEqual(names(runs), ['runs'])
})

test('reads notes from the server and from an upload, leaving out what is not about safety', () => {
  assert.equal(parseSkillNotes(undefined), undefined)
  assert.deepEqual(parseSkillNotes([{ ...note, line: 3, text: 'x', more: 1 }, null, { code: 1 }]), [
    { ...note, line: 3, text: 'x' },
  ])
  assert.deepEqual(safetyNotes(['stays_active', 'description_too_long']), [note])
})

test('lists only the AIs the person has and whose rules are known', () => {
  assert.deepEqual(skillLoads('a'.repeat(65), ['codex', 'claude-code', 'grok']), [
    { provider: 'claude-code', loads: true },
    { provider: 'codex', loads: false },
  ])
  assert.equal(skillLoads('a'.repeat(64), ['codex'])[0]?.loads, true)
})
