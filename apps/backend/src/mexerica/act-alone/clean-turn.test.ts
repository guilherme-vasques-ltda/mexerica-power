import { expect, test } from 'bun:test'

import { cleanTurn } from './clean-turn'

const turn = { teamId: 'team', userId: 'owner', sessionId: 'chat', turnKey: 'turn' }

function deps(ctx: object = {}, { suspect = false, outside = false } = {}) {
  return {
    context: () => Promise.resolve({ ...turn, actionUndo: true, ...ctx }),
    suspect: () => Promise.resolve(suspect),
    outside: () => Promise.resolve(outside),
  } as never
}

test('a turn is clean only while nothing from outside was read in it', async () => {
  expect(await cleanTurn(turn, deps())).toBe(true)
  expect(await cleanTurn(turn, deps({}, { outside: true }))).toBe(false)
  expect(await cleanTurn(turn, deps({}, { suspect: true }))).toBe(false)
  expect(await cleanTurn(turn, deps({ turnKey: 'newer' }))).toBe(false)
  expect(await cleanTurn(turn, deps({ actionUndo: undefined }))).toBe(false)
  // An app from before My tasks had an undo is asked about an edit there, and only there.
  expect(await cleanTurn(turn, deps(), 'taskUndo')).toBe(false)
  expect(await cleanTurn(turn, deps({ taskUndo: true }), 'taskUndo')).toBe(true)
  expect(await cleanTurn(turn, { context: () => Promise.reject(new Error('down')) } as never)).toBe(
    false,
  )
})
