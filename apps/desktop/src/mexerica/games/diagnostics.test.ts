import assert from 'node:assert/strict'
import { test } from 'node:test'

import { inspectGame, inspectGameAsync } from './diagnostics.ts'
import { games } from './examples.ts'

import type { Game } from './project.ts'

test('one magnet activation wins the original opening but not the frozen variant', () => {
  const game = structuredClone(games[0])

  game.levels[0].power = 'magnet'
  const before = structuredClone(game)

  assert.deepEqual(inspectGame(game), [
    { level: 1, idle: false, oneDirection: false, magnet: true },
  ])
  assert.deepEqual(game, before)
})

test('catches a stationary win before the last level, then stops flagging a pursuing pack', () => {
  const game = structuredClone(games[1])

  game.levels[0].ai = 'bounce'
  game.levels[0].wrap = true
  assert.deepEqual(inspectGame(game), [{ level: 1, idle: true, oneDirection: true, magnet: false }])
})

test('the third level keeps its original enemy formation and reports a held input independently of idle', async () => {
  const game: Game = {
    ...games[0],
    levels: [
      ...games[0].levels,
      {
        goal: 'survive',
        target: 1,
        seconds: 14,
        enemies: 2,
        ai: 'hunt',
        gravity: 2,
        wrap: true,
        power: 'freeze',
      },
    ],
  }
  const expected = [{ level: 3, idle: false, oneDirection: true, magnet: false }]

  assert.deepEqual(inspectGame(game), expected)
  assert.deepEqual(await inspectGameAsync(game), expected)
  Object.assign(game.levels[2], { enemies: 3, wrap: false })
  assert.deepEqual(inspectGame(game), [])
})

test('the revised examples have no automatic wins along the sampled routes', () => {
  for (const game of games) assert.deepEqual(inspectGame(game), [])
})

test('cancelled inspections never return findings from a previous project', async () => {
  const game = structuredClone(games[1])

  game.levels[0].enemies = 0
  delete game.levels[0].power
  const controller = new AbortController()

  controller.abort()
  assert.deepEqual(await inspectGameAsync(game, controller.signal), [])
})
