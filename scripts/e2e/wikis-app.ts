// The project Wiki and the company Wiki in an installed Desktop, on screen, with two invented
// accounts of wikis-servidor.ts. Each account has a throwaway profile. Any system:
//   node scripts/e2e/wikis-app.ts --app <executable> --servidor <address> --saida <folder>
import { appendFileSync, mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { inspect, parseArgs } from 'node:util'

import { answering, hide } from './wikis-address.ts'
import { close, openApp, profile, until } from './wikis-app-open.ts'

import type { Account, Open } from './wikis-app-open.ts'
import type { Page } from 'playwright-core'

type Bridge = Record<
  'mexericaProjects' | 'mexericaDrive',
  (
    teamId: string,
    operation: unknown,
  ) => Promise<{ ok: true; value: unknown } | { ok: false; message: string }>
>
const { values } = parseArgs({
  options: {
    app: { type: 'string' },
    servidor: { type: 'string' },
    saida: { type: 'string', default: 'prova-wikis' },
  },
})
const executable = resolve(values.app!)
const server = values.servidor!.replace(/\/$/u, '')
const out = resolve(values.saida)

mkdirSync(out, { recursive: true })
process.on('uncaughtException', (error) => {
  console.error(hide(server, inspect(error)))
  process.exit(1)
})

const open = (account: Account) => openApp(executable, server, out, account)

const DOCUMENT = 'Política de trocas'
const PROJECT = 'Devoluções'
const DECISION = 'No piloto, as devoluções são aceitas em até 40 dias corridos.'
const NOTE = 'As devoluções do piloto entram pela doca 3.'
const PUBLISHED = 'A Loja Piloto aceita trocas em até 12 dias corridos, com o comprovante.'
const UNSAVED = 'Frase que ninguém salvou antes de fechar.'
const started = Date.now()

function say(text: string) {
  const seconds = String(Math.round((Date.now() - started) / 1000)).padStart(4)
  const line = hide(server, `${seconds}s ${text}`)

  console.log(line)
  appendFileSync(join(out, 'passos.log'), `${line}\n`)
}

async function ask<T>(action: string): Promise<T> {
  const response = await fetch(`${server}/__prova/${action}`)

  if (!response.ok) throw new Error(`${action}: ${await response.text()}`)

  return (await response.json()) as T
}

/** page.reload() sometimes never hears that the window loaded again. */
async function reload(page: Page) {
  await page.evaluate(() => {
    Object.assign(window, { before: true })
    location.reload()
  })
  await until('the window to load again', () => page.evaluate(() => !('before' in window)))
}

async function signIn({ page, email }: Open) {
  await page.locator('input[type=email]').waitFor()
  await page.evaluate(() => localStorage.setItem('nuphos.locale', 'pt-BR'))
  await reload(page)
  await page.locator('input[type=email]').fill(email)
  await page.keyboard.press('Enter')
  const field = page.locator('input[placeholder="000000"]')

  await field.waitFor()
  await field.fill(
    await until('the sign-in code', async () => {
      const { code } = await ask<{ code: string | null }>(
        `codigo?email=${encodeURIComponent(email)}`,
      )

      return code
    }),
  )
  await page.getByRole('checkbox').first().waitFor()
  for (const document of await page.getByRole('checkbox').all()) await document.check()
  await page.getByRole('button', { name: 'Aceitar e continuar' }).click()
  await page.getByRole('button', { name: 'Drive', exact: true }).first().waitFor()
}

/** What the screens call themselves, for the data the steps start from. */
function operation<T>(page: Page, area: keyof Bridge, teamId: string, value: unknown) {
  return page.evaluate(
    async ([name, team, op]) => {
      const answer = await (window as unknown as { api: Bridge }).api[name](team, op)

      if (!answer.ok) throw new Error(answer.message)

      return answer.value as T
    },
    [area, teamId, value] as const,
  )
}

const button = (page: Page, name: string) =>
  page.getByRole('button', { name, exact: true }).filter({ visible: true })

async function openDocument(page: Page) {
  await button(page, 'Drive').first().click()
  const place = page
    .getByRole('combobox')
    .filter({ hasText: /^(Pessoal|Equipe)$/u })
    .first()

  await place.waitFor()
  if ((await place.innerText()) !== 'Equipe') {
    await place.click()
    await page.getByRole('option', { name: 'Equipe', exact: true }).click()
  }
  await page.getByText(DOCUMENT, { exact: true }).filter({ visible: true }).first().click()
}

async function openProjectWiki(page: Page) {
  const project = page.getByRole('button', {
    name: `Ver o trabalho em ${PROJECT}`,
    exact: true,
    includeHidden: true,
  })

  await project.first().dispatchEvent('click')
  await button(page, 'Wiki').last().click()
}

const editor = (page: Page) => page.getByLabel('Markdown', { exact: true }).last()

const see = (page: Page, text: string) =>
  page.getByText(text).filter({ visible: true }).first().waitFor({ timeout: 90_000 })

await answering(server)
const company = await ask<{ teamId: string; a: string; b: string }>('empresa')
const a = await open({ name: 'a', email: company.a, root: profile(), port: 19311 })
const b = await open({ name: 'b', email: company.b, root: profile(), port: 19312 })
let count = 0

async function step(name: string, run: () => Promise<void>) {
  const number = String(++count).padStart(2, '0')

  try {
    await run()
    say(`ok: ${name}`)
  } catch (error) {
    say(`FAILED: ${name}: ${String(error).split('\n').slice(0, 4).join(' ')}`)
    throw error
  } finally {
    for (const app of [a, b])
      await app.page.screenshot({ path: join(out, `${number}-${app.name}.png`) }).catch(() => {})
  }
}

try {
  await step('both accounts sign in', async () => {
    await signIn(a)
    await signIn(b)
  })
  await step('A keeps a decision in the project and a page in the Drive', async () => {
    const { id } = await operation<{ id: string }>(a.page, 'mexericaProjects', company.teamId, {
      kind: 'create',
      project: { name: PROJECT, repos: [], instructions: '', visibility: 'team', memberIds: [] },
    })

    await operation(a.page, 'mexericaProjects', company.teamId, {
      kind: 'addNote',
      projectId: id,
      note: { kind: 'decision', text: DECISION },
    })
    await operation(a.page, 'mexericaDrive', company.teamId, {
      kind: 'create',
      input: { scope: 'team', title: DOCUMENT, folder: '', content: 'Rascunho.', template: false },
    })
    for (const app of [a, b]) await reload(app.page)
  })
  await step('A writes and publishes the page in the company Wiki', async () => {
    await openDocument(a.page)
    await editor(a.page).fill(PUBLISHED)
    await button(a.page, 'Salvar').click()
    await button(a.page, 'Publicar na Wiki').click()
    const dialog = a.page.getByRole('dialog').or(a.page.getByRole('alertdialog')).last()

    await dialog
      .getByRole('button', { name: /^Publicar/u })
      .last()
      .click()
    await button(a.page, 'Atualizar Wiki')
      .or(button(a.page, 'Histórico de versões'))
      .first()
      .waitFor()
  })
  await step('B reads the published page', async () => {
    await openDocument(b.page)
    await see(b.page, PUBLISHED)
  })
  await step(
    'B reads the decision in the project Wiki and adds a note for the project',
    async () => {
      await openProjectWiki(b.page)
      await see(b.page, DECISION)
      await b.page.getByRole('combobox', { name: 'Quem lê' }).click()
      await b.page.getByRole('option', { name: 'Projeto', exact: true }).click()
      await b.page.getByLabel('Nova nota').fill(NOTE)
      await button(b.page, 'Adicionar').last().click()
      await see(b.page, NOTE)
    },
  )
  await step('A sees the note of B', async () => {
    await openProjectWiki(a.page)
    await see(a.page, NOTE)
  })
  await step('A asks the app to close with unsaved text; what was saved is intact', async () => {
    await openDocument(a.page)
    await editor(a.page).fill(`${PUBLISHED}\n\n${UNSAVED}`)
    await sleep(2000)
    const closed = await close(a)

    Object.assign(a, await open(a))
    await button(a.page, 'Drive').first().waitFor()
    await openDocument(a.page)
    const text = await until('the document', () => editor(a.page).inputValue())

    if (!text.startsWith(PUBLISHED)) throw new Error('the saved text changed')
    // Neither is a failure here: they say what this version does with text nobody saved.
    say(`   the app ${closed ? 'closed' : 'stayed open until it was ended'}`)
    say(`   the unsaved text was ${text.includes(UNSAVED) ? 'kept' : 'not kept'}`)
  })
  await step('B, after closing and opening, still reads both Wikis', async () => {
    await close(b)
    Object.assign(b, await open(b))
    await button(b.page, 'Drive').first().waitFor()
    await openDocument(b.page)
    await see(b.page, PUBLISHED)
    await openProjectWiki(b.page)
    await see(b.page, DECISION)
    await see(b.page, NOTE)
  })
  say('the two Wikis passed')
} finally {
  await close(a)
  await close(b)
}
process.exit()
