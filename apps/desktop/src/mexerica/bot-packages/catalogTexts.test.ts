import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'

import { filterBotTemplates } from '../../components/channels/botTemplateSearch.ts'
import { LOCALES } from '../../i18n/languages.ts'

import { searchable } from './contract.ts'
import { localizePackageCard } from './packageLocales.ts'
import { localizeTemplateCard } from './templateLocales.ts'

import type { Locale } from '../../i18n/languages.ts'
import type { BotTemplate } from '../../api/bot-import-types.ts'
import type { BotPackageCard } from './contract.ts'

const ROOT = join(import.meta.dirname, '..', '..', '..', 'electron', 'mexerica', 'bot-packages')
const TEMPLATES_ROOT = join(ROOT, '..', 'bot-templates', 'templates')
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
const SAME_ORIGINAL_ALLOWED = new Set(['Marketing'])
// Starter template mascot names are proper names and stay the same in every language.
const STARTER_PROPER_NAMES = new Set([
  'Agendrica',
  'Automango',
  'Bugerica',
  'Cachopo',
  'Codaba',
  'Gentileza',
  'Guardacoco',
  'Jamelão',
  'Pixtache',
  'Polpinha',
  'Vendoca',
])
// The guide template is named for its function, so its name is translated.
const STARTER_FUNCTION_NAME = 'Mexeriquinha'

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

function sourceTemplates(): BotTemplate[] {
  return readdirSync(TEMPLATES_ROOT, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort()
    .map((folder) => {
      const template = readJson<{
        author: { name: string }
        official?: boolean
        featured?: boolean
        category: string
        avatar: string
        summary: string
        highlights: string[]
        examples: string[]
      }>(join(TEMPLATES_ROOT, folder, 'template.json'))
      const manifest = readJson<{
        source: { templateId: string; version: string }
        requirements: { provider: string; required: boolean; reason: string }[]
        bots: { name: string; schedules?: { key: string; name: string }[] }[]
      }>(join(TEMPLATES_ROOT, folder, 'manifest.json'))
      const bot = manifest.bots[0]!

      return {
        id: manifest.source.templateId,
        version: manifest.source.version,
        name: bot.name,
        author: template.author.name,
        official: template.official === true,
        featured: template.featured === true,
        category: template.category,
        avatar: template.avatar,
        summary: template.summary,
        highlights: template.highlights,
        examples: template.examples,
        integrations: manifest.requirements.map((item) => ({
          provider: item.provider,
          name: item.provider,
          required: item.required,
          reason: item.reason,
        })),
        routines: bot.schedules?.map(({ key, name }) => ({ key, name })) ?? [],
      }
    })
}

const cards = sourceCards()
const templates = sourceTemplates()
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
for (const template of templates) {
  sourceStrings.add(template.name)
  sourceStrings.add(template.category)
  sourceStrings.add(template.summary)
  for (const list of [template.highlights, template.examples]) {
    for (const line of list) sourceStrings.add(line)
  }
  for (const integration of template.integrations) sourceStrings.add(integration.reason)
  for (const routine of template.routines ?? []) sourceStrings.add(routine.name)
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
  PROPER_NAMES.has(original) ||
  COMMAND_ONLY.test(original) ||
  SAME_ORIGINAL_ALLOWED.has(original) ||
  STARTER_PROPER_NAMES.has(original)

const NON_PORTUGUESE = LOCALES.map(({ code }) => code).filter(
  (code) => code !== 'pt-BR' && code !== 'pt-PT',
)

for (const { code } of LOCALES) {
  test(`${code}: every catalog package and starter template has a translation`, () => {
    const messages = localeMessages(code)

    assert.deepEqual(Object.keys(messages).sort(), expectedKeys, `${code} keys differ`)
    for (const [original, translated] of Object.entries(messages)) {
      assert.ok(translated.trim(), `${code}: empty translation for ${original}`)
    }
  })

  if (code === 'pt-BR' || code === 'pt-PT') continue

  test(`${code}: no catalog package field renders the Portuguese original`, () => {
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

  test(`${code}: no starter template field renders the Portuguese original`, () => {
    const messages = localeMessages(code)

    for (const source of templates) {
      const template = localizeTemplateCard(source, messages)
      const check = (label: string, original: string, rendered: string) => {
        assert.ok(rendered.trim(), `${code} ${source.id} ${label} is empty`)
        if (rendered === original && !sameOriginalAllowed(original)) {
          assert.fail(
            `${code} ${source.id} ${label} still renders the Portuguese original: ${original}`,
          )
        }
      }

      if (STARTER_PROPER_NAMES.has(source.name))
        assert.equal(
          template.name,
          source.name,
          `${code} ${source.id}: the starter template's proper name stays unchanged`,
        )
      else if (source.name === STARTER_FUNCTION_NAME)
        assert.notEqual(
          template.name,
          source.name,
          `${code} ${source.id}: the guide template's function name is translated`,
        )
      check('name', source.name, template.name)
      check('category', source.category, template.category)
      check('summary', source.summary, template.summary)
      for (const field of ['highlights', 'examples'] as const) {
        assert.equal(template[field].length, source[field].length)
        source[field].forEach((line, index) =>
          check(`${field}[${index}]`, line, template[field][index]!),
        )
      }
      source.integrations.forEach((item, index) =>
        check(
          `connection reason ${item.provider ?? String(index)}`,
          item.reason,
          template.integrations[index]!.reason,
        ),
      )
      ;(source.routines ?? []).forEach((item, index) =>
        check(`routine ${item.key}`, item.name, template.routines?.[index]?.name ?? ''),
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

test('search finds starter templates by their translated text', () => {
  const source = templates.find((template) => template.id === 'atendimento-ao-cliente')!
  const template = localizeTemplateCard(source, localeMessages('en'))

  for (const term of [
    template.name,
    template.category,
    template.summary.split(' ').slice(0, 2).join(' '),
  ]) {
    const found = filterBotTemplates([template], term)

    assert.ok(
      found.some((entry) => entry.id === template.id),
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

test('a starter template the app has no translation for keeps what the server sent', () => {
  const source = templates[0]!
  const newer = {
    ...source,
    id: 'new-template',
    name: 'Novo modelo',
    summary: 'Texto do servidor',
  }
  const template = localizeTemplateCard(newer, {})

  assert.equal(template.summary, 'Texto do servidor')
  assert.equal(template.name, 'Novo modelo')
})
