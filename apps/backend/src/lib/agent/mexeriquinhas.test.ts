import { expect, test } from 'bun:test'

import { BOT_AVATARS, derivedAvatar, derivedUpstreamAvatar, isBotAvatar } from './bot-avatars'
import {
  MEXERIQUINHA_CHOICES,
  MEXERIQUINHA_DEFAULTS,
  MEXERIQUINHA_IDS,
  MEXERIQUINHA_ROLE_IDS,
  isMexeriquinha,
  mexeriquinhaRole,
} from './mexeriquinhas'
import catalog from './mexeriquinhas.json'

test('the ids are the 119 roles, in catalog order, and base', () => {
  expect(MEXERIQUINHA_ROLE_IDS).toHaveLength(119)
  expect(MEXERIQUINHA_IDS).toHaveLength(120)
  expect<string[]>(MEXERIQUINHA_IDS).toEqual([...catalog.roles.map((role) => role.id), 'base'])
  expect(new Set(MEXERIQUINHA_IDS).size).toBe(120)
})

test('the defaults are 21 roles of the catalog', () => {
  expect(MEXERIQUINHA_DEFAULTS).toEqual(catalog.defaults)
  expect(MEXERIQUINHA_DEFAULTS).toHaveLength(21)
  for (const id of MEXERIQUINHA_DEFAULTS) expect(MEXERIQUINHA_ROLE_IDS).toContain(id)
})

test('a role is found by its id, and nothing else is a role', () => {
  expect(mexeriquinhaRole('codaba')).toMatchObject({
    id: 'codaba',
    name: 'Codaba',
    en: 'Developer',
    art: 'developer',
  })
  for (const other of ['base', '07-ada', 'nao-existe', '', undefined, null])
    expect(mexeriquinhaRole(other)).toBeUndefined()
})

test('a face derived from an id is a default role, the same each time', () => {
  for (const id of ['abc', 'agent-1', 's1', '']) {
    expect(MEXERIQUINHA_DEFAULTS).toContain(derivedAvatar(id))
    expect(derivedAvatar(id)).toBe(derivedAvatar(id))
  }
})

test('the hash is FNV-1a over the id, as the clients compute it', () => {
  // FNV-1a 32-bit of 'abc' is 0x1a47e90b = 440920331, and 440920331 % 21 = 5.
  expect(derivedAvatar('abc')).toBe(MEXERIQUINHA_DEFAULTS[5]!)
})

test('derived faces spread over every default, none much more often than another', () => {
  const counts = new Map<string, number>()

  for (let i = 0; i < 2000; i++) {
    const face = derivedAvatar(`session-${String(i)}`)

    counts.set(face, (counts.get(face) ?? 0) + 1)
  }
  expect(counts.size).toBe(21)
  // About 95 each; a hash that clumps would leave some far below or above.
  for (const count of counts.values()) {
    expect(count).toBeGreaterThan(40)
    expect(count).toBeLessThan(160)
  }
})

test('the upstream face for an id is the one upstream derived: FNV-1a over the first 28', () => {
  // 440920331 % 28 = 19.
  expect(derivedUpstreamAvatar('abc')).toBe('20-son-of-man')
  const seen = new Set(
    Array.from({ length: 2000 }, (_, i) => derivedUpstreamAvatar(`session-${String(i)}`)),
  )

  expect(seen.size).toBe(28)
  expect(seen.has('29-amelia-earhart')).toBe(false)
})

test('a Mexeriquinha is a role or base, and nothing else', () => {
  for (const id of MEXERIQUINHA_IDS) expect(isMexeriquinha(id)).toBe(true)
  for (const other of [...BOT_AVATARS, 'nao-existe', 'Codaba', 'developer', '', undefined, null])
    expect(isMexeriquinha(other)).toBe(false)
})

test('a stored face is any upstream name, any role, or base', () => {
  expect(BOT_AVATARS).toHaveLength(29)
  expect(BOT_AVATARS[0]).toBe('01-vermeer-girl')
  expect(BOT_AVATARS[28]).toBe('29-amelia-earhart')
  for (const name of [...BOT_AVATARS, ...MEXERIQUINHA_IDS]) expect(isBotAvatar(name)).toBe(true)
  for (const name of ['nao-existe', 'Codaba', '', 'developer', '99-custom'])
    expect(isBotAvatar(name)).toBe(false)
})

test('the choices name each role with its English text, in catalog order', () => {
  expect(MEXERIQUINHA_CHOICES.startsWith('berga (Orchestrator), pomarca (CEO), ')).toBe(true)
  expect(MEXERIQUINHA_CHOICES.split(', ')).toHaveLength(119)
  for (const role of catalog.roles)
    expect(MEXERIQUINHA_CHOICES).toContain(`${role.id} (${role.en})`)
})
