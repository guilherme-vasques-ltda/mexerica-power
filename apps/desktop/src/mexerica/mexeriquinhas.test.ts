import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

import {
  DERIVED_COUNT,
  MEXERIQUINHA_BASE,
  MEXERIQUINHA_CATEGORIES,
  MEXERIQUINHA_DEFAULTS,
  MEXERIQUINHA_ROLES,
  derivedMexeriquinha,
  isMexeriquinha,
  mexeriquinhaArt,
  mexeriquinhaNeedsNotice,
  mexeriquinhaRole,
  mexeriquinhaUrl,
} from './mexeriquinhas.ts'

test('the catalog brings 119 roles in 12 categories', () => {
  assert.equal(MEXERIQUINHA_ROLES.length, 119)
  assert.equal(MEXERIQUINHA_CATEGORIES.length, 12)
  assert.equal(mexeriquinhaRole('codaba')?.name, 'Codaba')
  assert.equal(mexeriquinhaRole('base'), undefined)
  assert.equal(mexeriquinhaRole(undefined), undefined)
  assert.equal(mexeriquinhaRole('07-ada'), undefined)
})

test('a picked role wears its own art, and `base` the neutral one', () => {
  assert.equal(mexeriquinhaArt('qualquer', 'codaba'), 'developer')
  assert.equal(mexeriquinhaArt('qualquer', 'contamora'), 'financeiro')
  assert.equal(mexeriquinhaArt('qualquer', MEXERIQUINHA_BASE), 'base')
})

// Worked out by hand with FNV-1a (offset 2166136261, prime 16777619) over the first UTF-16 code
// unit of each code point of the id, modulo the first 21 defaults; the backend's derivedAvatar picks the same roles.
const SERVER_DEFAULTS: [id: string, role: string, art: string][] = [
  ['abc', 'chiperica', 'chiperica'],
  ['bot-1', 'gritamelo', 'marketing'],
  ['agent-0', 'futurango', 'ceo'],
  ['agent-2', 'pincelima', 'designer'],
  ['5f1c2e9a-7b3d-4c8e-9a1f-2d6b8e4c0a17', 'berga', 'berga'],
]

test('a Bot with no role, an old character or an unknown name wears the default its id selects', () => {
  for (const [id, role, art] of SERVER_DEFAULTS) {
    assert.equal(derivedMexeriquinha(id), role, id)
    for (const picked of [undefined, null, '', '07-ada', 'nao-existe'])
      assert.equal(mexeriquinhaArt(id, picked), art, `${id} ${String(picked)}`)
  }
})

test("appending to the defaults changes nobody's face, as on the backend", () => {
  assert.equal(DERIVED_COUNT, 21)
  assert.ok(MEXERIQUINHA_DEFAULTS.length >= DERIVED_COUNT)
  const grown = [...MEXERIQUINHA_DEFAULTS, 'codaba', 'gentileza', 'contamora']

  for (const [id, role] of SERVER_DEFAULTS) assert.equal(derivedMexeriquinha(id, grown), role, id)
  for (let index = 0; index < 200; index++) {
    const id = `bot-${String(index)}`

    assert.equal(derivedMexeriquinha(id, grown), derivedMexeriquinha(id), id)
  }
})

test('the file is the smallest that stays sharp at twice the box', () => {
  assert.match(
    mexeriquinhaUrl('developer', 'livre-1', 28),
    /\/mexerica\/mexeriquinhas\/developer\/64\/livre-1\.webp$/,
  )
  assert.match(mexeriquinhaUrl('developer', 'livre-1', 32), /\/64\/livre-1\.webp$/)
  assert.match(mexeriquinhaUrl('developer', 'erro', 36), /\/developer\/128\/erro\.webp$/)
  assert.match(mexeriquinhaUrl('developer', 'livre-1', 64), /\/128\/livre-1\.webp$/)
  assert.match(mexeriquinhaUrl('developer', 'piscar', 96), /\/developer\/256\/piscar\.webp$/)
  assert.match(mexeriquinhaUrl('developer', 'livre-1', 400), /\/256\/livre-1\.webp$/)
})

test('a stored name is a Mexeriquinha when it is a role or `base`', () => {
  assert.equal(isMexeriquinha('codaba'), true)
  assert.equal(isMexeriquinha('base'), true)
  for (const name of [undefined, null, '', '07-ada', 'https://example.com/a.png', 'nao-existe'])
    assert.equal(isMexeriquinha(name), false, String(name))
})

test('only the care roles carry the "not a professional" notice', () => {
  assert.equal(mexeriquinhaNeedsNotice('calmaca'), true)
  assert.equal(mexeriquinhaNeedsNotice('abracai'), true)
  assert.equal(mexeriquinhaNeedsNotice('codaba'), false)
  assert.equal(mexeriquinhaNeedsNotice('base'), false)
})

// The phone apps read this same fixture (apps/ios/tests/BotAvatarTests.swift, Android's AgentIdentityParityTest).
test('Desktop and the phone apps derive the same default role for each id', () => {
  const fixtures = JSON.parse(
    readFileSync(
      new URL('../../../ios/tests/fixtures/mexeriquinhas.json', import.meta.url),
      'utf8',
    ),
  ) as { id: string; role: string }[]

  for (const { id, role } of fixtures) assert.equal(derivedMexeriquinha(id), role, id)
  assert.equal(new Set(fixtures.map(({ role }) => role)).size, DERIVED_COUNT)
})
