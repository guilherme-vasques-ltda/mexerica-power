import { expect, test } from 'bun:test'

import { adoptAnnouncedAccess } from './adopt'

const preferences = { avoidBrowsers: false, askEachApp: false, phoneResume: true }

function recorder() {
  const calls: unknown[][] = []

  return {
    calls,
    update: async (...args: unknown[]) => {
      calls.push(args)
    },
  }
}

test('a new Desktop that announces the freer switches has its access noted', async () => {
  const { calls, update } = recorder()

  await adoptAnnouncedAccess(
    'owner',
    'd1',
    {
      computerAccess: { screen: true, apps: true, terminal: true },
      computerPreferences: preferences,
    },
    update,
  )

  expect(calls).toEqual([['owner', 'd1', { screen: true, apps: true, terminal: true }]])
})

test('an app from before the freer switches (the CLI, an old Desktop) is left as it is', async () => {
  const { calls, update } = recorder()

  await adoptAnnouncedAccess('owner', 'd1', { computerAccess: { screen: true } }, update)
  await adoptAnnouncedAccess('owner', 'd1', { computerPreferences: preferences }, update)

  expect(calls).toEqual([])
})

test('a computer with every switch off adds nothing to note', async () => {
  const { calls, update } = recorder()

  await adoptAnnouncedAccess(
    'owner',
    'd1',
    { computerAccess: { screen: false, apps: false }, computerPreferences: preferences },
    update,
  )

  expect(calls).toEqual([])
})
