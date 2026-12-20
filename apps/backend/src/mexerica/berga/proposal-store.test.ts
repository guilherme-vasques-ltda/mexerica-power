import { expect, test } from 'bun:test'

import { sanitizeAction } from './proposal-store'

test('a Bot proposal without avatar or summary carries neither key, so it stores and compares equal', () => {
  const action = sanitizeAction({
    kind: 'bot',
    name: 'Inbox',
    role: 'Sort mail',
    avatar: undefined,
    summary: undefined,
  })

  expect(Object.keys(action).sort((a, b) => a.localeCompare(b))).toEqual(['kind', 'name', 'role'])
  expect(JSON.stringify(JSON.parse(JSON.stringify(action)))).toBe(JSON.stringify(action))
})

test('an invalid avatar is dropped and a summary is kept', () => {
  expect(
    sanitizeAction({ kind: 'bot', name: 'A', role: 'B', avatar: 'nope', summary: 'S' }),
  ).toEqual({ kind: 'bot', name: 'A', role: 'B', summary: 'S' })
})
