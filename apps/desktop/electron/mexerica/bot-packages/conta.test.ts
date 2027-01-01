import assert from 'node:assert/strict'
import { test } from 'node:test'

import { strFromU8, unzipSync } from 'fflate'

import { botPackageBundle } from './bundle.ts'
import { listBotPackages } from './catalog.ts'
import manifest from './packages/contabilidade-brasil/manifest.json' with { type: 'json' }

const id = 'contabilidade-brasil'
const bot = manifest.bots[0]!
const bundle = botPackageBundle(id)

if (!bundle) throw new Error('Missing Conta package')
const files = unzipSync(bundle)

function read(path: string) {
  const bytes = files[path]

  assert.ok(bytes, path)

  return strFromU8(bytes)
}

test('Conta can be found by name, field and common tasks without connecting an account', () => {
  const card = listBotPackages().find((item) => item.id === id)

  assert.equal(card?.name, 'Contabilidade Brasil')
  assert.equal(card?.role, 'contamora')
  assert.match(card?.summary ?? '', /fiscal.*DRE/u)
  assert.ok(manifest.requirements.every((entry) => !entry.required))
  assert.deepEqual(JSON.parse(read('manifest.json')), manifest)
})

test('the welcome, shortcuts and commands point to guides present in the downloadable ZIP', () => {
  const commands = new Map(bot.commands.map((item) => [item.key, item.prompt]))

  for (const key of ['demo', 'fechar', 'dre', 'ajustes', 'virada', 'normas', 'revisar', 'memoria'])
    assert.ok(commands.has(key), key)
  for (const [, prompt] of commands) {
    const guide = /Leia a skill ([a-z-]+) /u.exec(prompt)?.[1]

    assert.ok(guide, prompt)
    assert.ok(bot.skills.some((item) => item.key === guide))
    assert.ok(read(`skills/${guide}/SKILL.md`).includes(`name: ${guide}\n`))
  }
  for (const path of ['normas/virada.md', 'conferir/demo.md']) assert.ok(read('skills/' + path))
  assert.match(bot.greeting, /\/demo/u)
})

test('the four routines are optional drafts, with no delegated or automatic memory writes', () => {
  assert.deepEqual(bot.schedules.map(({ key }) => key).sort(), [
    'agenda-fiscal',
    'documentos-do-mes',
    'mudancas-fiscais',
    'revisao-mensal',
  ])
  for (const routine of bot.schedules) {
    assert.equal(routine.requestedEnabled, false)
    assert.equal(routine.timeZone, 'America/Sao_Paulo')
    assert.match(routine.prompt, /Não grave nem altere a memória, não delegue, não envie/u)
  }
  assert.match(read('skills/memoria/SKILL.md'), /supersedes/u)
  assert.match(read('skills/revisar/SKILL.md'), /revisão própria/u)
})
