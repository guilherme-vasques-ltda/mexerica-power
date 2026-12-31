// The released Desktop, unmodified, while the server is swapped behind the local proxy (MEP-2656).
// E2E_OLD_DESKTOP points to the executable of an extracted official Linux AppImage.
import { randomUUID } from 'node:crypto'
import { mkdirSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

import { chromium } from 'playwright-core'

import { agentLog } from './agent-log.ts'
import { fixtureRuntimeId } from './backend-log.ts'
import { client } from './binding-access-scenarios.ts'
import { artifacts, freePorts, signalGroup, spawn, stopAll, until } from './processes.ts'
import { signInScenarios } from './sign-in-scenarios.ts'
import { startStack } from './stack.ts'
import { send } from './ui.ts'

const { MongoClient } = (await import(
  resolve(import.meta.dirname, '../../apps/backend/node_modules/mongodb')
)) as typeof import('mongodb')
const binary = process.env.E2E_OLD_DESKTOP
const SWAPS = Number(process.env.SWAPS ?? 3)
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms))
const WORK_MS = [0, 3_000, 12_000, 25_000]

if (!binary) throw new Error('Set E2E_OLD_DESKTOP to the official extracted Desktop executable')
let failed = false

try {
  const stack = await startStack({ redis: true, proxy: true })
  const [port] = await freePorts(1)
  const profile = mkdtempSync(join(tmpdir(), 'mexerica-smoke-'))
  const bundle = join(artifacts, 'empty-local-bundle')

  // The app's own smoke mode, on a throwaway profile: without it the installed app takes no debugger.
  for (const dir of ['home', 'app-data/Mexerica', 'session-data'])
    mkdirSync(join(profile, dir), { recursive: true, mode: 0o700 })
  mkdirSync(bundle, { recursive: true })
  spawn(
    'released-desktop',
    [
      binary,
      '--no-sandbox',
      '--remote-debugging-address=127.0.0.1',
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${join(profile, 'app-data/Mexerica')}`,
    ],
    {
      env: {
        NUPHOS_E2E: '1',
        MEXERICA_SMOKE_HOME: profile,
        NUPHOS_API_URL: stack.apiUrl,
        NUPHOS_CLI_CONFIG: join(profile, 'cli.yaml'),
        NUPHOS_LOCAL_RUNTIME_DIR: bundle,
      },
    },
  )
  const cdp = `http://127.0.0.1:${port}`

  await until('the app', async () => (await fetch(`${cdp}/json/version`)).ok, 90_000)
  const browser = await chromium.connectOverCDP(cdp)
  const window = () =>
    browser
      .contexts()
      .flatMap((context) => context.pages())
      .find((candidate) => candidate.url().startsWith('app://./index.html'))

  await until('the app window', async () => window(), 60_000)
  const page = window()!
  const shot = (name: string) => page.screenshot({ path: join(artifacts, `${name}.png`) })

  try {
    page.setDefaultTimeout(30_000)
    await page.waitForLoadState('domcontentloaded')
    await page.evaluate(() => localStorage.setItem('nuphos.locale', 'en'))
    await page.reload()
    await signInScenarios[1]!.run(page, stack)
    const api = client(stack.apiUrl, stack.token)
    const NAME = 'Swap Agent'
    const made = await api('POST', '/agent/bots', {
      teamId: stack.teamId,
      title: NAME,
      avatar: '07-ada',
      agentRuntime: 'claude-code',
      runtimeId: await fixtureRuntimeId(stack),
    })
    const { sessionId } = made.body as { sessionId: string }

    await api('PUT', '/agent/auto-mode/bypass', { sessionId, bypass: false })
    await page.getByRole('tab', { name: /^Conversations/ }).click()
    await page.locator('[data-sidebar-row]').filter({ hasText: NAME }).first().click()
    await page.locator(`[aria-placeholder="Message ${NAME}"]`).waitFor()
    const mongo = await new MongoClient(stack.mongoUri).connect()
    const rows = mongo.db('nuphos_e2e').collection('agent_messages')
    const seen: Record<string, unknown>[] = []
    let stopped = false

    // One person at the window: writes, approves on the card, waits to read the answer.
    const person = async () => {
      for (let turn = 0; !stopped; turn++) {
        const marker = `E2E_DELIVERY:app-t${String(turn)}x`
        const work = WORK_MS[turn % WORK_MS.length]
        const approval = turn % 3 === 1
        const at = Date.now()

        await send(
          page,
          `Work ${approval ? 'E2E_PERMISSION_TITLED' : ''} E2E_WORK_MS=${String(work)} ${marker}`,
        )
        let clicks = 0

        if (approval) {
          const button = page
            .getByRole('button', { name: 'Approve once', exact: true })
            .filter({ visible: true })
            .first()

          await button.waitFor({ timeout: 90_000 })
          while (
            !agentLog(stack).some((e) => e.marker === marker && e.event === 'permission-allow') &&
            clicks < 20
          ) {
            clicks++
            await button.click({ timeout: 5_000 }).catch(() => {})
            await sleep(3_000)
          }
        }
        const read = await page
          .getByText(`ACK ${marker}`)
          .first()
          .waitFor({ timeout: 150_000 })
          .then(
            () => true,
            () => false,
          )

        if (!read) await shot(`unread-${String(turn)}`)
        seen.push({ marker, approval, clicks, read, waitMs: Date.now() - at - work })
        await sleep(300 + Math.random() * 1_500)
      }
    }
    const talking = person()
    let current = stack.firstBackend

    await sleep(12_000)
    for (let swap = 1; swap <= SWAPS; swap++) {
      const at = Date.now()
      const server = stack.startBehindProxy()

      await until(
        'the next server',
        async () => (await fetch(`${server.url}/health/ready`)).ok,
        120_000,
      )
      await sleep(2_500)
      const old = current
      const exited = new Promise<void>((done) => old.once('exit', () => done()))

      signalGroup(old, 'SIGTERM')
      current = server.child
      await sleep(1_000)
      await shot(`during-swap-${String(swap)}`)
      await exited
      console.log(`STEP swap ${String(swap)} ${String(Math.round((Date.now() - at) / 1000))}s`)
      await sleep(15_000)
    }
    stopped = true
    await talking
    const count = (marker: string, event: string) =>
      agentLog(stack).filter((e) => e.marker === marker && e.event === event).length
    const stored = await rows.find({ sessionId }).toArray()

    for (const one of seen) {
      const marker = one.marker as string
      const said = (role: string, text: string) =>
        stored.filter((r) => r.role === role && JSON.stringify(r.parts).includes(text)).length
      const facts = {
        ...one,
        stored: said('user', marker),
        started: count(marker, 'start'),
        finished: count(marker, 'finish'),
        answered: said('assistant', `ACK ${marker}`),
        ...(one.approval ? { allowed: count(marker, 'permission-allow') } : {}),
      }
      const good =
        one.read &&
        facts.stored === 1 &&
        facts.started === 1 &&
        facts.finished === 1 &&
        facts.answered === 1 &&
        (!one.approval || (facts.allowed === 1 && one.clicks === 1))

      if (!good) failed = true
      console.log(`${good ? 'ok   ' : 'WRONG'} ${JSON.stringify(facts)}`)
    }
    const text = await page.locator('body').innerText()

    console.log(
      `NOTICES ${JSON.stringify(text.match(/(Turn failed|offline|Interrupted|Reconnect|went wrong)[^\n]*/g) ?? [])}`,
    )
    console.log(`RESULT messages=${String(seen.length)} swaps=${String(SWAPS)} id=${randomUUID()}`)
    await mongo.close()
  } finally {
    await shot('last')
  }
} catch (error) {
  failed = true
  console.error(error)
} finally {
  await stopAll()
}
process.exit(failed ? 1 : 0)
