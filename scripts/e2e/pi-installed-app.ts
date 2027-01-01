// Mexerica: what pi-installed.ts does with the installed app: its screen and its processes.
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { appendFileSync, existsSync, readFileSync } from 'node:fs'
import { userInfo } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import { must } from './binding-access-scenarios.ts'
import { dispatched, steps } from './mexerica-ai-steps.ts'
import { artifacts, signInCode } from './processes.ts'
import { turnRequests } from './run-pi-common.ts'
import { close, openApp, until } from './wikis-app-open.ts'

import type { Step } from './mexerica-ai-steps.ts'
import type { Agent, Json } from './run-pi-common.ts'
import type { Open } from './wikis-app-open.ts'
import type { Page } from 'playwright-core'

export const windows = process.platform === 'win32'
/** A Mac finds its keychain in the computer's own home, so only there it is kept. */
export const realHome = process.platform === 'darwin'

/** The command lines of every process on this computer. */
export const processes = () =>
  windows
    ? execFileSync(
        'powershell',
        [
          '-NoProfile',
          '-Command',
          'Get-CimInstance Win32_Process | ForEach-Object { $_.CommandLine }',
        ],
        { encoding: 'utf8', maxBuffer: 32 << 20 },
      )
    : execFileSync('ps', ['-Aww', '-o', 'args='], { encoding: 'utf8', maxBuffer: 32 << 20 })

/** The shells and the command with who started each, to show what a Stop left behind. */
const family = () =>
  windows
    ? execFileSync(
        'powershell',
        [
          '-NoProfile',
          '-Command',
          "Get-CimInstance Win32_Process | Where-Object Name -match '^(sleep|bash|sh|node|Mexerica|taskkill)\\.exe$' | ForEach-Object { '{0} from {1} {2} {3}' -f $_.ProcessId, $_.ParentProcessId, $_.Name, ($_.CommandLine -replace '^(.{0,160}).*', '$1') }",
        ],
        { encoding: 'utf8', maxBuffer: 32 << 20 },
      )
    : execFileSync('ps', ['-Aww', '-o', 'pid=,ppid=,args='], { encoding: 'utf8' })
        .split('\n')
        .filter((line) => /sleep|bash/.test(line))
        .join('\n')

/** So a command a Stop left behind does not disturb the next steps. */
const endSleeping = () => {
  const [tool, ...args] = windows
    ? ['taskkill', '/F', '/IM', 'sleep.exe']
    : ['pkill', '-f', 'sleep 300\\.0417']

  execFileSync(tool!, args, { stdio: 'ignore' })
}

const sleeping = () =>
  processes()
    .split(/\r?\n/)
    .filter((line) => /sleep(\.exe"?)?\s+300\.0417\s*$/.test(line))
/** Processes started from the installed app's folder. */
const ofTheApp = (executable: string) => {
  const folder = realHome ? resolve(dirname(executable), '..') : dirname(executable)

  return processes()
    .split(/\r?\n/)
    .filter((line) => line.includes(folder) && !line.includes('-installed.ts'))
}

let shots = 0

export const shot = (page: Page, name: string) =>
  page
    .screenshot({ path: join(artifacts, `${String(++shots).padStart(2, '0')}-${name}.png`) })
    .catch(() => {})

/** A call into a window that is loading again may never be answered: this one gives up. */
const within = <T>(ms: number, call: Promise<T>) =>
  Promise.race([
    call,
    sleep(ms).then(() => {
      throw new Error('the window did not answer')
    }),
  ])

export async function reload(page: Page) {
  await page.evaluate(() => {
    Object.assign(window, { before: true })
    setTimeout(() => location.reload())
  })
  await until('the window to load again', () =>
    within(
      5000,
      page.evaluate(() => !('before' in window)),
    ),
  )
}

export async function signIn({ page, email }: Open) {
  await page.locator('input[type=email]').waitFor()
  await page.evaluate(() => localStorage.setItem('nuphos.locale', 'en'))
  await reload(page)
  await page.locator('input[type=email]').fill(email)
  const first = signInCode(email)

  await page.keyboard.press('Enter')
  const field = page.locator('input[placeholder="000000"]')

  await field.waitFor()
  await field.fill(
    await until('the sign-in code', async () => {
      const code = signInCode(email)

      return code !== first ? code : undefined
    }),
  )
  const accept = page.getByRole('button', { name: 'Accept and continue' })
  const home = page.getByRole('tab', { name: /^Conversations/ })

  await accept.or(home).first().waitFor({ timeout: 90_000 })
  if (await accept.isVisible()) {
    for (const box of await page.getByRole('checkbox').all()) await box.check()
    await accept.click()
  }
  await home.waitFor({ timeout: 90_000 })
}

let openedAt = Date.now()

export async function openAgent(page: Page, title: string) {
  await page.getByRole('tab', { name: /^Conversations/ }).click()
  await page.locator('[data-sidebar-row]').filter({ hasText: title }).first().click()
  await page.getByRole('textbox', { name: 'Message' }).waitFor()
  openedAt = Date.now()
}

export async function type(page: Page, text: string) {
  const box = page.getByRole('textbox', { name: 'Message' })

  await box.click()
  await page.keyboard.insertText(text)
  const open = Date.now() - openedAt

  await page.keyboard.press('Enter')
  // A chat still opening can ignore Enter: as a person would, press it again while the text is there.
  for (let i = 0; i < 10; i++) {
    await sleep(1500)
    if (!(await box.first().textContent())?.includes(text.slice(0, 20))) return
    const version = await page.evaluate(
      () => /Mexerica\w*\/([\d.]+)/u.exec(navigator.userAgent)?.[1],
    )
    const line = `Enter ${String(i + 2)} on ${String(version)}: the first was pressed ${String(open)} ms after the chat opened, for ${text.slice(0, 20)}`

    console.log(line)
    appendFileSync(join(artifacts, 'second-enter.log'), `${line}\n`)
    await page.keyboard.press('Enter')
  }
  throw new Error('the message stayed in its box')
}

/** A file dragged onto the composer, as from the Finder or Explorer. */
export async function drop(page: Page, file: string) {
  const box = (await page.getByRole('textbox', { name: 'Message' }).boundingBox())!
  const cdp = await page.context().newCDPSession(page)
  const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 }

  for (const kind of ['dragEnter', 'dragOver', 'drop'] as const)
    await cdp.send('Input.dispatchDragEvent', {
      type: kind,
      ...at,
      data: { items: [], files: [file], dragOperationsMask: 1 },
    })
  await page.getByText(file.split(/[\\/]/).at(-1)!).first().waitFor()
}

/** The Agent answers in its channel, as its instructions tell it to. */
export const post = (text: string): Step =>
  dispatched('channel_post', { label: 'Reply', channelId: '{{channelId ([0-9a-f-]+)}}', text })

/** One message typed in the app, with every card it draws answered on screen. */
export async function turn(
  page: Page,
  agent: Agent,
  say: string,
  list: Step[],
  { decision = 'allow' as 'allow' | 'reject', name = 'turn' } = {},
) {
  const marker = `PI-${randomUUID().slice(0, 8)}`
  const button = decision === 'allow' ? 'Approve once' : 'Deny'
  let cards = 0

  const answer = `answered ${marker}`

  await type(page, steps(`${say} ${marker}`, [...list, post(answer), { text: 'ok' }]))
  await until(
    `the turn "${say}" to answer`,
    async () => {
      const card = page.locator('[data-decision-card]').filter({ visible: true }).first()
      const press = card.getByRole('button', { name: button, exact: true })

      if (await press.isVisible()) {
        await shot(page, `${name}-card`)
        // The card ignores a click in its first second.
        await sleep(1200)
        await press.click()
        cards++
        await press.waitFor({ state: 'hidden' })
      }

      return page.getByText(answer, { exact: true }).first().isVisible()
    },
    2 * 60_000,
  )
  await agent.idle()
  await shot(page, name)
  const sent = turnRequests(marker)

  return { marker, cards, sent, last: sent.at(-1)! }
}

/** Every tool result the model was sent: the last one is the answer it posted. */
export const result = (request: Json) =>
  JSON.stringify((request.messages as Json[]).filter((m) => m.role === 'tool'))

/** What an app ended by force leaves behind can hold its debugging port, so each one has its own. */
let port = 19321

export async function launch(executable: string, email: string, root: string) {
  const app = await openApp(executable, process.env.MEXERICA_API_URL!, artifacts, {
    name: 'pi',
    email,
    root,
    port: port++,
    realHome,
  })
  // On a small screen a notice covers the composer until it is dismissed.
  const notice = app.page
    .getByRole('region', { name: 'Notifications' })
    .getByLabel('Dismiss', { exact: true })
    .first()

  await app.page.addLocatorHandler(notice, () => notice.click())

  return app
}

export async function quit(app: Open, executable: string) {
  const closed = await close(app)

  await until(
    'every process of the app to end',
    async () => ofTheApp(executable).length === 0,
    30_000,
  ).catch(() => {
    throw new Error(`the app left processes behind:\n${ofTheApp(executable).join('\n')}`)
  })

  return closed
}

/** Stop on screen, while an approved command runs. */
export async function stopCommand(page: Page, agent: Agent) {
  await type(
    page,
    steps('Wait', [{ tool: 'bash', args: { command: 'sleep 300.0417' } }, { text: 'PI-NEVER' }]),
  )
  const approve = page.locator('[data-decision-card]').getByRole('button', { name: 'Approve once' })

  await approve.waitFor({ timeout: 90_000 })
  await sleep(1200)
  await approve.click()
  await until('the command to run', async () => sleeping().length > 0, 90_000)
  await shot(page, 'running')
  const before = family()

  await page.getByRole('button', { name: 'Stop', exact: true }).click()
  await agent.idle()
  await until('no sleeping process left', async () => sleeping().length === 0, 30_000).catch(() => {
    const after = family()

    endSleeping()
    throw new Error(`Stop left the command running. Before:\n${before}\nAfter:\n${after}`)
  })
  await shot(page, 'stopped')
}

/** Runs one command that says where its Bash is, and whether the app had to download one. */
async function bashUsed(page: Page, agent: Agent, file: string) {
  const ran = await turn(
    page,
    agent,
    'Which Bash is this',
    [{ tool: 'bash', args: { command: 'echo "ROOT=$(cygpath -m /)" > bash-used.txt' } }],
    { name: 'bash' },
  )

  must(ran.cards === 1, `one card for the command, got ${String(ran.cards)}`)

  return {
    used: readFileSync(file, 'utf8').trim(),
    downloaded: existsSync(join(userInfo().homedir, 'AppData', 'Local', 'Mexerica', 'git')),
  }
}

export async function ownBash(page: Page, agent: Agent, file: string) {
  const { used, downloaded } = await bashUsed(page, agent, file)

  must(!used.includes('/Mexerica/') && !downloaded, `the computer's own Bash first, got ${used}`)

  return used
}

export async function downloadedBash(page: Page, agent: Agent, file: string) {
  const { used, downloaded } = await bashUsed(page, agent, file)

  must(used.includes('/Mexerica/git/') && downloaded, `the downloaded Bash, got ${used}`)

  return used
}
