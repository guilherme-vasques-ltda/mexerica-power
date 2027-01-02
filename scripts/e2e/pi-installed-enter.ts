// Mexerica: what happens to a message typed as soon as a chat opens, right after the app starts again,
// on the installed Desktop. For each start it says what the send button said when Enter was pressed,
// how long it took to let go and whether the message went. With --upgrade, the same on both versions.
// On a disposable computer: node scripts/e2e/pi-installed-enter.ts --app <installed> [--times 10]
// [--upgrade "<command that installs over>"].
import { execSync, spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { parseArgs } from 'node:util'

import { steps } from './mexerica-ai-steps.ts'
import { launch, realHome, shot, signIn, windows } from './pi-installed-app.ts'
import { startMoveAi } from './pi-installed-move-ai.ts'
import { report } from './pi-installed-report.ts'
import { endStores, startServer } from './pi-installed-server.ts'
import { signInPi } from './pi-sign-in.ts'
import { stopAll } from './processes.ts'
import { agentOn } from './run-pi-common.ts'
import { close, profile, until } from './wikis-app-open.ts'

import type { Agent, Json } from './run-pi-common.ts'
import type { Open } from './wikis-app-open.ts'
import type { Page } from 'playwright-core'

const { values } = parseArgs({
  options: {
    app: { type: 'string' },
    upgrade: { type: 'string' },
    times: { type: 'string', default: '10' },
  },
})
const executable = resolve(values.app!)
let app: Open | undefined
const { note, passed, fail, failed } = report(() => app)

type Seen = { at: number; says: string }

/** Notes every change of what the send button says, from now on. */
const watch = (page: Page) =>
  page.evaluate(() => {
    const seen: { at: number; says: string }[] = []

    Object.assign(window, { seen })
    setInterval(() => {
      const button = [...document.querySelectorAll('button')].find((one) =>
        /^(Send( \(.*\))?|Stop)$/u.test(one.getAttribute('aria-label') ?? ''),
      )
      const says = button
        ? button.getAttribute('aria-label') + (button.disabled ? ' [off]' : '')
        : 'no button'

      if (seen.at(-1)?.says !== says) seen.push({ at: Date.now(), says })
    }, 20)
  })

function kill(open: Open) {
  const pid = String(open.child.pid)

  // It complains when a child had just ended by itself.
  if (windows) spawnSync('taskkill', ['/F', '/T', '/PID', pid], { stdio: 'ignore' })
  else process.kill(open.child.pid!, 'SIGKILL')
}

try {
  note('System: ' + process.platform + ' ' + process.arch + '; app: ' + executable)
  const server = await startServer({ MEXERICA_ENGINE_ENABLED: 'true', MEXERICA_PI: 'off' })
  const ai = await startMoveAi(['mine'])
  const { stack, as } = server
  const team = 'teamId=' + stack.teamId
  const root = profile()
  const home = realHome ? homedir() : join(root, 'home')
  const prefix = windows ? join(home, 'AppData', 'Roaming', 'npm') : join(home, '.local')

  mkdirSync(prefix, { recursive: true })
  execSync('npm install --global --prefix "' + prefix + '" @earendil-works/pi-coding-agent', {
    stdio: 'inherit',
  })
  process.env.MEXERICA_API_URL = stack.apiUrl
  app = await launch(executable, stack.email, root)
  await signIn(app)
  const pi = await until(
    'Pi to be added',
    async () => {
      const { devices } = (await as('GET', '/agent/devices?' + team)).body as Json
      const { deviceId } = (devices as Json[])[0]!
      const added = await as('POST', '/agent/devices/' + String(deviceId) + '/agents', {
        teamId: stack.teamId,
        provider: 'pi',
        label: 'My Pi',
      })

      return added.status === 201 ? String((added.body as Json).runtimeId) : undefined
    },
    180_000,
  )

  await signInPi(as, stack.teamId, pi, ['nuphos-custom', ai.baseUrl, 'mine', 'e2e-my-key'])
  const job = await until('a Job on Pi', () => agentOn(stack, pi, { id: randomUUID() }), 120_000)

  await job.send(steps('Old talk', [{ text: 'DONE-old' }]), [], {
    runtimeId: pi,
    agentRuntime: 'pi',
  })
  await job.answered('DONE-old')
  const bot = await until('an Agent on Pi', () => agentOn(stack, pi, { title: 'Chat Agent' }))

  const once = async (where: 'Jobs' | 'Conversations', title: string, agent: Agent) => {
    await agent.idle()
    kill(app!)
    await close(app!).catch(() => {})
    app = await launch(executable, stack.email, root)
    const { page } = app
    const tab = page.getByRole('tab', { name: new RegExp('^' + where) })

    // What's new can come back, as the app is killed: closed whenever it covers a click.
    await page.addLocatorHandler(page.getByText(/^What's new in Mexerica/), async () => {
      note('closed what is new')
      await page.getByRole('button', { name: 'Close', exact: true }).last().click()
    })

    await tab.waitFor({ timeout: 120_000 })
    const close_ = page.getByRole('button', { name: 'Close', exact: true })

    if (await close_.last().isVisible()) await close_.last().click()
    await watch(page)
    const up = Date.now()

    await tab.click()
    await page.locator('[data-sidebar-row]').filter({ hasText: title }).first().click()
    const box = page.getByRole('textbox', { name: 'Message' }).first()

    await box.click()
    const marker = 'NOW-' + randomUUID().slice(0, 8)

    await page.keyboard.insertText(steps(marker, [{ text: 'DONE-' + marker }]))
    const pressed = Date.now()

    await page.keyboard.press('Enter')
    const left = async () => !(await box.textContent())?.includes(marker)

    await sleep(1500)
    const went = await left()

    if (!went) {
      await sleep(13_500)
      await shot(page, 'stayed')
    }
    const alone = went || (await left())
    const seen = await page.evaluate(() => (window as unknown as { seen: Seen[] }).seen)
    const says = seen.map(({ at, says: it }) => String(at - pressed) + ' ms: ' + it).join(' | ')

    if (!alone) await page.keyboard.press('Enter')
    await sleep(1500)
    const second = alone || (await left())
    if (where === 'Jobs') await agent.answered('DONE-' + marker)
    await agent.idle()
    // A chat's post reaches its Agent quoted, and again when it does not answer there.
    const kept =
      where === 'Jobs'
        ? (await agent.messages()).filter(
            (m) => m.role === 'user' && JSON.stringify(m.parts).includes(marker),
          ).length
        : await page.evaluate(
            (text) => document.body.innerText.split(text).length - 1,
            // As it is in the message; the list beside it drops the brackets.
            'E2E_STEPS[{"text":"DONE-' + marker,
          )

    if (kept !== 1) throw new Error(marker + ' was kept ' + String(kept) + ' times')
    const version = await page.evaluate(
      () => /Mexerica\w*\/([\d.]+)/u.exec(navigator.userAgent)?.[1],
    )

    note(
      [
        went ? 'SENT' : alone ? 'SENT LATER BY ITSELF' : 'STAYED',
        String(version),
        'kept once',
        where,
        'Enter ' + String(pressed - up) + ' ms after the window',
        says,
        ...(alone ? [] : ['second Enter: ' + (second ? 'sent' : 'STAYED')]),
      ].join('; '),
    )

    return went || alone
  }
  const round = async (times = Number(values.times)) => {
    const stayed = { Jobs: 0, Conversations: 0 }

    for (let i = 0; i < times; i++) {
      if (!(await once('Jobs', 'Old talk', job))) stayed.Jobs++
      if (!(await once('Conversations', 'Chat Agent', bot))) stayed.Conversations++
    }
    const version = await app!.page.evaluate(
      () => /Mexerica\w*\/([\d.]+)/u.exec(navigator.userAgent)?.[1],
    )

    passed(
      String(version) +
        ': stayed in the box, of ' +
        String(times) +
        ' starts each: Jobs ' +
        String(stayed.Jobs) +
        ', Conversations ' +
        String(stayed.Conversations),
    )
  }

  // The published app was measured already.
  await round(values.upgrade ? 1 : undefined)
  if (values.upgrade) {
    await close(app)
    execSync(values.upgrade, { stdio: 'inherit' })
    app = await launch(executable, stack.email, root)
    await app.page.getByRole('tab', { name: /^Conversations/ }).waitFor({ timeout: 120_000 })
    // What's new, once after an update.
    await app.page
      .getByRole('button', { name: 'Close', exact: true })
      .last()
      .click({ timeout: 30_000 })
      .catch(() => note('nothing new to close'))
    // Long enough for the app to have written it down before it is killed.
    await sleep(15_000)
    await round()
  }
} catch (error) {
  await fail(error)
} finally {
  if (app) await close(app).catch(() => {})
  await stopAll()
  endStores()
}
process.exit(failed() ? 1 : 0)
