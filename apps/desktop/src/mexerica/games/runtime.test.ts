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

test('fixed maps preserve the route on timer edits while older games keep the old placement', () => {
  const level = { ...games[0].levels[0], target: 8, seconds: 10 }
  const before = { ...games[0], levels: [level] }

  delete before.layout
  const after = { ...before, levels: [{ ...level, seconds: 20 }] }

  assert.notDeepEqual(createGame(before).state.gems, createGame(after).state.gems)
  assert.deepEqual(
    createGame({ ...before, layout: 'fixed' }).state.gems,
    createGame({ ...after, layout: 'fixed' }).state.gems,
  )
})

test('an authored route starts and delivers at its own dock, keeping the next stage independent', () => {
  const dock: Level = {
    ...games[0].levels[1],
    home: [100, 160],
    points: [[250, 160]],
    enemies: 0,
    gravity: 0,
    target: 1,
  }
  const game = { ...games[0], levels: [dock, games[0].levels[0]] }
  const { state, step, activate } = createGame(game)

  assert.deepEqual(state.home, { x: 100, y: 160 })
  assert.deepEqual(state.gems, [{ x: 250, y: 160 }])
  assert.equal(state.player.x, 100)
  state.phase = 'playing'
  activate()
  activate()
  assert.equal(state.powers, 1)
  step(0.6, { target: state.gems[0] })
  assert.equal(state.moved, true)
  assert.equal(state.cargo, true)
  step(0.85, { target: { x: 360, y: 296 } })
  assert.equal(state.cargo, true)
  step(1.2, { target: state.home })
  assert.equal(state.index, 1)
  assert.equal(state.phase, 'ready')
  assert.deepEqual(state.home, { x: 360, y: 296 })
  assert.equal(state.powers, 0)
  assert.equal(state.moved, false)
})

test('measure steering separately from drift and keep the source map after using magnet', () => {
  const level: Level = {
    ...games[0].levels[0],
    target: 1,
    points: [[470, 296]],
    power: 'magnet',
    enemies: 0,
    gravity: 2,
  }
  const { state, activate, step } = createGame({ ...games[0], levels: [level] })

  state.phase = 'playing'
  step(0.25)
  assert.ok(state.player.y > 296)
  activate()
  step(0.75)
  assert.equal(state.phase, 'win')
  assert.equal(state.moved, false)
  assert.equal(state.powers, 1)
  assert.deepEqual(level.points, [[470, 296]])
})

test('count actual hits, including the final one, and ignore contacts during immunity', () => {
  const { state, step } = session({ goal: 'survive', enemies: 2, ai: 'hunt' })

  for (const enemy of state.enemies) Object.assign(enemy, state.home)
  step(0.1)
  assert.equal(state.hits, 1)
  step(10)
  assert.equal(state.phase, 'lose')
  assert.equal(state.hits, games[0].lives)
})

test('a custom starting dock allows two seconds to leave before losing a life', () => {
  const level: Level = {
    ...games[0].levels[0],
    goal: 'survive',
    ai: 'hunt',
    gravity: 0,
    home: [610, 316],
  }
  const { state, step } = createGame({ ...games[0], levels: [level] })

  state.phase = 'playing'
  for (const enemy of state.enemies) Object.assign(enemy, state.home)
  step(1.95)
  assert.equal(state.hits, 0)
  step(0.1)
  assert.equal(state.hits, 1)
})
