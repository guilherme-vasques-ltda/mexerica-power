import assert from 'node:assert/strict'
import { test } from 'node:test'

import { games } from './examples.ts'
import { createGame } from './simulation.js'

import type { Level } from './project.ts'

function session(rules: Partial<Level> = {}) {
  const stage = { ...games[0].levels[0], seconds: 10, enemies: 0, gravity: 0, ...rules }
  const result = createGame({ ...games[0], levels: [stage] })

  result.state.phase = 'playing'

  return result
}

for (const game of games) {
  test(`${game.title}: a player can beat every stage with drag input and the power button`, () => {
    const { state, step, activate } = createGame(game)
    const budget = game.levels.reduce((total, level) => total + level.seconds, 0) * 60

    for (let frame = 0; frame < budget; frame++) {
      if (state.phase === 'ready') state.phase = 'playing'
      if (state.phase !== 'playing') break
      activate()
      const angle = state.elapsed * 0.7
      let target = state.cargo ? state.home : state.gems[0]

      if (state.level.goal === 'survive') {
        target = {
          x: state.home.x + 260 * Math.cos(angle),
          y: state.home.y + 165 * Math.sin(angle),
        }
      }
      step(1 / 60, { target })
    }

    assert.equal(state.index, game.levels.length - 1)
    assert.equal(state.phase, 'win')
    assert.ok(state.lives > 0)
  })
}

test('a single level test keeps the original layout', () => {
  const game = games[0]
  const full = createGame(game)
  const isolated = createGame(game, 1)

  full.state.phase = 'playing'
  for (let i = 0; i < 600 && full.state.index === 0; i++)
    full.step(1 / 60, { target: full.state.gems[0] })

  assert.equal(full.state.phase, 'ready')
  assert.deepEqual(isolated.state.gems, full.state.gems)
  assert.deepEqual(isolated.state.enemies, full.state.enemies)
})

test('delivery requires returning home before scoring', () => {
  const { state, step } = session({ goal: 'deliver', target: 1 })

  step(0.6, { target: state.gems[0] })
  assert.equal(state.cargo, true)
  assert.equal(state.score, 0)
  step(0.6, { target: state.home })
  assert.equal(state.score, 1)
  assert.equal(state.phase, 'win')
})

test('pause stops the timer. Only survival awards victory on timeout', () => {
  for (const goal of ['collect', 'deliver', 'survive'] as const) {
    const { state, step } = session({ goal })

    state.phase = 'paused'
    step(12)
    assert.equal(state.elapsed, 0)
    state.phase = 'playing'
    step(10)
    assert.equal(state.phase, goal === 'survive' ? 'win' : 'lose')
  }
})

test('a pursuing swarm consumes lives with a grace period, and the shield delays a hit', () => {
  const { state, step, activate } = session({
    ai: 'hunt',
    enemies: 8,
    seconds: 30,
    power: 'shield',
  })

  for (const enemy of state.enemies) Object.assign(enemy, state.home)
  activate()
  step(1.9)
  assert.equal(state.lives, games[0].lives)
  step(0.2)
  assert.equal(state.lives, games[0].lives - 1)
  step(20)
  assert.equal(state.phase, 'lose')
  assert.equal(state.lives, 0)
})

test('freeze suspends patrols and cannot be retriggered during cooldown', () => {
  const { state, step, activate } = session({ enemies: 1, ai: 'patrol', power: 'freeze' })
  const before = structuredClone(state.enemies)

  activate()
  step(1.9)
  activate()
  assert.deepEqual(state.enemies, before)
  step(0.3)
  assert.notDeepEqual(state.enemies, before)
  step(4)
  activate()
  assert.equal(state.cooldown, 6)
})

test('magnet pulls a nearby gem in reach without moving the hero', () => {
  const { state, step, activate } = session({ target: 1, power: 'magnet' })

  activate()
  step(0.5)
  assert.equal(state.player.x, state.home.x)
  assert.equal(state.player.y, state.home.y)
  assert.equal(state.phase, 'win')
})

test('gravity and wrapping change a keyboard route', () => {
  const bounded = session()
  const wrapped = session({ gravity: -3, wrap: true })

  bounded.step(1.4, { x: 1, y: 0 })
  wrapped.step(1.4, { x: 1, y: 0 })
  assert.ok(wrapped.state.player.x < wrapped.state.home.x)
  assert.ok(bounded.state.player.x > bounded.state.home.x)
  assert.ok(wrapped.state.player.y < bounded.state.player.y)
})
