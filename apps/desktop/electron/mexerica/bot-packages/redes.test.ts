import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { strFromU8, unzipSync } from 'fflate'

import { botPackageBundle } from './bundle.ts'
import { listBotPackages } from './catalog.ts'
import { packageIds } from './pack.ts'

const common = ['marca', 'ideia', 'conferir', 'aprender']
const agents = [
  {
    id: 'gravatanga',
    commands: ['marca', 'ideia', 'post', 'documento', 'perguntas', 'revisar'],
    routine: { key: 'pergunta-de-sexta', name: 'Pergunta de sexta' },
  },
  {
    id: 'xuxu',
    commands: ['marca', 'ideia', 'post', 'sequencia', 'responder', 'revisar'],
    routine: { key: 'comentarios-do-dia', name: 'Comentários do dia' },
  },
  {
    id: 'instapera',
    commands: ['marca', 'ideia', 'carrossel', 'reel', 'legenda', 'capa', 'espalhar'],
    routine: { key: 'ideias-da-semana', name: 'Ideias da semana' },
  },
  {
    id: 'tubacate',
    commands: ['marca', 'ideia', 'roteiro', 'abertura', 'criticar', 'pacote', 'short', 'espalhar'],
    routine: null,
  },
]
const bundle = (id: string) => unzipSync(botPackageBundle(id)!)

for (const { id, commands, routine } of agents)
  test(`${id} carries the common skills from their one source and needs no connection`, () => {
    const card = listBotPackages().find((entry) => entry.id === id)!
    const files = bundle(id)

    assert.ok(!packageIds().includes('comum-redes'))
    for (const key of common) {
      const path = `skills/${key}/SKILL.md`
      const source = readFileSync(new URL(`./comum-redes/${path}`, import.meta.url), 'utf8')

      assert.equal(strFromU8(files[path]!), source.replaceAll('\r\n', '\n'))
      assert.ok(card.skills.find((skill) => skill.key === key)?.description)
    }
    assert.deepEqual(card.requirements, [])
    assert.deepEqual(
      card.commands.map(({ key }) => key),
      commands,
    )
    assert.deepEqual(card.routines, routine ? [{ ...routine, connections: [] }] : [])
  })
