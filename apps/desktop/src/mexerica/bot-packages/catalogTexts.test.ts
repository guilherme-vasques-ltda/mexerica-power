import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'

import { filterBotTemplates } from '../../components/channels/botTemplateSearch.ts'
import { LOCALES } from '../../i18n/languages.ts'

import { searchable } from './contract.ts'
import { localizePackageCard } from './packageLocales.ts'

import type { Locale } from '../../i18n/languages.ts'
import type { BotPackageCard } from './contract.ts'

const ROOT = join(import.meta.dirname, '..', '..', '..', 'electron', 'mexerica', 'bot-packages')
const LOCALES_DIR = join(import.meta.dirname, 'locales')
const I18N_DIR = join(import.meta.dirname, '..', '..', 'i18n', 'locales')

// The texts.ts function localizes these through the main locale files.
const GESTAO_IN_LOCALE = [
  'Ajuda com a contabilidade da empresa no Brasil, do Simples Nacional à importação da China para revenda.',
  'Confira dívidas na Receita e na PGFN e separe os prazos de defesa e regularização.',
  'Compare regimes, parcelamentos e custos com base nos dados de cada empresa.',
  'Encontre os portais de cada estado e saiba quais comprovantes guardar.',
]

// Names and command invocations stay the same in every language.
const PROPER_NAMES = new Set([
  'Gravatanga',
  'Humanana',
  'Instapera',
  'Mexerica Games',
  'Mexerica Motion',
  'Tubacate',
  'Xuxu',
])
const COMMAND_ONLY = /^\/[a-z][\w-]*(?:\s+(?:ficha|livraria))?$/

type Messages = Record<string, string>

const readJson = <T>(path: string) => JSON.parse(readFileSync(path, 'utf8')) as T

const descriptions = readJson<Record<string, Record<string, string>>>(
  join(ROOT, 'descriptions.json'),
)

function sourceCards(): BotPackageCard[] {
  return readdirSync(join(ROOT, 'packages'), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort()
    .map((id) => {
      const card = readJson<
        Pick<BotPackageCard, 'author' | 'category' | 'role' | 'summary' | 'highlights' | 'examples'>
      >(join(ROOT, 'packages', id, 'card.json'))
      const manifest = readJson<{
        source: { packageId: string; version: string }
        requirements: BotPackageCard['requirements']
        bots: {
          name: string
          instructions: string
          memories: string[]
          skills: { key: string; directory: string; needs?: string[] }[]
          commands: { key: string; description: string; needs?: string[] }[]
          schedules: BotPackageCard['routines']
        }[]
      }>(join(ROOT, 'packages', id, 'manifest.json'))
      const bot = manifest.bots[0]!

      return {
        ...card,
        id,
        version: manifest.source.version,
        name: bot.name,
        instructions: bot.instructions,
        memories: bot.memories,
        routines: bot.schedules.map(({ key, name, connections }) => ({
          key,
          name,
          ...(connections ? { connections } : {}),
        })),
        requirements: manifest.requirements,
        skills: bot.skills.map(({ key, directory, needs = [] }) => ({
          key,
          needs,
          description: descriptions[id]?.[directory] ?? '',
        })),
        commands: bot.commands.map(({ key, description, needs = [] }) => ({
          key,
          description,
          needs,
        })),
      }
    })
}

const cards = sourceCards()
const sourceStrings = new Set<string>()

for (const card of cards) {
  sourceStrings.add(card.name)
  sourceStrings.add(card.category)
  sourceStrings.add(card.summary)
  for (const list of [card.highlights, card.examples, card.memories]) {
    for (const line of list) sourceStrings.add(line)
  }
  for (const item of [...card.skills, ...card.commands]) sourceStrings.add(item.description)
  for (const routine of card.routines) sourceStrings.add(routine.name)
  for (const requirement of card.requirements) sourceStrings.add(requirement.reason)
}
sourceStrings.delete('')
const expectedKeys = [...sourceStrings].filter((text) => !GESTAO_IN_LOCALE.includes(text)).sort()

const localeMessages = (code: Locale): Messages =>
  readJson<Messages>(join(LOCALES_DIR, `${code}.json`))

const uiFor = (code: Locale): ((text: string) => string) => {
  if (code === 'en') return (text) => text
  const messages = readJson<Messages>(join(I18N_DIR, `${code}.json`))

  return (text) => messages[text] ?? text
}

const sameOriginalAllowed = (original: string) =>
  PROPER_NAMES.has(original) || COMMAND_ONLY.test(original)

const NON_PORTUGUESE = LOCALES.map(({ code }) => code).filter(
  (code) => code !== 'pt-BR' && code !== 'pt-PT',
)

for (const { code } of LOCALES) {
  test(`${code}: every catalog package has a translation`, () => {
    const messages = localeMessages(code)

    assert.deepEqual(Object.keys(messages).sort(), expectedKeys, `${code} keys differ`)
    for (const [original, translated] of Object.entries(messages)) {
      assert.ok(translated.trim(), `${code}: empty translation for ${original}`)
    }
  })

  if (code === 'pt-BR' || code === 'pt-PT') continue

  test(`${code}: no catalog field renders the Portuguese original`, () => {
    const messages = localeMessages(code)
    const ui = uiFor(code)

    for (const source of cards) {
      const card = localizePackageCard(source, messages, ui)
      const check = (label: string, original: string, rendered: string) => {
        assert.ok(rendered.trim(), `${code} ${source.id} ${label} is empty`)
        if (rendered === original && !sameOriginalAllowed(original)) {
          assert.fail(
            `${code} ${source.id} ${label} still renders the Portuguese original: ${original}`,
          )
        }
      }

      check('name', source.name, card.name)
      check('category', source.category, card.category)
      check('summary', source.summary, card.summary)
      for (const field of ['highlights', 'examples', 'memories'] as const) {
        assert.equal(card[field].length, source[field].length)
        source[field].forEach((line, index) =>
          check(`${field}[${index}]`, line, card[field][index]!),
        )
      }
      source.skills.forEach((item, index) =>
        check(`skill ${item.key}`, item.description, card.skills[index]!.description),
      )
      source.commands.forEach((item, index) =>
        check(`command ${item.key}`, item.description, card.commands[index]!.description),
      )
      source.routines.forEach((item, index) =>
        check(`routine ${item.key}`, item.name, card.routines[index]!.name),
      )
      source.requirements.forEach((item, index) =>
        check(`connection ${item.provider}`, item.reason, card.requirements[index]!.reason),
      )
    }
  })
}

test('search finds the catalog by its translated text', () => {
  const source = cards.find((card) => card.id === 'gestao-tributaria-br')!
  const messages = localeMessages('en')
  const card = localizePackageCard(source, messages, uiFor('en'))

  for (const term of [card.name, card.category, card.summary.split(' ').slice(0, 2).join(' ')]) {
    const found = filterBotTemplates([searchable(card)], term)

    assert.ok(
      found.some((entry) => entry.id === card.id),
      term,
    )
  }
})

test('a card the app has no translation for keeps what the server sent', () => {
  const source = cards[0]!
  const older = { ...source, id: 'new-package', name: 'Novo pacote', summary: 'Texto do servidor' }
  const card = localizePackageCard(older, {}, uiFor('en'))

  assert.equal(card.summary, 'Texto do servidor')
  assert.equal(card.name, 'Novo pacote')
})
