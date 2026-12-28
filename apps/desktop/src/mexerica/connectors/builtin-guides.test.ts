import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { test } from 'node:test'

import { builtinGuideOf, builtinGuides } from './builtin-guides.ts'

test('every Skill a connector page names ships with the server', () => {
  for (const [connector, skill] of builtinGuides) {
    const file = new URL(
      `../../../../backend/src/lib/agent/builtin-skills/skills/${skill}/SKILL.md`,
      import.meta.url,
    )

    assert.ok(existsSync(file), `${connector} names ${skill}`)
  }
})

test('a connector with no confirmed Skill names none', () => {
  assert.equal(builtinGuideOf('whatsapp'), null)
  assert.equal(builtinGuideOf('constructor'), null)
  assert.equal(builtinGuideOf(undefined), null)
})
