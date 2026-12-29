import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  parsePastedSkillRequest,
  requestedSkill,
} from '../../mexerica/team-skills/pastedSkillRequest.ts'

import {
  initialInstallSelection,
  installableNames,
  MAX_INSTALL_NAMES,
  previewSourceLabel,
} from './githubSkillInstall.ts'

import type { GithubSkillPreview } from '../../../shared/types/plan-types.ts'

const candidate = (name: string, problem: string | null) => ({
  name,
  ambiguous: false,
  description: null,
  path: `skills/${name}`,
  fileCount: 1,
  totalBytes: 10,
  skipped: [],
  problem: problem ? { code: problem, message: problem } : null,
})
const preview: GithubSkillPreview = {
  repo: 'o/r',
  ref: 'main',
  subpath: 'skills',
  commitSha: 'abcdef1234567890abcdef1234567890abcdef12',
  skills: [candidate('pdf', null), candidate('leaky', 'secret'), candidate('docx', null)],
  truncated: false,
}

test('preselects only skills without a problem', () => {
  assert.deepEqual(installableNames(preview), ['pdf', 'docx'])
})

test('preselects no more than one install accepts', () => {
  const many = Array.from({ length: 80 }, (_, i) => candidate(`s${String(i)}`, null))

  assert.equal(installableNames({ ...preview, skills: many }).length, MAX_INSTALL_NAMES)
})

test('labels the resolved source with its short commit', () => {
  assert.equal(previewSourceLabel(preview), 'o/r/skills @ main (abcdef1)')
  assert.equal(previewSourceLabel({ ...preview, ref: null, subpath: null }), 'o/r (abcdef1)')
})

test('extracts the source and exactly one skill selector from pasted text', () => {
  assert.deepEqual(parsePastedSkillRequest(' npx skills add example/methods --skill notes '), {
    source: 'example/methods',
    name: 'notes',
  })
  assert.deepEqual(
    parsePastedSkillRequest(
      'npx skills add https://github.com/example/methods/tree/main --skill notes',
    ),
    {
      source: 'https://github.com/example/methods/tree/main',
      name: 'notes',
    },
  )
  assert.deepEqual(parsePastedSkillRequest('example/methods#main'), {
    source: 'example/methods#main',
    name: null,
  })
})

test('passes an ordinary GitHub repository owned by npx through unchanged', () => {
  assert.deepEqual(parsePastedSkillRequest('npx/repo'), { source: 'npx/repo', name: null })
})

test('rejects additional instructions, flags, skills and unsupported sources in a command', () => {
  for (const value of [
    'npx skills add example/methods',
    'npx skills add example/methods --skill notes --yes',
    'npx skills add example/methods --skill notes --skill pdf',
    'npx skills add example/methods --skill notes; echo extra',
    'npx skills add example/methods\n--skill notes',
    'npx skills add https://sample.invalid/a/b --skill notes',
    'npx skills add example/methods --skill "notes"',
  ])
    assert.equal(parsePastedSkillRequest(value), null)
})

test('only a known, exact and installable match is ready', () => {
  assert.equal(requestedSkill(preview, 'docx'), 'ready')
  assert.equal(requestedSkill(preview, 'DOCX'), 'missing')
  assert.equal(requestedSkill(preview, 'leaky'), 'unavailable')
  assert.equal(requestedSkill({ ...preview, truncated: true }, 'docx'), 'ambiguous')
  assert.equal(
    requestedSkill(
      {
        ...preview,
        skills: [{ ...candidate('docx', null), ambiguous: true }],
      },
      'docx',
    ),
    'ambiguous',
  )
  assert.equal(
    requestedSkill(
      {
        ...preview,
        skills: [candidate('docx', null), candidate('docx', null)],
      },
      'docx',
    ),
    'ambiguous',
  )
  assert.equal(
    requestedSkill(
      {
        ...preview,
        skills: [{ ...candidate('docx', null), ambiguous: undefined }],
      },
      'docx',
    ),
    'ambiguous',
  )
  assert.equal(
    requestedSkill(
      {
        ...preview,
        skills: [candidate('docx', 'exists')],
      },
      'docx',
    ),
    'unavailable',
  )
})

test('three available skills are listed while the pasted selection enables only one', () => {
  const all = { ...preview, skills: ['pdf', 'notes', 'docx'].map((name) => candidate(name, null)) }

  assert.deepEqual(initialInstallSelection(all, 'notes'), ['notes'])
  assert.deepEqual(initialInstallSelection(all, null), ['pdf', 'notes', 'docx'])
  assert.deepEqual(initialInstallSelection({ ...all, truncated: true }, 'notes'), [])
})
