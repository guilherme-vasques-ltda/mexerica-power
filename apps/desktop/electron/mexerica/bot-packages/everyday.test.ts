import assert from 'node:assert/strict'
import { test } from 'node:test'

import { strFromU8, unzipSync } from 'fflate'

import { botPackageBundle } from './bundle.ts'
import { listBotPackages } from './catalog.ts'

const shortcuts = {
  agenda: ['meu-dia', 'conflitos', 'preparar-reuniao'],
  'triagem-email': ['triagem', 'limpar-caixa', 'pendencias'],
  'contas-e-gastos': ['contas', 'gastos', 'fora-do-normal'],
  treino: ['meu-treino', 'ajustar-semana', 'treino-leve'],
  alimentacao: ['cardapio', 'trocar-prato', 'lista-do-mercado'],
  estudos: ['plano-de-estudos', 'me-pergunte', 'rever-erros'],
  'escrita-e-ideias': ['anotar-ideia', 'juntar-notas', 'escrever'],
  compras: ['adicionar-item', 'minha-lista', 'conferir-compras'],
  casa: ['casa-hoje', 'anotar-conserto', 'acompanhar-conserto'],
  viagens: ['comparar-viagem', 'hospedagem', 'roteiro'],
  clientes: ['cliente', 'proposta', 'cobranca'],
  'recursos-humanos': ['integracao', 'regra', 'conversa'],
}

type Routine = {
  key: string
  requestedEnabled: boolean
  prompt: string
  schedule: { kind: string; expression: string }
}
type Agent = { instructions: string; greeting: string; schedules: Routine[] }

const packages = listBotPackages()
const open = (id: string) => {
  const card = packages.find((item) => item.id === id)
  const bytes = botPackageBundle(id)

  assert.ok(card && bytes, id)
  const files = unzipSync(bytes)
  const read = (path: string) => {
    const file = files[path]

    assert.ok(file, id + ': ' + path)

    return strFromU8(file)
  }
  const manifest = JSON.parse(read('manifest.json')) as { bots: Agent[] }

  assert.equal(manifest.bots.length, 1)

  return { card, read, agent: manifest.bots[0]! }
}

test('the two priority packages lead the catalog', () => {
  assert.deepEqual(
    packages.slice(0, 2).map((item) => item.id),
    ['agenda', 'triagem-email'],
  )
})

for (const [id, keys] of Object.entries(shortcuts))
  test(id + ' can start without a connection and only proposes optional routines', () => {
    const { card, agent, read } = open(id)

    assert.ok(card.requirements.every(({ required }) => !required))
    assert.ok(card.skills.length >= 3 && card.examples.length >= 2)
    assert.ok(agent.greeting && agent.instructions.includes('request_user_decision'))
    for (const key of keys) {
      const command = card.commands.find((item) => item.key === key)

      assert.ok(command, key)
      assert.deepEqual(command.needs, [])
    }
    for (const { key } of card.skills)
      assert.ok(read('skills/' + key + '/SKILL.md').includes('name: ' + key + '\n'), key)

    assert.ok(card.routines.length > 0)
    assert.deepEqual(
      card.routines.map((item) => item.key),
      agent.schedules.map((item) => item.key),
    )
    for (const routine of agent.schedules) {
      assert.equal(routine.requestedEnabled, false)
      assert.equal(routine.schedule.kind, 'cron')
      assert.ok(
        routine.prompt.includes('Só leia e rascunhe: não grave, não envie e não publique nada.'),
      )
      if (id !== 'agenda' && id !== 'triagem-email')
        assert.doesNotMatch(routine.prompt, /read_bot_package/u)
    }
  })

test('the Spark reading guides and credits travel in both downloadable packages', () => {
  for (const id of ['agenda', 'triagem-email']) {
    const { card, read, agent } = open(id)

    assert.ok(card.skills.some((skill) => skill.key === 'use-spark'))
    assert.ok(card.requirements.every(({ provider }) => provider !== 'spark'))
    assert.ok(card.requirements.some(({ provider }) => provider === 'gmail'))
    for (const { key } of card.skills) {
      const credit = read('skills/' + key + '/CREDITS.md')

      assert.match(credit, /Spark Mail Limited/u)
      assert.match(credit, /Permission is hereby granted/u)
    }
    const guide = read('skills/use-spark/SKILL.md')

    assert.match(guide, /macOS/u)
    assert.match(guide, /Windows/u)
    assert.doesNotMatch(guide, /\x60(?:action|contact-action|draft|event)\x60/u)
    assert.ok(agent.schedules.every(({ prompt }) => /spark/iu.test(prompt)))
  }
})

test('the bill reminder runs on weekends as well as weekdays', () => {
  const { agent } = open('contas-e-gastos')
  const reminder = agent.schedules.find(({ key }) => key === 'contas-em-tres-dias')

  assert.ok(reminder)
  assert.deepEqual(reminder.schedule.expression.split(' ').slice(2), ['*', '*', '*'])
  assert.match(reminder.prompt, /três dias corridos/u)
})
