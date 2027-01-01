// Mexerica: the published Desktop with an Agent, a conversation and a file; another build installed
// over it; all still there. Then the Agent goes to Pi with its history. Only the AI is simulated.
// node scripts/e2e/pi-installed-update.ts --app <installed> --upgrade "<command that installs over>"
import { execFileSync, execSync } from 'node:child_process'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'

import { must } from './binding-access-scenarios.ts'
import { dispatched } from './mexerica-ai-steps.ts'
import { drop, launch, openAgent, reload, shot, signIn, windows } from './pi-installed-app.ts'
import { startMoveAi } from './pi-installed-move-ai.ts'
import { checkScreen, connect, pressMove, say } from './pi-installed-move-app.ts'
import { carried, complete, INSTRUCTION, KEY, once, sameAi } from './pi-installed-move-checks.ts'
import { report } from './pi-installed-report.ts'
import { startServer } from './pi-installed-server.ts'
import { artifacts, stopAll } from './processes.ts'
import { agentOn } from './run-pi-common.ts'
import { close, openApp, profile, until } from './wikis-app-open.ts'

import type { Step } from './mexerica-ai-steps.ts'
import type { Json } from './run-pi-common.ts'
import type { Open } from './wikis-app-open.ts'

const { values } = parseArgs({ options: { app: { type: 'string' }, upgrade: { type: 'string' } } })
const executable = resolve(values.app!)
const FILE = 'notes-before-the-update.txt'
let app: Open | undefined
const { note, passed, fail, done, failed } = report(() => app)

try {
  note(`System: ${process.platform} ${process.arch}`)
  const server = await startServer({
    MEXERICA_ENGINE_ENABLED: 'true',
    MEXERICA_ENGINE_PI_MOVE: 'true',
  })
  const ai = await startMoveAi(['first', 'second'])
  const { stack, as } = server
  const runtimes = async () =>
    ((await as('GET', `/teams/${stack.teamId}/agent-runtimes?mexericaEngine=1`)).body as Json)
      .runtimes as Json[]
  const version = () =>
    app!.page.evaluate(() => /Mexerica\w*\/([\d.]+)/u.exec(navigator.userAgent)?.[1])

  process.env.MEXERICA_API_URL = stack.apiUrl
  const root = profile()

  app = await launch(executable, stack.email, root)
  await signIn(app)
  let { page } = app
  const before = await version()

  note(`installed: ${String(before)}`)
  await connect(page, stack.teamId, ai.baseUrl, KEY)
  const engine = await until(
    'the built-in AI to be online',
    async () =>
      (await runtimes()).find((r) => r.provider === 'mexerica-engine' && r.local?.signedIn),
    3 * 60_000,
  )
  const made = await as('POST', `/agent/bots?teamId=${stack.teamId}`, {
    title: 'Agent of before',
    runtimeId: engine.id,
    agentRuntime: 'mexerica-engine',
  })

  must(made.status === 201, `the Agent to be made, got ${made.text}`)
  const id = String((made.body as Json).sessionId)
  const agent = await agentOn(stack, engine.id, { id })
  const saved = await as(
    'PATCH',
    `/agent/conversations/${id}/instructions?teamId=${stack.teamId}`,
    {
      instructions: `Your instruction word is ${INSTRUCTION}.`,
    },
  )

  must(saved.status === 200, `the instructions to be saved, got ${saved.text}`)
  await agent.fullAccess(false)
  await reload(page)
  await openAgent(page, 'Agent of before')
  const talk = async (i: number, steps: Step[] = []) => {
    const from = ai.requests.length

    await say(page, agent, i, { before: steps, long: false })

    return ai.requests.slice(from)
  }

  for (const i of [1, 2, 3]) await talk(i)
  writeFileSync(join(artifacts, FILE), 'SAVED-BEFORE-THE-UPDATE\n')
  await drop(page, join(artifacts, FILE))
  await talk(4)
  note(`before: ${await checkScreen(page, [1, 2, 3, 4], [1, 2, 3, 4])}, and the file ${FILE}`)
  must((await page.getByText(FILE).count()) === 1, 'the file in the chat once')
  await shot(page, 'before-update')
  passed('the published app holds an Agent, a conversation and a file')

  await close(app)
  app = undefined
  note(`installing over it: ${values.upgrade!}`)
  execSync(values.upgrade!, { stdio: 'inherit' })

  app = await openApp(executable, stack.apiUrl, artifacts, {
    name: 'updated',
    email: stack.email,
    root,
    port: 19_337,
    realHome: process.platform === 'darwin',
  })
  page = app.page
  await page
    .getByRole('tab', { name: /^Conversations/ })
    .waitFor({ timeout: 2 * 60_000 })
    .catch((error: unknown) => {
      // A white window says nothing: keep what the Mac's screen shows and whether it is asking.
      if (process.platform === 'darwin') {
        execFileSync('screencapture', ['-x', join(artifacts, 'mac-screen.png')])
        const asking = execSync('pgrep -lf SecurityAgent || true', { encoding: 'utf8' }).trim()

        note(`processes asking on this Mac: ${asking || 'none'}`)
      }
      throw error
    })
  const after = await version()

  note(`after installing over: ${String(after)}`)
  must(after !== before, 'another version to be running')
  passed('the account is still signed in, without asking')
  // The first start of a new version tells what is new, over the app.
  const news = page.getByRole('button', { name: 'Close', exact: true }).last()

  await news.waitFor({ timeout: 30_000 }).then(
    () => news.click(),
    () => {},
  )
  await openAgent(page, 'Agent of before')
  note(`after: ${await checkScreen(page, [1, 2, 3, 4], [1, 2, 3, 4])}`)
  must((await page.getByText(FILE).count()) === 1, 'the file still in the chat once')
  await shot(page, 'after-update')
  passed('the Agent, its conversation and the file are there')

  await until('the built-in AI to be online again', async () =>
    (await runtimes()).find((r) => r.id === engine.id && r.local?.signedIn),
  )
  const answered = await talk(5)

  sameAi(answered)
  once(answered)
  passed('the key still works: the same key and model answer')
  await pressMove(page, 'Switch to Pi')
  await until(
    'the Agent on Pi',
    async () => (await agent.read()).runtimeId !== engine.id,
    3 * 60_000,
  )
  // Message 4, the one with the file, is the seventh post of the chat.
  const readFile4 = dispatched('channel_read', {
    label: 'Read the file',
    channelId: '{{channelId ([0-9a-f-]+)}}',
    before: 7,
    limit: 1,
  })
  const onPi = await talk(6, [readFile4])
  const got = carried(onPi[0]!)
  const plain = JSON.stringify(onPi[0]!.messages).replaceAll('\\', '')
  const told = plain.includes('"files": 1')

  note(
    `on Pi: ${String(got.sent.distinct - 1)} of 5 messages and ${String(got.replies.distinct)} of 5 answers reached the AI, with word of the file: ${String(told)}`,
  )
  sameAi(onPi)
  once(onPi)
  must(complete(got, [5, 5]) && told, 'Pi to get the whole history, the file mentioned in it')
  const copies = readdirSync(root, { recursive: true, encoding: 'utf8' }).filter((path) =>
    path.endsWith(FILE),
  )

  note(`the file, fetched by Pi after the update: ${String(copies.length)} copy on this computer`)
  must(
    copies.some((path) => readFileSync(join(root, path), 'utf8') === 'SAVED-BEFORE-THE-UPDATE\n'),
    'Pi to read the file of before the update',
  )
  passed('Pi fetches the file of before the update, with its content')
  note(`on Pi: ${await checkScreen(page, [1, 2, 3, 4, 5, 6], [1, 2, 3, 4, 5, 6])}`)
  passed('Pi answers with the history of before the update')
  note(`${failed() ? 'SOME FAILED, passed' : 'ALL PASSED:'} ${String(done.length)} steps`)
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
