import { expect, test } from 'bun:test'

import { taskEditsAlone } from './task-edit'

const turn = { teamId: 'team', userId: 'owner', sessionId: 'chat', turnKey: 'turn' }

function deps(ctx: object = {}, { suspect = false, outside = false } = {}) {
  return {
    context: () => Promise.resolve({ ...turn, actionUndo: true, ...ctx }),
    suspect: () => Promise.resolve(suspect),
    outside: () => Promise.resolve(outside),
  } as never
}

test('an edit runs without a card only while nothing from outside was read in this turn', async () => {
  expect(await taskEditsAlone(turn, deps())).toBe(true)
  expect(await taskEditsAlone(turn, deps({}, { outside: true }))).toBe(false)
  expect(await taskEditsAlone(turn, deps({}, { suspect: true }))).toBe(false)
  expect(await taskEditsAlone(turn, deps({ turnKey: 'newer' }))).toBe(false)
  expect(await taskEditsAlone(turn, deps({ actionUndo: undefined }))).toBe(false)
  expect(
    await taskEditsAlone(turn, { context: () => Promise.reject(new Error('down')) } as never),
  ).toBe(false)
})
