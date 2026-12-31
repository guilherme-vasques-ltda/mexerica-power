import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { strFromU8, unzipSync } from 'fflate'

import { botPackageBundle, listBotPackages } from './catalog.ts'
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
    assert.deepEqual(card.routines, [{ ...routine, connections: [] }])
  })

const python = ['/usr/bin/python3', '/usr/local/bin/python3', '/opt/homebrew/bin/python3'].find(
  (path) => existsSync(path),
)

test('the Xuxu counter weighs links, emoji and accents as X does', { skip: !python }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'xuxu-'))
  const script = join(dir, 'contar.py')
  const posts = join(dir, 'post.txt')
  const cases: [string, number][] = [
    ['ação é não café', 15],
    ['cafe\u0301', 4],
    ['veja https://example.com/a/very/long/path?x=1&y=2.', 29],
    ['exemplo.com.br e a@b.com', 33],
    ['👍🏽 👨‍👩‍👧‍👦 🇧🇷 1️⃣', 11],
    ['中文かな', 8],
    ['a'.repeat(281), 281],
  ]

  writeFileSync(script, bundle('xuxu')['skills/post-curto/contar.py']!)
  writeFileSync(posts, cases.map(([text]) => text).join('\n---\n'))
  const { stdout } = spawnSync(python!, [script, posts], { encoding: 'utf8' })

  assert.deepEqual(
    stdout
      .trim()
      .split('\n')
      .map((line) => Number(line.split(' ')[1])),
    cases.map(([, size]) => size),
  )
})
