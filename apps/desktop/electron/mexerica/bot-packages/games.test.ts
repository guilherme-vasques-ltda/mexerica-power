import assert from 'node:assert/strict'
import { test } from 'node:test'

import { strFromU8, unzipSync } from 'fflate'

import { isGame, parseProposal, revise } from '../../../src/mexerica/games/project.ts'

import { botPackageBundle, listBotPackages } from './catalog.ts'

test('Games ships a playable demo and isolated edits in the format read by the studio', () => {
  const id = 'mexerica-games'
  const card = listBotPackages().find((entry) => entry.id === id)!

  assert.deepEqual(card.requirements, [])
  assert.deepEqual(
    card.commands.map(({ key }) => key),
    ['jogo', 'demo', 'ajustar', 'testar', 'exportar'],
  )
  const files = unzipSync(botPackageBundle(id)!)

  assert.deepEqual(Object.keys(files).sort(), [
    'manifest.json',
    ...card.skills.map(({ key }) => `skills/${key}/SKILL.md`).sort(),
  ])
  const examples = (skill: string) =>
    [
      ...strFromU8(files[`skills/${skill}/SKILL.md`]!).matchAll(
        /```mexerica-games\n([\s\S]+?)\n```/gu,
      ),
    ].map((match) => parseProposal(match[1]!))
  const [game] = examples('criacao')

  assert.ok(isGame(game))
  assert.equal(game.title, 'Farol de Sal')
  assert.deepEqual(
    game.levels.map(({ goal }) => goal),
    ['collect', 'deliver', 'survive'],
  )
  const [speed, time] = examples('revisao')

  assert.ok(speed && time)
  assert.deepEqual(revise(game, speed), { ...game, speed: 3 })
  assert.deepEqual(revise(game, time), {
    ...game,
    levels: [game.levels[0], { ...game.levels[1], seconds: 34 }, game.levels[2]],
  })
})
