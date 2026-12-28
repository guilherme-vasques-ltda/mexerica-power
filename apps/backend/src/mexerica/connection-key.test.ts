import { expect, test } from 'bun:test'

import { connectionKey } from './connection-key'

test('a renamed profile retains its identity within one provider and member', () => {
  const row = { providerUserId: '1', login: 'old' }
  const key = connectionKey('a', 'github', row)

  expect(connectionKey('a', 'github', { ...row, login: 'new' })).toBe(key)
  expect(connectionKey('a', 'github', { ...row, providerUserId: '2' })).not.toBe(key)
  expect(connectionKey('b', 'github', row)).not.toBe(key)
  expect(connectionKey('a', 'linear', row)).not.toBe(key)
})

test('only a verified Composio login identifies a reconnected account', () => {
  const key = (id: string, login: string) =>
    connectionKey('a', 'gmail', { providerUserId: id, composioAccountId: id, login })

  expect(key('1', 'me@example.com')).toBe(key('2', 'me@example.com'))
  for (const login of ['', 'Google account', 'Microsoft account'])
    expect(key('1', login)).not.toBe(key('2', login))
})
