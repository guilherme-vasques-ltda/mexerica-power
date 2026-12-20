import assert from 'node:assert/strict'
import test from 'node:test'

import {
  compactCount,
  namedCategories,
  parseDiscoverCapabilities,
  parseDiscoverPreview,
  parseDiscoverSkills,
} from './contract.ts'

const SHA = 'a'.repeat(40)

test('Discover shows only when the server announces it', () => {
  assert.deepEqual(parseDiscoverCapabilities({ skillsDiscover: 1, categories: ['popular', 2] }), [
    'popular',
  ])
  assert.equal(parseDiscoverCapabilities({}), null)
  assert.equal(parseDiscoverCapabilities(null), null)
})

test('reads skills and drops entries this app cannot read', () => {
  const skills = parseDiscoverSkills({
    skills: [
      {
        id: 'acme/skills/pdf',
        name: 'pdf',
        repo: 'acme/skills',
        installs: 1234.7,
        stars: 42,
        description: 'PDFs',
        url: 'https://skills.sh/acme/skills/pdf',
      },
      { id: 'acme/skills/x', repo: 'acme/skills', installs: -1, url: 'http://skills.example/x' },
      { name: 'no id' },
    ],
  })

  assert.equal(skills.length, 2)
  assert.deepEqual(skills[0], {
    id: 'acme/skills/pdf',
    name: 'pdf',
    repo: 'acme/skills',
    installs: 1234,
    stars: 42,
    description: 'PDFs',
    url: 'https://skills.sh/acme/skills/pdf',
  })
  assert.equal(skills[1]?.installs, 0)
  assert.equal(skills[1]?.stars, null)
  assert.equal(skills[1]?.url, '')
  assert.deepEqual(parseDiscoverSkills({ skills: 'no' }), [])
})

test('a preview is trusted only with its repository, source, full commit and skill', () => {
  const answer = {
    repo: 'acme/skills',
    commitSha: SHA,
    source: 'acme/skills/skills/pdf',
    skill: { name: 'pdf', description: null, fileCount: 3, totalBytes: 900, problem: null },
    files: ['SKILL.md', 'run.sh'],
    executables: ['run.sh'],
    license: 'MIT License',
  }

  assert.deepEqual(parseDiscoverPreview(answer)?.executables, ['run.sh'])
  assert.equal(parseDiscoverPreview({ ...answer, commitSha: 'main' }), null)
  assert.equal(parseDiscoverPreview({ ...answer, skill: null }), null)
  assert.deepEqual(
    parseDiscoverPreview({ ...answer, skill: { ...answer.skill, problem: { code: 'exists' } } })
      ?.skill.problem,
    { code: 'exists', message: '' },
  )
})

test('only categories this app can name are shown', () => {
  assert.deepEqual(namedCategories(['popular', 'someday', 'data']), ['popular', 'data'])
})

test('counts read short on the cards', () => {
  assert.equal(compactCount(999), '999')
  assert.equal(compactCount(1234), '1.2k')
  assert.equal(compactCount(68_600), '69k')
  assert.equal(compactCount(2_500_000), '2.5M')
})
