// Mexerica: the installed Desktop moves from OpenCode 1 to OpenCode 2 on screen, against
// pi-installed-server.ts, with the published OpenCodes and a simulated AI. Each round starts on
// OpenCode 1 with a conversation that has history and ends with the same conversation on OpenCode 2.
// On a disposable computer, because it replaces this account's OpenCode and its data:
// node scripts/e2e/opencode-move-installed.ts --app <executable> [--rounds 1-5]
// E2E_ARTIFACTS keeps logs and screenshots; MONGOD and RUSTFS name the two stores.
import { execFileSync, execSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { parseArgs } from 'node:util'

import { must } from './binding-access-scenarios.ts'
import { steps } from './mexerica-ai-steps.ts'
import { startOwnProvider } from './opencode-own-provider.ts'
import { launch, quit, realHome, shot, signIn, type, windows } from './pi-installed-app.ts'
import { report } from './pi-installed-report.ts'
import { startServer } from './pi-installed-server.ts'
import { stopAll } from './processes.ts'
import { agentOn } from './run-pi-common.ts'
import { close, profile, until } from './wikis-app-open.ts'

import type { Step } from './mexerica-ai-steps.ts'
import type { Json } from './run-pi-common.ts'
import type { Open } from './wikis-app-open.ts'

const { values } = parseArgs({
  options: { app: { type: 'string' }, rounds: { type: 'string', default: '1-10' } },
})
const executable = resolve(values.app!)

// The app only touches programs in folders no other account can write to (engine-probe.ts).
process.umask(0o022)
const [first, last] = values.rounds.split('-').map(Number) as [number, number]
const WAYS = ['settings', 'running', 'notice', 'closed', 'offline'] as const
const OLD = ['1.19.6', '1.18.35']
const MOVE = 'Move to OpenCode 2'
const MINUTES = 60_000

let app: Open | undefined
const { note, passed, fail, failed } = report(() => app)

/** Where npm keeps this person's programs, as a terminal of theirs would put them. */
const root = profile()
const home = realHome ? homedir() : join(root, 'home')
const prefix = windows ? join(home, 'AppData', 'Roaming', 'npm') : join(home, '.local')
const programs = windows ? prefix : join(prefix, 'bin')
const modules = join(prefix, windows ? '' : 'lib', 'node_modules')
const npmrc = join(home, '.npmrc')
const userData = join(root, 'app-data', 'Mexerica')
/** The folder of each account that signed in here. */
const users = () => {
  const folder = join(userData, 'local-runtime', 'users')

  return existsSync(folder) ? readdirSync(folder).map((name) => join(folder, name)) : []
}
const shell = (command: string) => execSync(command, { stdio: 'pipe', encoding: 'utf8' })
const versionHere = () =>
  /\d[\d.]*/u.exec(
    shell(`"${join(programs, windows ? 'opencode.cmd' : 'opencode')}" --version`),
  )?.[0]

/** OpenCode `version` as this person's only one, with no conversation of another round. */
function installOld(version: string) {
  const kept = join(root, `npm-${version}`)

  if (!existsSync(kept))
    shell(`npm install -g --no-audit --no-fund --prefix "${kept}" opencode-ai@${version}`)
  for (const name of ['opencode-ai', '@opencode'])
    rmSync(join(modules, name), { recursive: true, force: true, maxRetries: 5 })
  for (const name of ['opencode', 'opencode2'])
    for (const ending of ['', '.cmd', '.ps1'])
      rmSync(join(programs, name + ending), { force: true })
  // OpenCode's conversations: the account's own and the ones of the app's Agents.
  const places = [
    home,
    ...users().flatMap((user) => readdirSync(user).map((name) => join(user, name))),
  ]

  for (const place of places)
    for (const folder of ['.local/share/opencode', '.local/state/opencode', '.mexerica'])
      rmSync(join(place, folder), { recursive: true, force: true, maxRetries: 5 })
  cpSync(kept, prefix, { recursive: true, verbatimSymlinks: true })
  must(
    versionHere() === version,
    `OpenCode ${version} to be installed, got ${String(versionHere())}`,
  )
}

/** What a user message said, without what Mexerica adds around it. */
const userTexts = (request: Json) =>
  (request.messages as Json[])
    .filter((m) => m.role === 'user')
    .map((m) => JSON.stringify(m.content))

const times = (text: string, part: string) => text.split(part).length - 1

try {
  note(`System: ${process.platform} ${process.arch}; app: ${executable}`)
  const server = await startServer()
  const provider = await startOwnProvider()
  const { stack } = server

  process.env.MEXERICA_API_URL = stack.apiUrl
  process.env.PATH = `${programs}${delimiter}${process.env.PATH ?? ''}`
  const noteFile = join(userData, 'opencode-2.json')
  const runtime = async () =>
    (
      ((await server.as('GET', `/teams/${stack.teamId}/agent-runtimes`)).body as Json)
        .runtimes as Json[]
    ).find((r) => r.provider === 'opencode' && r.local?.online)

  // The app reads PATH from the person's terminal; only this run's programs are in it.
  if (!windows && !realHome)
    for (const file of ['.profile', '.bash_profile', '.bashrc', '.zshenv'])
      writeFileSync(join(home, file), `export PATH="${programs}:${process.env.PATH}"\n`)
  writeFileSync(join(userData, 'engine-updates.json'), JSON.stringify({ enabled: false }))
  app = await launch(executable, stack.email, root)
  await signIn(app)
  const list = await until('the list of this computer’s Agents', async () =>
    users()
      .map((user) => join(user, 'agents.json'))
      .find((file) => existsSync(file)),
  )

  await quit(app, executable)
  app = undefined
  // What choosing OpenCode in Settings does, which is not what is proved here.
  const { agents, ...rest } = JSON.parse(readFileSync(list, 'utf8')) as { agents: string[] }

  writeFileSync(list, JSON.stringify({ ...rest, agents: [...agents, 'opencode'] }))

  for (let round = first; round <= last; round++) {
    const way = WAYS[(round - 1) % WAYS.length]!
    const old = OLD[(round - 1) % OLD.length]!
    const name = `round ${String(round)} (${way}, from ${old})`
    const marks: string[] = []

    try {
      installOld(old)
      provider.settings(home)
      for (const user of users()) provider.settings(join(user, 'opencode-home'))
      app = await launch(executable, stack.email, root)
      const { id: runtimeId, local } = await until('OpenCode to be ready', runtime, 5 * MINUTES)
      const workspace = join(
        userData,
        'local-runtime',
        'users',
        String(local.ownerUserId),
        'workspace',
      )
      const sessionId = randomUUID()
      const chat = await agentOn(stack, runtimeId, { id: sessionId })
      const title = `Old talk ${String(round)}`
      const mark = () => {
        marks.push(`MARK-${randomUUID().slice(0, 8)}`)

        return marks.at(-1)!
      }
      const say = (what: string, list: Step[] = []) => {
        const marker = mark()

        return { marker, text: steps(`${what} ${marker}`, [...list, { text: `DONE-${marker}` }]) }
      }
      const answered = (marker: string) => chat.answered(`DONE-${marker}`, 3 * MINUTES)
      const typed = async (what: string, list?: Step[]) => {
        const { marker, text } = say(what, list)

        await type(app!.page, text)

        return marker
      }
      const opened = async () => {
        const back = app!.page.getByRole('button', { name: 'Back to app' })

        if (await back.isVisible()) await back.click()
        await app!.page.getByRole('tab', { name: /^Jobs/ }).click()
        await app!.page.locator('[data-sidebar-row]').filter({ hasText: title }).first().click()
        await app!.page.getByRole('textbox', { name: 'Message' }).waitFor()
      }
      const button = () => app!.page.getByRole('button', { name: MOVE, exact: true })
      const settings = async () => {
        await app!.page.getByRole('button', { name: stack.email, exact: true }).click()
        await app!.page.getByRole('menuitem', { name: /^Settings/ }).click()
        await app!.page.getByRole('searchbox', { name: 'Search settings' }).fill('AI for Agents')
        await app!.page.keyboard.press('Enter')
        await button().first().waitFor({ timeout: 90_000 })
      }
      const agree = async () => {
        await button().first().click()
        const dialog = app!.page.getByRole('alertdialog')

        await dialog.waitFor()
        await shot(app!.page, `${String(round)}-warning`)
        await dialog.getByRole('button', { name: MOVE, exact: true }).click()
      }
      const done = async () => {
        await app!.page
          .getByText('This computer now uses OpenCode 2')
          .first()
          .waitFor({ timeout: 6 * MINUTES })
        await shot(app!.page, `${String(round)}-moved`)
      }

      const before = say(title)

      await chat.send(before.text, [], { runtimeId, agentRuntime: 'opencode' })
      await answered(before.marker)
      await chat.idle()
      await opened()
      await answered(await typed('Second message'))
      await chat.idle()

      if (way === 'settings') {
        await settings()
        await shot(app.page, `${String(round)}-button`)
        await agree()
        await done()
      }
      if (way === 'running') {
        const running = mark()

        await type(
          app.page,
          steps(`Slow one ${running}`, [{ text: `DONE-${running}`, delayMs: 60_000 }]),
        )
        const queued = await typed('Queued one')

        await settings()
        await agree()
        await app.page
          .getByText('Waiting for the reply in progress to end.')
          .waitFor({ timeout: 5 * MINUTES })
          .catch(() => note('the download outlasted the reply'))
        must(versionHere() === old, 'OpenCode 1 to stay while the reply goes on')
        await done()
        await answered(queued)
        note(`the reply in progress: ${running}`)
      }
      if (way === 'notice') {
        const plugin = join(workspace, '.opencode', 'plugin', 'own.js')

        mkdirSync(join(plugin, '..'), { recursive: true })
        writeFileSync(plugin, 'export const Own = async () => ({})\n')
        // A new agent process reads the project again.
        await quit(app, executable)
        app = await launch(executable, stack.email, root)
        await until('OpenCode back', runtime, 2 * MINUTES)
        await opened()
        const refused = await typed('Needs OpenCode 2')

        await app.page
          .getByText('OpenCode 1 does not open this project')
          .first()
          .waitFor({ timeout: 2 * MINUTES })
        await button().first().waitFor({ timeout: 90_000 })
        await shot(app.page, `${String(round)}-notice`)
        await agree()
        await done()
        note(`the refused message: ${refused}`)
        marks.splice(marks.indexOf(refused), 1)
      }
      if (way === 'closed') {
        await settings()
        await agree()
        // Any moment of it: a later one in each round, and at the swap itself when it is seen.
        const phase = () => {
          try {
            return (JSON.parse(readFileSync(noteFile, 'utf8')) as { phase: string }).phase
          } catch {
            return ''
          }
        }
        const end = Date.now() + 5 * MINUTES

        while (phase() !== 'swapping' && phase() !== 'moved' && Date.now() < end) await sleep(1)
        const at = phase()

        if (windows) execFileSync('taskkill', ['/F', '/T', '/PID', String(app.child.pid)])
        else process.kill(app.child.pid!, 'SIGKILL')
        await close(app).catch(() => {})
        note(`closed at "${at}"`)
        app = await launch(executable, stack.email, root)
        await until('OpenCode back', runtime, 3 * MINUTES)
        await until('nothing left of the move', async () => !existsSync(noteFile), MINUTES)
        note(`opened again on ${String(versionHere())}`)
        must(Boolean(versionHere()), 'a whole OpenCode after closing')
        await opened()
        await answered(await typed('After closing'))
        await chat.idle()
        if (versionHere()!.startsWith('1.')) {
          await settings()
          await agree()
          await done()
        }
      }
      if (way === 'offline') {
        writeFileSync(npmrc, 'registry=http://127.0.0.1:9/\nfetch-retries=0\n')
        try {
          await settings()
          await agree()
          await app.page
            .getByText('Could not move to OpenCode 2')
            .first()
            .waitFor({ timeout: 5 * MINUTES })
        } finally {
          rmSync(npmrc)
        }
        await shot(app.page, `${String(round)}-failed`)
        must(versionHere() === old, `OpenCode ${old} to stay, got ${String(versionHere())}`)
        must(!existsSync(noteFile), 'nothing left of the failed move')
        // A notice without the focus keeps its buttons out of the accessibility tree.
        await app.page
          .getByRole('button', { name: 'Try again', includeHidden: true })
          .first()
          .click()
        await done()
      }

      must(versionHere()?.startsWith('2.') === true, `OpenCode 2, got ${String(versionHere())}`)
      must(!existsSync(join(modules, 'opencode-ai')), 'the old package to be gone')
      must(
        !existsSync(join(prefix, '.mexerica-opencode-2')) && !existsSync(noteFile),
        'no leftovers',
      )
      await until('OpenCode back', runtime, 2 * MINUTES)
      await opened()
      const after = await typed('After the move')

      await answered(after)
      await chat.idle()
      await shot(app.page, `${String(round)}-after`)

      // What the model got with the last message: everything said before, once each and in order.
      const request = provider.requests.findLast((r) => JSON.stringify(r.messages).includes(after))!
      const said = userTexts(request).join('\n')
      const places = marks.map((marker) => said.indexOf(marker))

      for (const marker of marks)
        must(
          times(said, marker) === times(steps(marker, [{ text: `DONE-${marker}` }]), marker),
          `${marker} once, got ${String(times(said, marker))}`,
        )
      must(
        places.every((place, i) => i === 0 || place > places[i - 1]!),
        'the order to be kept',
      )
      // And what the person sees: each message and each answer once.
      const messages = await chat.messages()
      const texts = await chat.texts()

      for (const marker of marks) {
        const mine = messages.filter(
          (m) => m.role === 'user' && JSON.stringify(m.parts).includes(marker),
        )

        must(mine.length === 1, `${marker} sent once, got ${String(mine.length)}`)
        must(
          times(texts.join('\n'), `DONE-${marker}`) === 1,
          `${marker} answered once, got ${String(times(texts.join('\n'), `DONE-${marker}`))}`,
        )
      }
      rmSync(join(workspace, '.opencode'), { recursive: true, force: true })
      await quit(app, executable)
      app = undefined
      passed(name)
    } catch (error) {
      note(`${name} failed`)
      await fail(error)
      if (app) await close(app).catch(() => {})
      app = undefined
    }
  }
  note(failed() ? 'SOME FAILED' : `ALL PASSED: rounds ${values.rounds}`)
} catch (error) {
  await fail(error)
} finally {
  if (app) await close(app).catch(() => {})
  await stopAll()
  if (windows)
    for (const name of ['mongod.exe', 'rustfs.exe', 'bun.exe'])
      try {
        execFileSync('taskkill', ['/F', '/T', '/IM', name], { stdio: 'ignore' })
      } catch {
        // None of that name is left.
      }
}
process.exit(failed() ? 1 : 0)
