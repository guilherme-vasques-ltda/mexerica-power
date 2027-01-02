// Mexerica: the installed Desktop moves from OpenCode 1 to 2 on screen, keeping a conversation. It
// replaces this account's OpenCode, so only on a disposable computer:
// node scripts/e2e/opencode-move-installed.ts --app <executable> [--rounds 1-5]
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { delimiter, join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { parseArgs } from 'node:util'

import { must } from './binding-access-scenarios.ts'
import { steps } from './mexerica-ai-steps.ts'
import { openCodeHere } from './opencode-move-programs.ts'
import { moveScreen } from './opencode-move-screen.ts'
import { keptWhole } from './opencode-move-talk.ts'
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
process.umask(0o077)
const [first, last] = values.rounds.split('-').map(Number) as [number, number]
const WAYS = ['settings', 'running', 'notice', 'closed', 'offline'] as const
const OLD = ['1.19.6', '1.18.35']
const MINUTES = 60_000

let app: Open | undefined
const { note, passed, fail, failed } = report(() => app)

const root = profile()
const userData = join(root, 'app-data', 'Mexerica')
const { home, npmrc, modules, prefix, programs, users, versionHere, installOld } = openCodeHere(
  root,
  userData,
)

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
      const screen = moveScreen(() => app!, title, String(round))
      const { opened, button, settings, agree, done } = screen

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
        note(`Send was free ${String(await screen.canSend())} ms after the chat opened`)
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

      await keptWhole(chat, marks, provider.requests)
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
