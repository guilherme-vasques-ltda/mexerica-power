// `node --experimental-strip-types scripts/e2e/run-desktop-return.ts`: the Desktop quits, and
// then crashes, with a Task open over its Bot's chat. Each new process on the same profile
// returns to that chat and that Task, and no turn runs because of it.
import { readFileSync, readlinkSync } from 'node:fs'
import { join } from 'node:path'

import { agentEvents } from './agent-log.ts'
import { startDesktop } from './desktop.ts'
import { artifacts, freePorts, stopAll, until } from './processes.ts'
import { startStack } from './stack.ts'

import type { Desktop } from './desktop.ts'
import type { Stack } from './stack.ts'
import type { Page } from 'playwright-core'

type Pane = { sessionId: string | null; taskSessionId?: string }

async function signIn(page: Page, stack: Stack) {
  await page.evaluate(() => localStorage.setItem('nuphos.locale', 'pt-BR'))
  await page.reload()
  // The stack signed in with a code of its own; this window asks for another.
  const used = stack.signInCode(stack.email)

  await page.locator('input[type=email]').fill(stack.email)
  await page.keyboard.press('Enter')
  const code = page.locator('input[placeholder="000000"]')

  await code.waitFor()
  await until('a new sign-in code', async () => stack.signInCode(stack.email) !== used)
  await code.fill(stack.signInCode(stack.email) ?? '')
  const documents = page.getByRole('checkbox')

  await documents.first().waitFor()
  for (const document of await documents.all()) await document.check()
  await page.getByRole('button', { name: 'Aceitar e continuar' }).click()
}

async function openTask(page: Page, stack: Stack) {
  const finished = (marker: string) =>
    until(`the Bot to finish ${marker}`, async () =>
      agentEvents(stack).includes(`finish E2E_DELIVERY:${marker}`),
    )

  await page.getByRole('button', { name: /^Criar do zero/ }).click()
  await page.getByRole('textbox', { name: 'Nome do Bot' }).fill('Bot fictício')
  await page.getByRole('button', { name: 'Criar', exact: true }).click()
  await finished('missing')
  await page.locator('[contenteditable=true]:visible').first().click()
  await page.keyboard.type('Organize a agenda fictícia da semana. E2E_DELIVERY:agenda')
  await page.keyboard.press('Enter')
  await finished('agenda')
  await page.getByRole('button', { name: 'Detalhes do Bot' }).first().click()
  await page
    .getByRole('complementary')
    .getByRole('button', { name: 'Tarefa', exact: true })
    .first()
    .click()
}

function saved({ profile }: Desktop): Pane | undefined {
  const { windows } = JSON.parse(readFileSync(join(profile, 'window-session.json'), 'utf8')) as {
    windows: { surface?: { panes: Record<string, Pane> } }[]
  }

  return Object.values(windows[0]?.surface?.panes ?? {})[0]
}

/** Quits as the app's own menu does: only its main process is told, and it saves and closes the rest. */
async function quit(app: Desktop) {
  const pid = Number(readlinkSync(join(app.profile, 'SingletonLock')).split('-').at(-1))

  process.kill(pid, 'SIGTERM')
  await until(
    'the app to quit',
    async () => {
      try {
        process.kill(pid, 0)

        return false
      } catch {
        return true
      }
    },
    20_000,
  )
  await app.stop()
}

const backToChat = ({ page }: Desktop) => page.getByRole('button', { name: 'Voltar para o chat' })
const turnsOf = (stack: Stack) =>
  agentEvents(stack)
    .filter((event) => /^(?:start|finish)\b/u.test(event))
    .join(', ')

let desktop: Desktop | undefined
let failed = false

try {
  console.log(`Artifacts: ${artifacts}`)
  const stack = await startStack()
  const [vitePort] = await freePorts(1)
  // One profile and one origin, so each start is the same installed app opening again.
  const open = async () => {
    const app = await startDesktop(stack.apiUrl, { suffix: 'e2e-return', vitePort })

    app.page.setDefaultTimeout(30_000)

    return app
  }

  desktop = await open()
  await signIn(desktop.page, stack)
  await openTask(desktop.page, stack)
  for (const notice of await desktop.page.getByLabel('Dispensar').all())
    await notice.click({ timeout: 2_000 }).catch(() => {})
  await until('the open Task to be saved', async () => saved(desktop!)?.taskSessionId, 10_000)
  await desktop.page.waitForTimeout(2_000)
  await desktop.page.screenshot({ path: `${artifacts}/return-before.png` })
  const place = JSON.stringify(saved(desktop))
  const turns = turnsOf(stack)

  console.log(`Left at ${place} after ${turns}`)
  for (const [end, theme] of [
    ['quit', 'light'],
    ['quit', 'dark'],
    // Killed, Chromium may drop its own last writes; the saved place does not depend on them.
    ['crash', 'dark'],
  ] as const) {
    await desktop.page.evaluate((value) => localStorage.setItem('atlas.theme', value), theme)
    await (end === 'quit' ? quit(desktop) : desktop.crash())
    desktop = await open()
    await backToChat(desktop).waitFor()
    for (const notice of await desktop.page.getByLabel('Dispensar').all())
      await notice.click({ timeout: 2_000 }).catch(() => {})
    // Long enough for anything a return might wrongly start to reach the agent.
    await desktop.page.waitForTimeout(10_000)
    await desktop.page.screenshot({ path: `${artifacts}/return-after-${end}-${theme}.png` })
    if (JSON.stringify(saved(desktop)) !== place)
      throw new Error(`After ${end} the app is at ${JSON.stringify(saved(desktop))}`)
    if (turnsOf(stack) !== turns) throw new Error(`Returning after ${end} ran a turn`)
    console.log(`Returned to the same chat and Task after ${end}; no turn ran`)
  }
  await backToChat(desktop).click()
  await until('leaving the Task to be saved', async () => !saved(desktop!)?.taskSessionId, 10_000)
} catch (err) {
  console.error(err)
  failed = true
  await desktop?.close()
} finally {
  await stopAll()
}
process.exit(failed ? 1 : 0)
