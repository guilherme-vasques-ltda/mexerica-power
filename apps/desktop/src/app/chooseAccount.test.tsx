import assert from 'node:assert/strict'

import { beforeEach, mock, test } from 'bun:test'

import type { AccountSummary } from '../types'

type Deps = { switchAccount: (key: string) => Promise<string> }

let free = true
let putAway = true
const events: string[] = []

mock.module('../api', () => ({
  api: {
    authMayLeave: async () => free,
    authSwitchAccount: async (key: string) => {
      events.push(`switch ${key}`)

      return 'switched'
    },
  },
}))
mock.module('./leaveAccount', () => ({
  reloadForNextAccount: async () => {
    events.push('put away')

    return putAway
  },
}))
mock.module('./accounts', () => ({
  requestAddAccount: () => {},
  switchToAccount: ({ key }: AccountSummary, _name: unknown, deps: Deps) => deps.switchAccount(key),
}))
mock.module('../i18n', () => ({ t: (text: string) => text }))
Object.assign(globalThis, { window: { location: { reload: () => events.push('reload') } } })

const { chooseAccount } = await import('./chooseAccount')
const bia = { key: 'bia@https://example.invalid', name: 'Bia' } as AccountSummary

beforeEach(() => {
  free = true
  putAway = true
  events.length = 0
})

test('an account is not left while a window has work not saved', async () => {
  free = false
  assert.equal(await chooseAccount(bia, 'menu'), null)
  assert.deepEqual(events, [])
  free = true
  assert.equal(await chooseAccount(bia, 'menu'), 'switched')
  assert.deepEqual(events, [`switch ${bia.key}`])
})

test('from the sign-in screen the work of who was here is put away, never asked about', async () => {
  free = false
  assert.equal(await chooseAccount(bia, 'signIn'), 'switched')
  assert.deepEqual(events, [`switch ${bia.key}`, 'put away'])
  // When it could not be, the page's own refusal to reload says so.
  putAway = false
  await chooseAccount(bia, 'signIn')
  await Promise.resolve()
  assert.deepEqual(events.slice(2), [`switch ${bia.key}`, 'put away', 'reload'])
})
