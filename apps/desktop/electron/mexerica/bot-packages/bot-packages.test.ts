import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { strFromU8, unzipSync } from 'fflate'

import { isMexeriquinha } from '../../../src/mexerica/mexeriquinhas.ts'
import { botTemplateBundle, listBotTemplates } from '../../agent/bot-templates.ts'

import { botPackageBundle, listBotPackages } from './catalog.ts'
import { packageFiles, packageIds } from './pack.ts'

const packages = listBotPackages()

test('every package folder is offered once, and its generated files are current', () => {
  assert.deepEqual(packages.map((entry) => entry.id).sort(), packageIds())
  for (const id of packageIds())
    assert.deepEqual(
      JSON.parse(readFileSync(new URL(`./packages/${id}/files.json`, import.meta.url), 'utf8')),
      packageFiles(id),
      `${id}: run pack.ts`,
    )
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
    assert.deepEqual(await botTemplateBundle(id), botPackageBundle(id))
  }
})

test('packages and templates never share an id', async () => {
  const templates = new Set((await listBotTemplates()).map((entry) => entry.id))

  assert.ok(packages.every((entry) => !templates.has(entry.id)))
})
