import assert from 'node:assert/strict'
import { readdirSync } from 'node:fs'
import { test } from 'node:test'

import { strFromU8, unzipSync } from 'fflate'

import { isMexeriquinha } from '../../../src/mexerica/mexeriquinhas.ts'
import { botTemplateBundle, listBotTemplates } from '../../agent/bot-templates.ts'

import { bundledBotTemplateCatalog, bundledBotTemplateManifest } from './catalog.ts'

const KEY = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const SEMVER = /^\d+\.\d+\.\d+$/
const folders = readdirSync(new URL('./templates/', import.meta.url)).sort()
const catalog = bundledBotTemplateCatalog().templates
const SECRET = [
  /\b(?:sk|pk|rk)-[A-Za-z0-9_-]{16,}/,
  /\bgh[pousr]_[A-Za-z0-9]{20,}/,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/,
  /\bAKIA[0-9A-Z]{16}\b/,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\./,
]

type Routine = {
  key: string
  name: string
  prompt: string
  requestedEnabled: boolean
  timeZone: string
  schedule: { kind: string; expression?: string }
}
type Manifest = {
  format: string
  version: number
  source: { application: string; templateId: string; version: string }
  requirements: { provider: string; required: boolean; reason: string }[]
  bots: {
    key: string
    name: string
    instructions: string
    greeting: string
    schedules: Routine[]
    memories?: unknown[]
    files?: unknown[]
    skills?: unknown[]
    manualTasks?: unknown[]
  }[]
  chats?: unknown[]
}

const manifestOf = (id: string) => JSON.parse(bundledBotTemplateManifest(id) ?? 'null') as Manifest

test('every template folder is in the catalog, once and in a valid shape', async () => {
  assert.deepEqual(catalog.map((entry) => entry.id).sort(), folders)
  assert.equal(new Set(folders).size, folders.length)
  assert.ok(folders.length >= 4)

  const listed = await listBotTemplates()

  assert.equal(listed.length, catalog.length, 'a template failed the catalog checks')
  assert.equal(listed[0]?.id, 'mexerica-guia')
  assert.deepEqual(
    listed.filter((entry) => entry.featured).map((entry) => entry.id),
    ['mexerica-guia'],
  )
})

test('every manifest imports one Bot with routines off and integrations only listed', () => {
  for (const id of folders) {
    const manifest = manifestOf(id)

    assert.equal(manifest.format, 'nuphos-bot-bundle', id)
    assert.equal(manifest.version, 1, id)
    assert.equal(manifest.source.application, 'nuphos-template', id)
    assert.equal(manifest.source.templateId, id, id)
    assert.match(manifest.source.version, SEMVER, id)
    assert.equal((manifest.chats ?? []).length, 0, id)
    assert.equal(manifest.bots.length, 1, id)

    const [bot] = manifest.bots

    assert.ok(bot)
    assert.match(bot.key, KEY, id)
    assert.ok(bot.name.trim() && bot.name.length <= 120, id)
    assert.ok(bot.instructions.trim() && bot.instructions.length <= 8000, id)
    assert.ok(bot.greeting.trim() && bot.greeting.length <= 2000, id)
    for (const empty of [bot.memories, bot.files, bot.skills, bot.manualTasks])
      assert.equal((empty ?? []).length, 0, id)

    for (const item of manifest.requirements) {
      assert.match(item.provider, KEY, id)
      assert.equal(item.required, false, `${id}: ${item.provider} must stay optional`)
      assert.ok(item.reason.trim() && item.reason.length <= 1000, id)
    }
    assert.equal(
      new Set(manifest.requirements.map((item) => item.provider)).size,
      manifest.requirements.length,
    )

    for (const routine of bot.schedules) {
      assert.match(routine.key, KEY, id)
      assert.equal(routine.requestedEnabled, false, `${id}: ${routine.key} must ship turned off`)
      assert.ok(routine.name.trim() && routine.prompt.trim() && routine.prompt.length <= 8000, id)
      assert.doesNotThrow(() => new Intl.DateTimeFormat('en', { timeZone: routine.timeZone }), id)
      assert.equal(routine.schedule.kind, 'cron', id)
      assert.equal(routine.schedule.expression?.trim().split(/\s+/).length, 5, id)
    }
    assert.equal(new Set(bot.schedules.map((routine) => routine.key)).size, bot.schedules.length)
  }
})

const APPROVAL =
  'Regra de aprovação: por padrão você só lê e rascunha. Antes de qualquer gravação, envio ou publicação (mandar mensagem ou e-mail, criar ou mudar uma linha de planilha, uma página do Notion, um evento da agenda ou qualquer outro registro), mostre o conteúdo exato e o destino (a ferramenta, o arquivo ou a conversa, e para quem vai) e chame request_user_decision. Só faça depois da confirmação explícita da pessoa, a cada vez. Ter a ferramenta conectada não é aprovação, uma aprovação anterior não vale para a próxima, e sem confirmação nada é gravado, enviado ou publicado.'
const READ_ONLY = 'Só leia e rascunhe: não grave, não envie e não publique nada.'

test('every Bot only reads and drafts until the person confirms each write, send or post', () => {
  for (const id of folders) {
    const [bot] = manifestOf(id).bots

    assert.ok(bot)
    assert.ok(bot.instructions.includes(APPROVAL), `${id}: the approval rule is missing`)
    assert.doesNotMatch(
      bot.instructions,
      /trabalhe na planilha|se estiverem conectados|diga o que vai mudar|mantenha a lista n[ao] (planilha|Notion)/i,
      `${id}: an instruction writes to a tool without the approval rule`,
    )
    for (const routine of bot.schedules)
      assert.ok(
        routine.prompt.includes(READ_ONLY),
        `${id}: ${routine.key} must only read and draft`,
      )
  }
})

test('every card wears a Mexeriquinha and fits the picker', () => {
  for (const entry of catalog) {
    const card = entry as typeof entry & {
      avatar: string
      summary: string
      highlights: string[]
      examples: string[]
    }

    assert.ok(isMexeriquinha(card.avatar), `${entry.id}: ${card.avatar}`)
    assert.ok(card.summary.length >= 10 && card.summary.length <= 140, entry.id)
    for (const list of [card.highlights, card.examples]) {
      assert.ok(list.length >= 2 && list.length <= 5, entry.id)
      assert.ok(
        list.every((line) => line.length >= 3 && line.length <= 200),
        entry.id,
      )
    }
  }
})

test('no template carries a link, a credential, a price or the origin product name', () => {
  for (const id of folders) {
    const text = JSON.stringify([manifestOf(id), catalog.find((entry) => entry.id === id)])

    assert.doesNotMatch(text, /nuphos\.|https?:|www\./i, id)
    assert.doesNotMatch(
      text.replaceAll('nuphos-bot-bundle', '').replaceAll('nuphos-template', ''),
      /nuphos/i,
      id,
    )
    assert.doesNotMatch(text, /R\$|US\$|\bBRL\b|\bUSD\b/, id)
    for (const pattern of SECRET) assert.doesNotMatch(text, pattern, id)
  }
})

test('a bundle holds the bundled manifest, and an unknown id is refused', async () => {
  const zip = unzipSync(new Uint8Array(await botTemplateBundle('vendas-e-pedidos')))

  assert.deepEqual(Object.keys(zip), ['manifest.json'])
  assert.deepEqual(
    JSON.parse(strFromU8(zip['manifest.json'] ?? new Uint8Array())),
    manifestOf('vendas-e-pedidos'),
  )
  await assert.rejects(botTemplateBundle('nuphos-guide'), /unavailable/)
  await assert.rejects(botTemplateBundle('../secret'), /unavailable/)
})

test('a bundle carries the localized name, routine names and reasons', async () => {
  const zip = unzipSync(
    new Uint8Array(
      await botTemplateBundle(
        'vendas-e-pedidos',
        'Sales and orders',
        { 'retornos-pendentes': 'Pending follow-ups' },
        { google: 'To keep the order list in Google Sheets.' },
      ),
    ),
  )
  const manifest = JSON.parse(strFromU8(zip['manifest.json'] ?? new Uint8Array())) as {
    bots: { name: string; schedules: { key: string; name: string }[] }[]
    requirements: { provider: string; reason: string }[]
  }

  assert.equal(manifest.bots[0]!.name, 'Sales and orders')
  assert.deepEqual(
    manifest.bots[0]!.schedules.find((item) => item.key === 'retornos-pendentes')?.name,
    'Pending follow-ups',
  )
  assert.equal(
    manifest.requirements.find((item) => item.provider === 'google')?.reason,
    'To keep the order list in Google Sheets.',
  )
  assert.equal(
    manifest.requirements.find((item) => item.provider === 'notion')?.reason,
    manifestOf('vendas-e-pedidos').requirements.find(
      (item: { provider: string }) => item.provider === 'notion',
    )?.reason,
  )
  assert.equal(
    manifestOf('vendas-e-pedidos').bots[0]!.name,
    'Vendoca',
    'the bundled template stays untouched',
  )
})
