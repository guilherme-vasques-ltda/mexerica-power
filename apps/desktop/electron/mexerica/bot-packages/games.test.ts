import assert from 'node:assert/strict'
import { test } from 'node:test'

import { strFromU8, unzipSync } from 'fflate'

import { farol } from '../../../src/mexerica/games/examples.ts'
import { isGame, parseProposal, revise } from '../../../src/mexerica/games/project.ts'
import { createGame } from '../../../src/mexerica/games/simulation.js'

import { botPackageBundle } from './bundle.ts'
import { listBotPackages } from './catalog.ts'
import { packageFiles } from './pack.ts'

import type { Game } from '../../../src/mexerica/games/project.ts'

const id = 'mexerica-games'
const bundle = botPackageBundle(id)

if (!bundle) throw new Error('Missing Games package')
const files = unzipSync(bundle)

function read(path: string) {
  const file = files[path]

  assert.ok(file, path)

  return strFromU8(file)
}

const examples = (skill: string) =>
  [...read(`skills/${skill}/SKILL.md`).matchAll(/```mexerica-games\n([\s\S]+?)\n```/gu)].map(
    (match) => parseProposal(match[1] ?? ''),
  )

function demo() {
  const proposals = examples('criacao')

  assert.equal(proposals.length, 1)
  const [game] = proposals

  assert.ok(isGame(game))

  return game
}

test('Games 1.1 ships current skills and commands without requiring media services', () => {
  const card = listBotPackages().find((entry) => entry.id === id)
  const principle = 'Quando achar que o trabalho está pronto, trate-o como um primeiro rascunho.'

  assert.ok(card)
  assert.equal(card.version, '1.1.0')
  assert.ok(card.instructions.includes(principle))
  assert.deepEqual(card.requirements, [])
  assert.deepEqual(
    card.commands.map(({ key }) => key),
    [
      'jogo',
      'demo',
      'roteiro',
      'recursos',
      'ajustar',
      'testar',
      'criticar',
      'exportar',
      'diretor',
      'equipe',
      'revisor',
    ],
  )
  assert.deepEqual(Object.keys(files).sort(), [
    'manifest.json',
    ...card.skills.map(({ key }) => `skills/${key}/SKILL.md`).sort(),
  ])
  for (const [path, source] of Object.entries(packageFiles(id))) assert.equal(read(path), source)
  const manifest = JSON.parse(read('manifest.json'))

  for (const command of manifest.bots[0].commands) assert.ok(command.prompt.includes(principle))
})

test('Farol de Sal has three authored delivery routes and isolated, applicable edits', () => {
  const game = demo()

  assert.equal(game.title, 'Farol de Sal')
  assert.deepEqual(game, farol)
  assert.equal(game.layout, 'fixed')
  assert.ok(game.story?.hero && game.story.opening && game.story.ending)
  assert.equal(game.levels.length, 3)
  for (const level of game.levels) {
    assert.equal(level.goal, 'deliver')
    assert.ok(level.beat && level.home && Math.abs(level.home[0] - 360) > 180)
    assert.equal(level.points?.length, level.target)
  }
  assert.equal(game.levels[2].ai, 'hunt')
  assert.deepEqual(
    game.levels.map((l) => l.item),
    ['key', 'battery', 'flare'],
  )
  const [controls, time, home] = examples('revisao')

  assert.ok(controls && time && home)
  assert.deepEqual(revise(game, controls), { ...game, controls: 'wasd' })
  const longer = revise(game, time)

  assert.ok(longer)
  assert.deepEqual(longer, {
    ...game,
    levels: [game.levels[0], { ...game.levels[1], seconds: 34 }, game.levels[2]],
  })
  assert.deepEqual(createGame(longer, 1).state.gems, createGame(game, 1).state.gems)
  assert.deepEqual(revise(game, home), {
    ...game,
    levels: [{ ...game.levels[0], home: [124, 296] }, ...game.levels.slice(1)],
  })
})

function play(game: Game, start: number, nearest: boolean) {
  const { state, step, activate } = createGame(game, start)
  const budget = game.levels.reduce((sum, level) => sum + level.seconds, 0) * 60

  for (let frame = 0; frame < budget; frame++) {
    if (state.phase === 'ready') state.phase = 'playing'
    if (state.phase !== 'playing') break
    const distance = (point: { x: number; y: number }) =>
      Math.hypot(point.x - state.home.x, point.y - state.home.y)
    const order = nearest ? [...state.gems].sort((a, b) => distance(a) - distance(b)) : state.gems

    activate()
    step(1 / 60, { target: state.cargo ? state.home : order[0] })
  }

  return state
}

test('the campaign is winnable and route choice affects the final pursuit', () => {
  const game = demo()
  const run = play(game, 0, false)

  assert.equal(run.index, 2)
  assert.equal(run.phase, 'win')
  assert.ok(run.lives > 0)
  const last = play(game, 2, false)

  assert.equal(last.phase, 'win')
  assert.ok(play(game, 2, true).lives < last.lives)
  const harder = structuredClone(game)

  harder.levels[2].target = 6
  harder.levels[2].points?.push([594, 164], [346, 452])
  assert.equal(play(harder, 2, true).phase, 'lose')
})

test('no act completes by waiting, holding a direction or repeatedly using a stationary magnet', () => {
  const game = demo()

  for (const [index, level] of game.levels.entries()) {
    for (const [x, y] of [
      [0, 0],
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const { state, step } = createGame(game, index)

      state.phase = 'playing'
      step(level.seconds + 1, { x, y })
      assert.equal(state.phase, 'lose')
    }
    const variant = demo()

    variant.levels[index].power = 'magnet'
    const { state, step, activate } = createGame(variant, index)

    state.phase = 'playing'
    for (let second = 0; second <= level.seconds; second++) {
      activate()
      step(1)
    }
    assert.equal(state.phase, 'lose')
  }
})

test('the director asks for a separate reviewer and identifies missing delegation', () => {
  const direction = read('skills/direcao/SKILL.md')
  const critique = read('skills/critica/SKILL.md')

  for (const tool of ['create_thread', 'list_tasks', 'report_task'])
    assert.ok(direction.includes(tool))
  assert.match(direction, /Nunca reutilize um autor/u)
  assert.match(critique, /autocrítica/u)
  assert.match(critique, /simulatedShortcuts/u)
})
