import assert from 'node:assert/strict'
import { test } from 'node:test'

import { strFromU8, unzipSync } from 'fflate'

import { botPackageBundle, listBotPackages } from './catalog.ts'
import manifest from './packages/gestao-tributaria-br/manifest.json' with { type: 'json' }

const id = 'gestao-tributaria-br'
const files = unzipSync(botPackageBundle(id)!)
const read = (path: string) => strFromU8(files[`skills/${path}`]!)

test('Fiscal Brasil works without connecting accounts or starting routines', () => {
  const card = listBotPackages().find((entry) => entry.id === id)!

  assert.equal(card.category, 'Fiscal Brasil')
  assert.ok(card.requirements.every((item) => !item.required))
  assert.ok([...card.skills, ...card.commands].every((item) => item.needs.length === 0))
  assert.equal(card.routines.length, 6)
  assert.ok(manifest.bots[0]!.schedules.every((item) => !item.requestedEnabled))
  for (const { key, connections } of manifest.bots[0]!.schedules)
    assert.deepEqual(connections, [], key)
})

test('the first conversation and guide ship with the commands they describe', () => {
  const bot = manifest.bots[0]!
  const guide = read('empresa-br/guia.md')
  const intake = read('empresa-br/primeira-conversa.md')

  for (const [key, file] of [
    ['inicio', 'primeira-conversa.md'],
    ['guia', 'guia.md'],
  ] as const) {
    assert.ok(bot.greeting.includes(`/${key}`))
    assert.ok(bot.commands.find((command) => command.key === key)?.prompt.includes(file))
    assert.ok(read('empresa-br/SKILL.md').includes(file))
  }
  for (const command of bot.commands)
    assert.ok(guide.includes('`/' + command.key + '`'), command.key)
  for (const host of [
    'consopt.www8.receita.fazenda.gov.br',
    'www.regularize.pgfn.gov.br',
    'portalunico.siscomex.gov.br',
  ]) {
    for (const text of [guide, intake]) assert.ok(text.includes(`https://${host}/`), host)
  }
})

test('the state and capital directories each include all 27 jurisdictions with links', () => {
  const states =
    'AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO'.split(' ')

  for (const name of ['estados', 'capitais']) {
    const rows = read(`portais-br/${name}.md`)
      .split('\n')
      .filter((row) => row.startsWith('|') && row.includes('https://'))

    assert.equal(rows.length, states.length)
    for (const uf of states) {
      assert.ok(
        rows.some((row) => row.startsWith(`| ${uf} `)),
        uf,
      )
    }
  }
})
