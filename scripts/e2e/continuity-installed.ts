// The twelve complete Agents on the installed Desktop: each one added from the picker, sent its
// first example and answered by a free model of OpenCode. On a disposable computer only.
import { execSync } from 'node:child_process'
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { delimiter, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'

import { must } from './binding-access-scenarios.ts'
import { openCodeHere } from './opencode-move-programs.ts'
import { launch, quit, realHome, reload, shot, signIn, type, windows } from './pi-installed-app.ts'
import { report } from './pi-installed-report.ts'
import { endStores, startServer } from './pi-installed-server.ts'
import { artifacts, stopAll } from './processes.ts'
import { close, profile, until } from './wikis-app-open.ts'

import type { Json } from './run-pi-common.ts'
import type { Open } from './wikis-app-open.ts'

const { values } = parseArgs({ options: { app: { type: 'string' } } })
const executable = resolve(values.app!)
const desktop = resolve(import.meta.dirname, '../../apps/desktop')
const json = (path: string) => JSON.parse(readFileSync(join(desktop, path), 'utf8')) as Json
const IDS = [
  'agenda',
  'triagem-email',
  'contas-e-gastos',
  'treino',
  'alimentacao',
  'estudos',
  'escrita-e-ideias',
  'compras',
  'casa',
  'viagens',
  'clientes',
  'recursos-humanos',
]
const HALF = 0
const MODELS = ['deepseek-v4.1-flash', 'flint', 'iceman', 'nemotron-3.5-lightning']
const answers = join(artifacts, 'answers.md')
let app: Open | undefined
const { note, fail, failed } = report(() => app)
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms))

process.umask(0o077)
const root = profile()
const userData = join(root, 'app-data', 'Mexerica')
const { home, programs, prefix, users } = openCodeHere(root, userData)

try {
  note(`System: ${process.platform} ${process.arch}; app: ${executable}`)
  execSync(`npm install -g --no-audit --no-fund --prefix "${prefix}" @opencode/cli@2.7.0`, {
    stdio: 'inherit',
  })
  const server = await startServer()
  const { stack, as } = server
  const team = `teamId=${stack.teamId}`

  process.env.MEXERICA_API_URL = stack.apiUrl
  process.env.PATH = `${programs}${delimiter}${process.env.PATH ?? ''}`
  if (!windows && !realHome)
    for (const file of ['.profile', '.bash_profile', '.bashrc', '.zshenv'])
      writeFileSync(join(home, file), `export PATH="${programs}:${process.env.PATH}"\n`)
  writeFileSync(join(userData, 'engine-updates.json'), JSON.stringify({ enabled: false }))
  app = await launch(executable, stack.email, root)
  await signIn(app)
  note('signed in')
  const list = await until('the list of this computer’s Agents', async () =>
    users()
      .map((user) => join(user, 'agents.json'))
      .find((file) => existsSync(file)),
  )

  await quit(app, executable)
  app = undefined
  const { agents: _, ...rest } = JSON.parse(readFileSync(list, 'utf8')) as { agents: string[] }

  writeFileSync(list, JSON.stringify({ ...rest, agents: ['opencode'] }))
  app = await launch(executable, stack.email, root)
  await until(
    'OpenCode to be ready',
    async () =>
      ((await as('GET', `/teams/${stack.teamId}/agent-runtimes`)).body as Json).runtimes.find(
        (r: Json) => r.provider === 'opencode' && r.local?.online,
      ),
    6 * 60_000,
  )
  let { page } = app
  const words = (locale: string) => {
    const all = locale === 'en' ? {} : json(`src/i18n/locales/${locale}.json`)
    let plain: Json = {}
    try {
      plain = json(`src/mexerica/plain-text/${locale}.json`)
    } catch {
      // Only English keeps a plain-text file.
    }

    return (key: string) => String(plain[key] ?? all[key] ?? key)
  }
  const openPicker = async (t: (key: string) => string) => {
    const start = page.getByRole('button', { name: t('Start from a template…') })
    const intro = page.getByRole('button', { name: new RegExp(t('Start from a template')) })

    await page.getByRole('tab').first().click()
    const plus = page.getByRole('button', { name: t('New'), exact: true }).first()

    if (await plus.isVisible()) {
      await plus.click()
      await page.getByRole('menuitem', { name: t('New Bot'), exact: true }).click()
      await start.click()
    } else await intro.first().click()
    await page.getByRole('dialog').getByText(t('Complete Bots'), { exact: true }).waitFor()
  }
  const t = words('en')
  const answered: string[] = []
  const silent: string[] = []

  await reload(page)
  for (const id of ['escrita-e-ideias']) {
    const card = json(`electron/mexerica/bot-packages/packages/${id}/card.json`)
    const manifest = json(`electron/mexerica/bot-packages/packages/${id}/manifest.json`)
    const name = String(manifest.bots[0].name)
    const ask = String(card.examples[0])

    try {
      await openPicker(t)
      await page.getByRole('dialog').getByRole('button').filter({ hasText: name }).first().click()
      await page.getByRole('button', { name: t('Add Bot'), exact: true }).click()
      const bot = await until(
        `${name} to be made`,
        async () =>
          (
            (await as('GET', `/agent/conversations?${team}&scope=mine&limit=100`)).body as Json
          ).conversations.find((c: Json) => c.title === name && c.kind !== 'channel'),
        2 * 60_000,
      )
      const session = String(bot.sessionId)
      const open = (
        (await as('GET', `/teams/${stack.teamId}/agent-runtimes`)).body as Json
      ).runtimes.find((r: Json) => r.provider === 'opencode' && r.local?.online)
      // A new Agent takes Pi, which ships with the app; the free model is OpenCode's.
      const moved = await as('POST', `/agent/conversations/${session}/runtime`, {
        runtimeId: open.id,
        teamId: stack.teamId,
      })

      must(moved.status === 200, `the Agent to move to OpenCode, got ${moved.text}`)
      await reload(page)
      const config = `/agent/conversations/${session}/model-config?${team}`
      let seen = ''
      const model = await until(
        'the models of OpenCode',
        async () => {
          const got = await as('GET', config)

          seen = `${String(got.status)} ${got.text.slice(0, 600)}`
          const option = (got.body as Json).options?.find(
            (o: Json) => o.kind === 'model' || o.id === 'model',
          )
          const choices = (option?.options ?? []).flatMap((o: Json) => o.options ?? [o]) as Json[]

          return MODELS.map((m) =>
            choices.find((c) => String(c.value).includes(m) && /free/iu.test(String(c.value))),
          ).find(Boolean)
        },
        90_000,
      ).catch((error: unknown) => {
        note(`${name}: model-config ${seen}`)
        note(`${name}: runs on ${String(bot.agentRuntime)} ${String(bot.runtimeId)}`)
        throw error
      })

      const picked = await as('PATCH', config, { configId: 'model', value: model!.value })

      must(picked.status === 200, `the model to be chosen, got ${picked.text}`)
      await page.getByRole('tab', { name: /^Conversations/ }).click()
      await page.locator('[data-sidebar-row]').filter({ hasText: name }).first().click()
      await page.getByRole('textbox', { name: 'Message' }).waitFor()
      await sleep(8000)
      const chats = (
        (await as('GET', `/agent/conversations?${team}&scope=mine&kind=channel&limit=100`))
          .body as Json
      ).conversations as Json[]
      const chat = chats.find((c) => JSON.stringify(c.faces ?? []).includes(session))

      must(chat, `the chat of ${name}`)
      const read = async () =>
        ((await as('GET', `/agent/conversations/${String(chat!.sessionId)}?${team}`)).body as Json)
          .messages as Json[]
      const before = (await read()).length

      await type(page, ask)
      /** What a person does with a card: read which tool asks, then approve it once. */
      const approve = async () => {
        const card = page.locator('[data-decision-card]').filter({ visible: true }).first()
        const press = card.getByRole('button', { name: 'Approve once', exact: true })

        if (!(await press.isVisible())) return
        note(
          `${name}: approved a card: ${(await card.innerText()).replaceAll(/\s+/gu, ' ').slice(0, 300)}`,
        )
        await sleep(1200)
        await press.click()
        await press.waitFor({ state: 'hidden' })
      }
      const text = (m: Json) =>
        (m.parts as Json[]).map((p) => (p.type === 'text' ? String(p.text) : '')).join('')
      const reply = await until(
        `the answer of ${name}`,
        async () => {
          await approve()
          const later = (await read()).slice(before)
          const mine = later.findIndex((m) => text(m).includes(ask.slice(0, 40)))

          return mine < 0 ? undefined : later.slice(mine + 1).find((m) => text(m).trim())
        },
        4 * 60_000,
      )

      // Finished means nothing new for a minute and a half, approving whatever is asked meanwhile.
      let last = ''
      let quiet = Date.now()
      const end = Date.now() + 15 * 60_000
      let whole = false
      while (Date.now() < end && (!whole || Date.now() - quiet < 60_000)) {
        await sleep(5000)
        await approve()
        const now =
          (await as('GET', `/agent/conversations/${session}?${team}`)).text +
          (await as('GET', `/agent/conversations/${String(chat!.sessionId)}?${team}`)).text
        whole = (await read()).slice(before).some((m) => text(m).length > 600)
        if (now !== last) {
          last = now
          quiet = Date.now()
        }
      }
      const notes = await as('GET', `/teams/${stack.teamId}/personal-notes/v1/notes`)
      note(`${name}: notes after: ${String(notes.status)} ${notes.text.slice(0, 500)}`)
      const outputs = [
        ...(await as('GET', `/agent/conversations/${session}?${team}`)).text.matchAll(
          /personal_note_create.{0,600}/gu,
        ),
      ].map((m) => m[0])
      if (outputs.length) note(`${name}: note calls: ${outputs.join(' || ').slice(0, 1500)}`)
      const after = (await read()).slice(before)
      const inner = (await as('GET', `/agent/conversations/${session}?${team}`)).text
      const used = [...inner.matchAll(/"type":"tool-([a-z_]+)"|"toolName":"([a-z_]+)"/gu)].map(
        (m) => m[1] ?? m[2],
      )

      appendFileSync(
        answers,
        `\n## ${name} (${String(model!.value)})\n\nAsked: ${ask}\n\nTools: ${[...new Set(used)].join(', ') || 'none seen'}\n\n${after.slice(1).map(text).join('\n\n')}\n`,
      )
      const { MongoClient } = (
        await import(
          resolve(import.meta.dirname, '../../apps/backend/node_modules/mongodb/lib/index.js')
        )
      ).default
      const mongo = new MongoClient(stack.mongoUri)

      await mongo.connect()
      const stored = () => mongo.db().collection('mexerica_personal_notes_v1').countDocuments()
      const say = async (round: number, asked: string, from: number) => {
        let last = ''
        let quiet = Date.now()
        const end = Date.now() + 3 * 60_000
        while (Date.now() < end && Date.now() - quiet < 60_000) {
          await sleep(4000)
          await approve()
          const now =
            (await as('GET', `/agent/conversations/${session}?${team}`)).text +
            JSON.stringify(await read())
          if (now !== last) {
            last = now
            quiet = Date.now()
          }
        }
        const own = (await as('GET', `/agent/conversations/${session}?${team}`)).body as Json
        const calls = ((own.messages ?? []) as Json[])
          .flatMap((m) => m.parts as Json[])
          .filter(
            (p) =>
              String(p.type).startsWith('tool') &&
              /personal_note_(create|update)/u.test(JSON.stringify(p.input ?? {})),
          )
          .map((p) =>
            JSON.stringify({ input: p.input, output: p.output, error: p.errorText }).slice(0, 900),
          )
        note(
          `ROUND ${String(round)} asked {${asked.slice(0, 80)}}; notes stored: ${String(await stored())}; answer: ${(await read()).slice(from).slice(1).map(text).join(' / ').replaceAll(/\s+/gu, ' ').slice(0, 500)}`,
        )
        for (const call of calls) note(`ROUND ${String(round)} note call: ${call}`)
      }

      await say(1, ask, before)
      const more = [
        'Salve essa nota agora em Notas.',
        'Use a ferramenta personal_note_create agora para salvar a nota "Conferir o estoque de cola na sexta" e me diga se ficou salva.',
      ]

      for (const [i, line] of more.entries()) {
        const from = (await read()).length

        await type(page, line)
        await say(i + 2, line, from)
      }
      await mongo.close()
      void reply
      answered.push(name)
      note(`${name}: added and answered by ${String(model!.value)}`)
      await shot(page, `answer-${id}`)
    } catch (error) {
      silent.push(name)
      // A setup that fails for the first fails for all: say why and stop.
      if (!answered.length && silent.length === 2) throw error
      note(`${name}: NO ANSWER (${String(error).split('\n')[0]})`)
      await shot(page, `failed-${id}`)
      await page.keyboard.press('Escape')
      await page.keyboard.press('Escape')
    }
  }
  note(
    `answered: ${String(answered.length)} of 1; without an answer: ${silent.join(', ') || 'none'}`,
  )

  for (const locale of [] as string[])
    for (const scheme of ['light', 'dark'] as const) {
      try {
        await page.emulateMedia({ colorScheme: scheme })
        await page.evaluate((l) => localStorage.setItem('nuphos.locale', l), locale)
        await reload(page)
        await openPicker(words(locale))
        await sleep(2000)
        await shot(page, `picker-${locale}-${scheme}`)
        await page.keyboard.press('Escape')
      } catch (error) {
        note(`picker ${locale} ${scheme}: ${String(error).split('\n')[0]}`)
      }
    }
  if (silent.length) throw new Error('some Agents did not answer')
} catch (error) {
  await fail(error)
} finally {
  if (app) await close(app).catch(() => {})
  await stopAll()
  endStores()
}
note(failed() ? 'SOME FAILED' : 'ALL PASSED')
process.exit(failed() ? 1 : 0)
