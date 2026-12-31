import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { strFromU8, unzipSync } from 'fflate'

import { botPackageBundle, listBotPackages } from './catalog.ts'
import { packageIds } from './pack.ts'

const common = ['marca', 'ideia', 'conferir', 'aprender']

test('Gravatanga carries the common skills from their one source and needs no connection', () => {
  const card = listBotPackages().find((entry) => entry.id === 'gravatanga')!
  const files = unzipSync(botPackageBundle(card.id)!)

  assert.ok(!packageIds().includes('comum-redes'))
  for (const key of common) {
    const path = `skills/${key}/SKILL.md`

    assert.equal(
      strFromU8(files[path]!),
      readFileSync(new URL(`./comum-redes/${path}`, import.meta.url), 'utf8').replaceAll(
        '\r\n',
        '\n',
      ),
    )
    assert.ok(card.skills.find((skill) => skill.key === key)?.description)
  }
  assert.deepEqual(card.requirements, [])
  assert.deepEqual(
    card.commands.map(({ key }) => key),
    ['marca', 'ideia', 'post', 'documento', 'perguntas', 'revisar'],
  )
  assert.deepEqual(card.routines, [
    { key: 'pergunta-de-sexta', name: 'Pergunta de sexta', connections: [] },
  ])
})
