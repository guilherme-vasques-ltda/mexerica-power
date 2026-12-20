import { existsSync } from 'node:fs'

import { afterEach, expect, test } from 'bun:test'

import { hiddenSkills } from './hidden-skills'

const SKILLS = new URL('../agent/builtin-skills/skills/', import.meta.url)
const savedLinearFlag = process.env.MEXERICA_LINEAR

afterEach(() => {
  if (savedLinearFlag === undefined) delete process.env.MEXERICA_LINEAR
  else process.env.MEXERICA_LINEAR = savedLinearFlag
})

test('a provider skill is listed only once the conversation selects its provider', () => {
  const none = hiddenSkills([])

  expect(none).toContain('aws')
  expect(none).toContain('google-workspace')
  // Not tied to one credential: always listed.
  expect(none).not.toContain('github')
  expect(none).not.toContain('kubectl')

  const some = hiddenSkills([
    { provider: 'aws', id: 'role' },
    { provider: 'personal', id: 'gmail' },
  ])

  expect(some).not.toContain('aws')
  expect(some).not.toContain('aws-ec2-ssh')
  expect(some).not.toContain('google-workspace')
  expect(some).toContain('gcloud')
})

// A renamed skill would otherwise stay listed for everyone without anyone noticing.
test('every hidden skill is a built-in skill', () => {
  for (const skill of hiddenSkills([]))
    expect(existsSync(new URL(`${skill}/SKILL.md`, SKILLS))).toBe(true)
})

test('hides the legacy linear skill while native Linear is on and lists it when off', () => {
  const selected = [{ provider: 'personal' as const, id: 'linear' }]

  delete process.env.MEXERICA_LINEAR
  expect(hiddenSkills(selected)).toContain('linear')
  process.env.MEXERICA_LINEAR = 'off'
  expect(hiddenSkills(selected)).not.toContain('linear')
  expect(hiddenSkills([])).toContain('linear')
})
