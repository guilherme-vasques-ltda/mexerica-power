// Mexerica: a person with a Pi they installed, on the installed Desktop, with the server's switch for
// the app's own Pi at nobody. With --upgrade, the conversation starts on the published app and --app
// is replaced by another build midway; without it, one app does it all. Only the AI is simulated.
// On a disposable computer: node scripts/e2e/pi-installed-own.ts --app <installed> --old <backend>
// [--upgrade "<command that installs over>"].
import { execFileSync, execSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { parseArgs } from 'node:util'

import { must } from './binding-access-scenarios.ts'
import { steps } from './mexerica-ai-steps.ts'
import {
  launch,
  openAgent,
  post,
  processes,
  realHome,
  shot,
  signIn,
  type,
  windows,
} from './pi-installed-app.ts'
import { startMoveAi } from './pi-installed-move-ai.ts'
import { checkScreen, number, say } from './pi-installed-move-app.ts'
import { report } from './pi-installed-report.ts'
import { endStores, startServer } from './pi-installed-server.ts'
import { signInPi } from './pi-sign-in.ts'
import { artifacts, stopAll } from './processes.ts'
import { agentOn } from './run-pi-common.ts'
import { createTrigger } from './trigger-scenarios.ts'
import { openBotTask } from './ui.ts'
import { close, profile, until } from './wikis-app-open.ts'

import type { Step } from './mexerica-ai-steps.ts'
import type { Json } from './run-pi-common.ts'
import type { Open } from './wikis-app-open.ts'

const TITLE = 'Agent on my Pi'
const { values } = parseArgs({
  options: { app: { type: 'string' }, old: { type: 'string' }, upgrade: { type: 'string' } },
})
const executable = resolve(values.app!)
const old = resolve(values.old!)
let app: Open | undefined
const { note, passed, fail, done, failed } = report(() => app)

const carriedPiRuns = () => /adapters[\\/]pi[\\/]pi[\\/]dist/u.test(processes())

/** Installs Pi as its site says, and has its command note each start. Returns how many were to answer:
 * the app also runs it to read its version. */
function installPi(root: string) {
  const home = realHome ? homedir() : join(root, 'home')
  const prefix = windows ? join(home, 'AppData', 'Roaming', 'npm') : join(home, '.local')
  const command = windows ? join(prefix, 'pi.cmd') : join(prefix, 'bin', 'pi')
  const ran = join(artifacts, 'own-pi.log')

  mkdirSync(prefix, { recursive: true })
  execSync(`npm install --global --prefix "${prefix}" @earendil-works/pi-coding-agent`, {
    stdio: 'inherit',
  })
  if (windows) {
    const shim = readFileSync(command, 'utf8')

    writeFileSync(
      command,
      shim.replace(/^@ECHO off\r?\n/iu, `$&if "%~1"=="--mode" echo started %~2>>"${ran}"\r\n`),
    )
    must(readFileSync(command, 'utf8') !== shim, 'the command of Pi to note its starts')
  } else {
    execFileSync('mv', [command, `${command}-installed`])
    writeFileSync(
      command,
      `#!/bin/sh\necho "started $*" >>'${ran}'\nexec '${command}-installed' "$@"\n`,
      { mode: 0o755 },
    )
  }

  return () =>
    existsSync(ran)
      ? readFileSync(ran, 'utf8')
          .split('\n')
          .filter((line) => line.includes('rpc')).length
      : 0
}

try {
  note(`System: ${process.platform} ${process.arch}; app: ${executable}`)
  const env = { MEXERICA_ENGINE_ENABLED: 'true' }
  const server = await startServer({ ...env, MEXERICA_PI: 'off' })
  const ai = await startMoveAi(['mine'])
  const { stack, as } = server
  const team = `teamId=${stack.teamId}`
  const root = profile()
  const starts = installPi(root)

  await server.restart(env, old)
  process.env.MEXERICA_API_URL = stack.apiUrl
  app = await launch(executable, stack.email, root)
  await signIn(app)
  let { page } = app
  const version = () => page.evaluate(() => /Mexerica\w*\/([\d.]+)/u.exec(navigator.userAgent)?.[1])
  const pis = async () =>
    (
      ((await as('GET', `/teams/${stack.teamId}/agent-runtimes?mexericaEngine=1`)).body as Json)
        .runtimes as Json[]
    ).filter((r) => r.provider === 'pi' && r.local?.online)
  const before = await version()
  // Added as a person adds it in the app, which lists no agent that was never signed in there.
  const pi = await until(
    'the person’s Pi to be added',
    async () => {
      const { devices } = (await as('GET', `/agent/devices?${team}`)).body as Json
      const { deviceId } = (devices as Json[])[0]!
      const added = await as('POST', `/agent/devices/${String(deviceId)}/agents`, {
        teamId: stack.teamId,
        provider: 'pi',
        label: 'My Pi',
      })

      return added.status === 201 ? { id: (added.body as Json).runtimeId as string } : undefined
    },
    180_000,
  )

  await signInPi(as, stack.teamId, String(pi.id), [
    'nuphos-custom',
    ai.baseUrl,
    'mine',
    'e2e-my-key',
  ])
  const agent = await until(
    'an Agent on the person’s Pi',
    () => agentOn(stack, String(pi.id), { title: TITLE }),
    120_000,
  )
  const sent: number[] = []
  const file = (name: string) => join(artifacts, `${name}.txt`)
  const command = (name: string): Step => ({
    tool: 'bash',
    args: { command: `echo ran > '${file(name).replaceAll('\\', '/')}'` },
  })
  // Long enough for the chat to scroll, which is how its screen is read.
  const talk = async (list: Step[] = []) => {
    sent.push(sent.length + 1)
    const from = ai.requests.length
    const cards = await say(page, agent, sent.length, { before: list })

    return { cards, asked: JSON.stringify(ai.requests.slice(from)) }
  }
  // Counted from when the app opens, which may start Pi before the next message.
  let started = 0
  /** The next answer comes from the person's Pi, which knows everything said before. */
  const goesOn = async (when: string) => {
    const { asked } = await talk()
    const missing = sent.filter((i) => !asked.includes(`MSG-${number(i)}`))

    must(String((await agent.read()).runtimeId) === pi.id, `${when}: the Agent where it was`)
    must(starts() > started, `${when}: the person’s own Pi to be started`)
    must(!carriedPiRuns(), `${when}: the Pi in the app not to run`)
    must(!missing.length, `${when}: the whole conversation, without ${missing.join()}`)
    must((await pis()).length === 1, `${when}: one Pi on the computer`)
    passed(`${when}: the person’s own Pi answers, with the whole conversation`)
  }

  await openAgent(page, TITLE)
  await talk()
  const first = await talk([command('before')])

  must(existsSync(file('before')), 'the command to run')
  must(starts() > 0, 'the person’s own Pi to be started')
  note(`on ${String(before)}: a command on the person's Pi, ${String(first.cards)} card`)
  await shot(page, 'before')
  passed(`${String(before)}, with the older server: an Agent on the person’s own Pi answers`)

  await close(app)
  app = undefined
  started = starts()
  if (values.upgrade) {
    note(`installing over it: ${values.upgrade}`)
    execSync(values.upgrade, { stdio: 'inherit' })
  }
  app = await launch(executable, stack.email, root)
  page = app.page
  await page.getByRole('tab', { name: /^Conversations/ }).waitFor({ timeout: 120_000 })
  const after = await version()

  note(`opened again: ${String(after)}`)
  must(!values.upgrade || after !== before, 'another version to be running')
  const news = page.getByRole('button', { name: 'Close', exact: true }).last()

  await news.waitFor({ timeout: 30_000 }).then(
    () => news.click(),
    () => {},
  )
  await openAgent(page, TITLE)
  await until('the person’s Pi to be back', async () => (await pis()).length === 1, 180_000)
  await page
    .getByText(`REPLY-${number(sent.length)}`, { exact: true })
    .first()
    .waitFor()
  note(`after: ${await checkScreen(page, sent, sent)}`)
  await shot(page, 'after')
  await goesOn(`${String(after)}, with the older server`)

  await server.restart({ ...env, MEXERICA_PI: 'off' })
  await until('the person’s Pi to be back', async () => (await pis()).length === 1, 180_000)
  // Longer than the time between two pings, which is when the app hears the switch.
  await sleep(20_000)
  await goesOn(`${String(after)}, with the new server at nobody`)

  const yes = await talk([command('approved')])

  must(yes.cards === 1, `one card for the command, got ${String(yes.cards)}`)
  must(existsSync(file('approved')), 'the approved command to run')
  passed('a command asks first, and runs with Approve once')

  const i = sent.length + 1
  const deny = page
    .locator('[data-decision-card]')
    .filter({ visible: true })
    .getByRole('button', { name: 'Deny', exact: true })
    .first()

  sent.push(i)
  await type(
    page,
    steps(`MSG-${number(i)}`, [
      command('denied'),
      post(`REPLY-${number(i)}`),
      { text: 'ok' },
    ]).replace(`"text":"REPLY-${number(i)}"`, `"text":"R\\u0045PLY-${number(i)}"`),
  )
  await deny.waitFor({ timeout: 90_000 })
  await shot(page, 'asks')
  await sleep(1200)
  await deny.click()
  await page
    .getByText(`REPLY-${number(i)}`, { exact: true })
    .first()
    .waitFor({ timeout: 90_000 })
  await agent.idle()
  must(!existsSync(file('denied')), 'the denied command not to run')
  passed('with Deny the command does not run, and the Agent goes on')

  const routine = await createTrigger(
    stack,
    agent.sessionId,
    'Night routine',
    steps('Routine', [command('unattended'), { text: 'ROUTINE-ENDED' }]),
  )
  const fired = await as('POST', `/agent/triggers/${routine.id}/test-fire?${team}`)

  must(fired.status < 300, `the routine to run, got ${fired.text}`)
  const told = await until(
    'the conversation to say what the routine could not do',
    async () =>
      (await agent.messages())
        .flatMap((m) => m.parts as Json[])
        .find((part) => String(part.errorText).includes('nobody was here')),
    120_000,
  )

  await agent.idle()
  must(!existsSync(file('unattended')), 'the command not to run with nobody there')
  must(!(await agent.waiting()), 'no card left waiting')
  note(`told: ${String(told.errorText)}`)
  await goesOn('after the routine')
  passed(`on screen: ${await checkScreen(page, sent, sent)}`)
  // Last: the chat's own box cannot be told from this page's once both were opened.
  await openBotTask(page)
  await page.getByText('ROUTINE-ENDED', { exact: true }).last().scrollIntoViewIfNeeded()
  await page.getByText('Not allowed: 1', { exact: true }).last().waitFor()
  await shot(page, 'routine-not-allowed')
  await page
    .getByText(/could not run a command: nobody was here to approve it/u)
    .filter({ visible: true })
    .first()
    .waitFor()
  await shot(page, 'routine')
  await page.getByRole('button', { name: 'Change access', exact: true }).last().click()
  const automations = page.getByRole('tab', { name: 'Automations', exact: true }).last()

  await automations.waitFor()
  await sleep(1000)
  await shot(page, 'access')
  await automations.click()
  await page.getByText('Night routine').filter({ visible: true }).last().click()
  await page.getByRole('button', { name: 'Edit', exact: true }).last().click()
  const left = page
    .getByRole('dialog', { name: 'Edit automation', exact: true })
    .getByText('Run a command', { exact: true })

  await left.scrollIntoViewIfNeeded()
  await sleep(500)
  await shot(page, 'automation')
  passed(
    'a routine without Full Access ends, runs nothing and says so in the conversation and in the automation, with the way to Full Access',
  )
  note(`${failed() ? 'SOME FAILED, passed' : 'ALL PASSED:'} ${String(done.length)} steps`)
} catch (error) {
  await fail(error)
} finally {
  if (app) await close(app).catch(() => {})
  await stopAll()
  endStores()
}
process.exit(failed() ? 1 : 0)
