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

test('handoff preview contains the exact stored title and prompt, without private metadata', async () => {
  const { card } = await import('./proposal-store')
  const action = {
    kind: 'handoff' as const,
    botId: 'bot',
    title: 'Title',
    prompt: 'Line one\nLine two',
  }
  const preview = card({
    _id: 'p',
    teamId: 'team',
    userId: 'owner',
    originSessionId: 'origin',
    locale: 'en',
    action,
    name: 'Agenda',
    newBotId: 'private',
    createdAt: new Date(0),
    expiresAt: new Date(1),
    stopPoints: ['private-stop'],
  })

  expect(preview.role).toBe(`${action.title}\n\n${action.prompt}`)
  expect(JSON.stringify(preview)).not.toContain('private')
})
