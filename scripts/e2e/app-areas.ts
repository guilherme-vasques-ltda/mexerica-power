// Mexerica: the installed Desktop used as a person uses it, with an invented account and a simulated AI. On a
// disposable computer, with the system keyring open, which the Vault needs:
// node --experimental-strip-types scripts/e2e/app-areas.ts --app <executable> [--only jobs,settings]
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'

import { OFFICIAL_API_URL } from '../../apps/backend/src/mexerica/product-urls.ts'

import { ANSWERS, AREAS } from './app-areas-steps.ts'
import { noticesClear } from './app-notices.ts'
import { launch, signIn } from './pi-installed-app.ts'
import { startServer } from './pi-installed-server.ts'
import { artifacts, stopAll } from './processes.ts'
import { close, profile, until } from './wikis-app-open.ts'

import type { AreaContext } from './app-areas-steps.ts'
import type { Json } from './run-pi-common.ts'

const { values } = parseArgs({ options: { app: { type: 'string' }, only: { type: 'string' } } })
const executable = resolve(values.app!)
const only = values.only?.split(',')
const unknown = only?.filter((id) => !AREAS.some((area) => area.id === id)) ?? []

if (unknown.length > 0)
  throw new Error(
    `No area ${unknown.join(', ')}; there are ${AREAS.map(({ id }) => id).join(', ')}`,
  )

type Result = { area: string; passed: boolean; seconds: number; steps: string[]; error?: string }
const results: Result[] = []

mkdirSync(artifacts, { recursive: true })
const server = await startServer({
  MEXERICA_E2E_ANSWERS: JSON.stringify(ANSWERS),
  // Reports to the Mexerica team are taken only at its own address; none is ever sent from here.
  MEXERICA_PUBLIC_BACKEND_URL: OFFICIAL_API_URL,
  MEXERICA_SUPPORT_LINEAR_API_KEY: 'e2e-no-key',
  MEXERICA_SUPPORT_LINEAR_TEAM_ID: 'e2e-no-team',
})

process.env.MEXERICA_API_URL = server.stack.apiUrl
const root = profile()
const context: AreaContext = {
  app: await launch(executable, server.stack.email, root),
  server,
  reopen: async () => {
    await close(context.app)
    context.app = await launch(executable, server.stack.email, root)
  },
  step: async () => {},
}

/** One area as it goes in results.md. */
function written({ area, passed, seconds, steps, error }: Result) {
  const list = steps.map((step, index) => `${String(index + 1)}. ${step}`)
  const title = `## ${area}: ${passed ? 'passed' : 'FAILED'} (${String(seconds)} s)`

  return [title, '', ...list, '', ...(error ? [error, ''] : [])].join('\n')
}

async function prove(name: string, run: () => Promise<unknown>) {
  const from = Date.now()
  const steps: string[] = []
  // Beside each picture, the names on screen: what the next step is written with.
  const shot = async (file: string) => {
    const { page } = context.app

    await page.screenshot({ path: join(artifacts, `${file}.png`) }).catch(() => {})
    const names = await page
      .locator('body')
      .ariaSnapshot()
      .catch(() => '')

    writeFileSync(join(artifacts, `${file}.txt`), names)
  }

  context.step = async (what, action) => {
    steps.push(what)
    console.log(`  ${what}`)
    await action()
    await noticesClear(context.app.page)
    await shot(`${name}-${String(steps.length)}`)
  }
  let error: string | undefined

  await run().catch(async (reason: unknown) => {
    error = String(reason)
    await shot(`${name}-failure`)
    // The next area starts from a window this one left nothing open in.
    if (name !== 'sign-in') await context.reopen()
  })
  const seconds = Math.round((Date.now() - from) / 1000)

  results.push({ area: name, passed: !error, seconds, steps, error })
  console.log(`${error ? 'FAIL' : 'PASS'} ${name} (${String(seconds)} s) ${error ?? ''}`)
}

try {
  // Every other area needs the account, so without this one it is only the way in.
  if (!only || only.includes('sign-in'))
    await prove('sign-in', () => AREAS.find(({ id }) => id === 'sign-in')!.run(context))
  else await signIn(context.app)
  await until(
    'the AI of the installed app to be ready',
    async () => {
      const path = `/teams/${server.stack.teamId}/agent-runtimes`
      const { runtimes } = (await server.as('GET', path)).body as Json

      return (runtimes as Json[]).some((r) => r.provider === 'pi' && r.local?.mexericaAi)
    },
    5 * 60_000,
  )
  for (const area of AREAS)
    if (area.id !== 'sign-in' && (!only || only.includes(area.id)))
      await prove(area.id, () => area.run(context))
} finally {
  writeFileSync(join(artifacts, 'results.md'), results.map(written).join('\n'))
  await close(context.app)
  await stopAll()
}
process.exit(results.length > 0 && results.every(({ passed }) => passed) ? 0 : 1)
