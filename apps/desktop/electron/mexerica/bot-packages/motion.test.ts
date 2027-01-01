import assert from 'node:assert/strict'
import { test } from 'node:test'

import { listBotPackages } from './catalog.ts'
import { packageFiles } from './pack.ts'

const id = 'mexerica-motion'
const files = packageFiles(id)
const skill = (key: string) => files[`skills/${key}/SKILL.md`]!

test('Motion direction commands are available without a media account', () => {
  const motion = listBotPackages().find((entry) => entry.id === id)

  assert.match(files['skills/estudio/motor/volume.py']!, /studio\(\)/u)

  assert.ok(motion)
  assert.equal(motion.version, '2.1.0')
  assert.match(motion.instructions, /primeiro rascunho/u)
  assert.ok(motion.examples.includes('/demo ficha'))
  for (const key of ['direcao', 'storyboard', 'fotografia', 'tipografia', 'volume', 'comparar']) {
    assert.deepEqual(motion.commands.find((command) => command.key === key)?.needs, [])
    const name = key === 'comparar' ? 'montagem' : key

    assert.deepEqual(motion.skills.find((item) => item.key === name)?.needs, [])
    assert.match(skill(name), new RegExp('/' + key + '\\b', 'u'))
  }
})
