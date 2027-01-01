import assert from 'node:assert/strict'
import { test } from 'node:test'

import { strFromU8, unzipSync } from 'fflate'

import { botPackageBundle } from './bundle.ts'
import { listBotPackages } from './catalog.ts'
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

test('company notes are returned to the person, not written to personal or team memory', () => {
  const bot = manifest.bots[0]!

  assert.match(bot.memories.join('\n'), /sem gravar nas memórias pessoais ou da equipe/u)
  assert.match(bot.instructions, /A mesma conversa mistura históricos/u)
  assert.match(bot.instructions, /Não grave em memória pessoal ou da equipe/u)
  assert.match(bot.commands.find((command) => command.key === 'memoria')!.prompt, /Não grave/u)
  assert.match(read('empresa-br/memoria.md'), /Não grave fatos fiscais nas memórias/u)
  for (const [path, value] of Object.entries(files))
    assert.doesNotMatch(strFromU8(value), /\b(?:save_memory|notebook_save)\b/u, path)
})

test('routines about company deadlines say what could not be checked when data is missing', () => {
  for (const key of ['vencimentos', 'memoria', 'fechamento']) {
    const routine = manifest.bots[0]!.schedules.find((item) => item.key === key)!

    assert.match(routine.prompt, /Não consegui conferir seus prazos ou pendências/u, key)
    assert.match(routine.prompt, /Não diga que não há nada a vencer/u, key)
  }
})

test('routines answer in Portuguese, spell out the official mailboxes and offer no lookup', () => {
  const bot = manifest.bots[0]!

  for (const { key, prompt } of bot.schedules)
    assert.match(prompt, /Escreva a resposta inteira em português do Brasil/u, key)
  assert.match(
    bot.schedules.find(({ key }) => key === 'vencimentos')!.prompt,
    /DET \(Domicílio Eletrônico Trabalhista\)/u,
  )
  assert.match(bot.instructions, /Você não consulta CNPJ/u)
  assert.ok(bot.instructions.length <= 8000)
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
