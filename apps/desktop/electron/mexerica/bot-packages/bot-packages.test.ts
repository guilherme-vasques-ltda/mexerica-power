import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { strFromU8, unzipSync } from 'fflate'

import { isMexeriquinha } from '../../../src/mexerica/mexeriquinhas.ts'
import { botTemplateBundle, listBotTemplates } from '../../agent/bot-templates.ts'

import { botPackageBundle } from './bundle.ts'
import { listBotPackages } from './catalog.ts'
import { packageDescriptions, packageFiles, packageIds } from './pack.ts'

const packages = listBotPackages()

test('every package folder is offered once, and its generated files are current', () => {
  assert.deepEqual(packages.map((entry) => entry.id).sort(), packageIds())
  for (const id of packageIds()) {
    assert.deepEqual(
      JSON.parse(readFileSync(new URL(`./packages/${id}/files.json`, import.meta.url), 'utf8')),
      packageFiles(id),
      `${id}: run pack.ts`,
    )
    assert.deepEqual(
      JSON.parse(readFileSync(new URL('./descriptions.json', import.meta.url), 'utf8'))[id],
      packageDescriptions(id),
      `${id}: run pack.ts`,
    )
  }
})

test('a package is complete: instructions, skills, commands and notes, all described', () => {
  for (const entry of packages) {
    assert.match(entry.version, /^\d+\.\d+\.\d+$/u)
    assert.ok(isMexeriquinha(entry.role), entry.id)
    assert.ok(entry.instructions.trim() && entry.instructions.length <= 8000, entry.id)
    for (const list of [entry.skills, entry.commands, entry.memories, entry.highlights])
      assert.ok(list.length > 0, entry.id)
    assert.ok(
      [...entry.skills, ...entry.commands].every((item) => item.description),
      entry.id,
    )
    assert.ok(
      entry.requirements.every((item) => item.reason.trim()),
      entry.id,
    )
  }
})

test('the ZIP carries every skill, and routines that are off', async () => {
  for (const { id, skills } of packages) {
    const files = unzipSync(botPackageBundle(id)!)
    const manifest = JSON.parse(strFromU8(files['manifest.json']!)) as {
      source: { application: string; packageId: string }
      bots: { schedules: { requestedEnabled: boolean }[] }[]
    }

    assert.equal(manifest.source.application, 'mexerica-package')
    assert.equal(manifest.source.packageId, id)
    for (const skill of skills) assert.ok(files[`skills/${skill.key}/SKILL.md`], skill.key)
    assert.ok(manifest.bots[0]!.schedules.every((routine) => !routine.requestedEnabled))
    // ZIP entries use the current time. Compare every path and byte across the two entry points.
    assert.deepEqual(unzipSync(await botTemplateBundle(id)), files)
  }
})

test('a package bundle carries the localized Agent name when one is given', async () => {
  const localized = JSON.parse(
    strFromU8(unzipSync(await botTemplateBundle('agenda', 'Calendario'))['manifest.json']!),
  ) as {
    bots: { name: string }[]
  }
  const original = JSON.parse(
    strFromU8(unzipSync(botPackageBundle('agenda')!)['manifest.json']!),
  ) as {
    bots: { name: string }[]
  }

  assert.equal(localized.bots[0]!.name, 'Calendario')
  assert.equal(original.bots[0]!.name, 'Agenda')
})

test('packages and templates never share an id', async () => {
  const templates = new Set((await listBotTemplates()).map((entry) => entry.id))

  assert.ok(packages.every((entry) => !templates.has(entry.id)))
})

test('Motion bundles its local renderer under the paths read by the Bot', () => {
  const files = unzipSync(botPackageBundle('mexerica-motion')!)
  const prefix = 'skills/estudio/motor/'
  const paths = Object.keys(files).filter((name) => name.startsWith(prefix))

  const motion = packages.find((item) => item.id === 'mexerica-motion')

  assert.ok(motion?.skills.some((item) => item.key === 'producao'))
  assert.ok(motion?.commands.some((item) => item.key === 'producao'))

  assert.ok(motion?.commands.some((item) => item.key === 'montar'))
  assert.ok(motion?.skills.some((item) => item.key === 'corte'))
  for (const name of [
    'motion.mjs',
    'fal-modelos.mjs',
    'lote.mjs',
    'projeto.mjs',
    'inspecao.mjs',
    'producao.mjs',
    'arte.js',
    'estudio.html',
  ]) {
    const source = new URL(`./packages/mexerica-motion/${prefix}${name}.txt`, import.meta.url)

    assert.equal(
      strFromU8(files[prefix + name]!),
      readFileSync(source, 'utf8').replaceAll('\r\n', '\n'),
    )
  }
  assert.ok(paths.every((name) => !name.endsWith('.txt')))
})

test('Motion includes the launch demo and revision commands without a media connection', () => {
  const motion = packages.find((entry) => entry.id === 'mexerica-motion')!

  assert.ok(motion.commands.some((command) => command.key === 'encaixe'))
  assert.ok(motion.examples.some((example) => example.startsWith('/lancamento')))
  assert.ok(motion.requirements.every((provider) => !provider.required))
  assert.deepEqual(motion.skills.find((skill) => skill.key === 'lancamento')?.needs, [])
  const files = unzipSync(botPackageBundle(motion.id)!)
  const manifest = JSON.parse(strFromU8(files['manifest.json']!)) as {
    bots: { greeting: string; commands: { key: string; prompt: string }[] }[]
  }
  const bot = manifest.bots[0]!

  assert.match(bot.greeting, /\/lancamento/u)
  for (const key of ['demo', 'lancamento', 'montar', 'editar', 'exportar']) {
    assert.deepEqual(motion.commands.find((command) => command.key === key)?.needs, [])
    assert.match(bot.commands.find((command) => command.key === key)!.prompt, /lancamento/u)
  }
  const guide = strFromU8(files['skills/lancamento/SKILL.md']!)

  assert.match(guide, /`preview-only`/u)
  assert.match(guide, /```mexerica-producao\n\{"estilo":"lancamento"/u)
})

test('SAMBA opens without a provider and offers only the requested title on revision', () => {
  const motion = packages.find((entry) => entry.id === 'mexerica-motion')!
  const files = unzipSync(botPackageBundle(motion.id)!)
  const manifest = JSON.parse(strFromU8(files['manifest.json']!)) as {
    bots: { commands: { key: string; prompt: string }[] }[]
  }

  assert.ok(motion.examples.includes('/samba'))
  assert.deepEqual(motion.commands.find((entry) => entry.key === 'samba')?.needs, [])
  for (const key of ['samba', 'demo', 'lancamento', 'editar', 'montar', 'exportar']) {
    const prompt = manifest.bots[0]!.commands.find((entry) => entry.key === key)!.prompt

    assert.match(prompt, /samba/iu)
    assert.match(prompt, /lancamento/u)
  }
  const guide = strFromU8(files['skills/lancamento/SKILL.md']!)

  assert.match(guide, /\/demo samba/u)
  assert.match(guide, /SAMBA-Motion\.zip/u)
  assert.match(guide, /```mexerica-producao\n\{"estilo":"samba"\}\n```/u)
  assert.match(guide, /"estilo":"samba","textos":\{"plano21":"[^"]{1,50}"\}\}/u)
})
