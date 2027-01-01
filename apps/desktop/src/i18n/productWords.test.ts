// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import test from 'node:test'

import { englishText, fillText } from './languages.ts'
import { loadAllLocalesForTest } from './loadAllLocalesForTest.ts'

const MESSAGES = loadAllLocalesForTest()

const SRC = join(import.meta.dirname, '..')
const AWS_TERMS = new Set(['views/ecs/EcsInfrastructureView.tsx'])
// The AI data notice reads word for word as the versioned notice iOS shows and the account accepts.
const LEGAL_NOTICE = new Set(['views/onboarding/AIConsentStep.tsx'])
const call = /\bt\(\s*(['"])((?:\\.|(?!\1)[^\\])*)\1/g

const sources = readdirSync(SRC, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile() && /\.tsx?$/.test(entry.name) && !entry.name.includes('.test.'))
  .map((entry) => relative(SRC, join(entry.parentPath, entry.name)))
  .filter((path) => !AWS_TERMS.has(path) && !LEGAL_NOTICE.has(path))
const keys = (path: string) =>
  [...readFileSync(join(SRC, path), 'utf8').matchAll(call)].map((m) => m[2])

test('Conversations is the area and Agents are its participants in each language', () => {
  assert.equal(englishText('Bots'), 'Agents')
  assert.equal(englishText('Create Bot'), 'Create Agent')
  assert.equal(englishText('Edit Bot'), 'Edit Agent')
  assert.equal(englishText('Conversations'), 'Conversations')
  for (const [language, messages] of Object.entries(MESSAGES)) {
    for (const key of ['Bot', 'Bots', 'Create Bot', 'Edit Bot', 'Conversations']) {
      assert.ok(messages[key]?.length, language)
      assert.doesNotMatch(messages[key]!, /\bBots?\b/iu, language)
    }
    assert.notEqual(messages.Bots, messages.Conversations, language)
  }
})

test('the new name preserves services and user-supplied names', () => {
  assert.equal(englishText('Install Discord Bot'), 'Install Discord Bot')
  assert.equal(
    englishText('Bring Bots and groups from OpenBot or Grok Bot.'),
    'Bring Agents and groups from OpenBot or Grok Bot.',
  )
  assert.equal(fillText(englishText('Call {bot}'), { bot: 'My Bot' }), 'Call My Bot')
})

// Every machine is a computer; there is no "cloud computer" (or cloud machine) beside it.
const CLOUD_COMPUTER = [
  /cloud[ -]?(?:computer|machine)/iu,
  /(?:computer|machine)s? in the cloud/iu,
  /雲端電腦|雲電腦|云电脑|云端电脑|雲端 ?Linux/u,
  /クラウドコンピュータ|クラウド上の(?:Linux )?(?:マシン|コンピュータ)/u,
  /클라우드 컴퓨터/u,
  /(?:computadora|ordenador|máquina)\w* (?:Linux )?en la nube/iu,
  /komputer cloud|(?:mesin|komputer) (?:Linux )?di cloud/iu,
  /คอมพิวเตอร์คลาวด์|บนคลาวด์ที่มี/u,
  /(?:ordinateur|machine)s? (?:\p{L}+ )?(?:cloud|dans le cloud)/iu,
]
const saysCloudComputer = (text: string) => CLOUD_COMPUTER.some((pattern) => pattern.test(text))

test('no text or translation calls a computer a cloud computer', () => {
  const found = [
    ...sources.flatMap((path) =>
      keys(path)
        .filter((key) => saysCloudComputer(key))
        .map((key) => `${path}: ${key}`),
    ),
    ...Object.entries(MESSAGES).flatMap(([code, messages]) =>
      Object.entries(messages)
        .filter(([key, value]) => saysCloudComputer(key) || saysCloudComputer(value))
        .map(([key]) => `${code}: ${key}`),
    ),
  ]

  assert.deepEqual(found, [])
})

test('a group chat is called a channel in each language', () => {
  const keys = [
    'New Group Chat',
    'Group chat name',
    'Could not create the group chat',
    'Leave chat',
    'Rename chat',
  ]

  for (const key of keys) assert.match(englishText(key), /channel/iu)
  for (const [language, messages] of Object.entries(MESSAGES)) {
    const word = messages.Channel!.toLocaleLowerCase(language)

    for (const key of keys)
      assert.ok(messages[key]!.toLocaleLowerCase(language).includes(word), `${language}: ${key}`)
  }
})
