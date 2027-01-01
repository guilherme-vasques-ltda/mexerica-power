// Mexerica: the installed Desktop with the Pi it ships, on screen, against pi-installed-server.ts.
// On a disposable computer: node scripts/e2e/pi-installed.ts --app <executable> [--only bash].
// E2E_ARTIFACTS keeps logs and screenshots; MONGOD and RUSTFS name the two stores.
import { execFileSync } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { userInfo } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'

import { must } from './binding-access-scenarios.ts'
import {
  drop,
  launch,
  openAgent,
  quit,
  realHome,
  reload,
  result,
  shot,
  signIn,
  stopCommand,
  turn,
  windows,
} from './pi-installed-app.ts'
import { connectGoogle, fakeGoogle, sendPdf } from './pi-installed-files.ts'
import { startServer } from './pi-installed-server.ts'
import { artifacts, stopAll } from './processes.ts'
import { agentOn, pass, requests } from './run-pi-common.ts'
import { close, profile, until } from './wikis-app-open.ts'

import type { Json } from './run-pi-common.ts'
import type { Open } from './wikis-app-open.ts'

const { values } = parseArgs({ options: { app: { type: 'string' }, only: { type: 'string' } } })
const executable = resolve(values.app!)
const resources = join(dirname(executable), realHome ? '../Resources' : 'resources')
const done: string[] = []

const note = (what: string) => {
  console.log(what)
  appendFileSync(join(artifacts, 'passos.log'), `${what}\n`)
}
const passed = (what: string) => {
  done.push(what)
  pass(what)
  appendFileSync(join(artifacts, 'passos.log'), `PASS ${what}\n`)
}

mkdirSync(artifacts, { recursive: true })
let app: Open | undefined
let failed = false

try {
  note(`System: ${process.platform} ${process.arch}; app: ${executable}`)
  const server = await startServer()
  const { stack } = server

  process.env.MEXERICA_API_URL = stack.apiUrl
  const root = profile()

  app = await launch(executable, stack.email, root)
  await signIn(app)
  await shot(app.page, 'signed-in')
  const runtimes = async () =>
    ((await server.as('GET', `/teams/${stack.teamId}/agent-runtimes`)).body as Json)
      .runtimes as Json[]
  const pi = await until(
    'the Pi of the installed app to be ready with Mexerica AI',
    async () =>
      (await runtimes()).find((r) => r.provider === 'pi' && r.local?.online && r.local.mexericaAi),
    5 * 60_000,
  )
  const userId = String(pi.local.ownerUserId)
  const agentHome = join(root, 'app-data', 'Mexerica', 'local-runtime')
  const workspace = join(agentHome, 'users', userId, 'workspace')
  const at = (name: string) => join(workspace, name)
  const agent = await agentOn(stack, pi.id)

  await reload(app.page)
  await openAgent(app.page, 'Pi Agent')
  passed('the installed app offers its own Pi, ready, and an Agent on it opens')
  mkdirSync(workspace, { recursive: true })

  if (values.only === 'bash') {
    const ran = await turn(
      app.page,
      agent,
      'Which Bash is this',
      [
        {
          tool: 'bash',
          args: { command: 'echo "ROOT=$(cygpath -m /)" > bash-used.txt; cat bash-used.txt' },
        },
      ],
      { name: 'bash' },
    )

    must(ran.cards === 1, `one card, got ${String(ran.cards)}`)
    const used = readFileSync(at('bash-used.txt'), 'utf8').trim()
    const fetched = join(userInfo().homedir, 'AppData', 'Local', 'Mexerica', 'git')

    note(`${used}; downloaded folder exists: ${String(existsSync(fetched))}`)
    must(
      used.includes('/Mexerica/git/') && existsSync(fetched),
      'the downloaded Bash to be the one used',
    )
    passed('with no Git the app downloads a portable Bash and the command runs with it')
  } else {
    writeFileSync(at('notes.txt'), 'NOTE-CONTENT-ONE\n')
    const read = await turn(
      app.page,
      agent,
      'Read the notes',
      [{ tool: 'read', args: { path: 'notes.txt' } }],
      { name: 'read' },
    )

    must(read.cards === 0 && result(read.last).includes('NOTE-CONTENT-ONE'), 'the file to be read')
    passed('a file is read without a card')
    const edited = await turn(
      app.page,
      agent,
      'Edit the notes',
      [
        {
          tool: 'edit',
          args: {
            path: 'notes.txt',
            edits: [{ oldText: 'NOTE-CONTENT-ONE', newText: 'NOTE-EDITED' }],
          },
        },
      ],
      { name: 'edit' },
    )

    must(edited.cards === 1, `one card for the edit, got ${String(edited.cards)}`)
    must(readFileSync(at('notes.txt'), 'utf8').includes('NOTE-EDITED'), 'the file to be edited')
    passed('a file is edited after Approve once on screen')
    const ran = await turn(
      app.page,
      agent,
      'Run a command',
      [{ tool: 'bash', args: { command: 'echo made-by-pi > made.txt' } }],
      { name: 'command' },
    )

    must(ran.cards === 1 && existsSync(at('made.txt')), 'the approved command to run')
    passed('a command runs after Approve once')
    const refused = await turn(
      app.page,
      agent,
      'Refused command',
      [{ tool: 'bash', args: { command: 'echo no > refused.txt' } }],
      { decision: 'reject', name: 'refused' },
    )

    must(refused.cards === 1 && !existsSync(at('refused.txt')), 'the refused command not to run')
    passed('a refused command does not run')
    if (windows) {
      await turn(
        app.page,
        agent,
        'Which Bash is this',
        [{ tool: 'bash', args: { command: 'echo "ROOT=$(cygpath -m /)" > bash-used.txt' } }],
        { name: 'own-bash' },
      )
      const used = readFileSync(at('bash-used.txt'), 'utf8').trim()

      note(used)
      must(!used.includes('/Mexerica/'), 'the Bash the computer has to be used first')
      must(
        !existsSync(join(userInfo().homedir, 'AppData', 'Local', 'Mexerica', 'git')),
        'nothing downloaded',
      )
      passed('the Bash the computer already has is used, and none is downloaded')
    }

    const attached = join(artifacts, 'attached.txt')

    writeFileSync(attached, 'FILE-CONTENT-ONE\n')
    await drop(app.page, attached)
    const opened = await turn(
      app.page,
      agent,
      'Read the file',
      [
        {
          tool: 'read',
          args: {
            path: '{{(?:file://)?((?:\\b[A-Za-z]:)?[\\\\/][^\\s"<>)]*attached[^\\s"<>)]*\\.txt)}}',
          },
        },
      ],
      { name: 'attachment' },
    )

    must(
      result(opened.last).includes('FILE-CONTENT-ONE'),
      `the attached file, got ${result(opened.last)}`,
    )
    passed(`a dropped attachment is opened (cards: ${String(opened.cards)})`)

    const skill = await turn(
      app.page,
      agent,
      'Write the receipt',
      [
        {
          tool: 'read',
          args: { path: '{{<name>e2e-receipt</name>[\\s\\S]*?<location>(.*?)</location>}}' },
        },
        { tool: 'write', args: { path: 'receipt.txt', content: '{{(SKILL-SAYS-[A-Z]+)}}' } },
      ],
      { name: 'skill' },
    )

    must(
      readFileSync(at('receipt.txt'), 'utf8') === 'SKILL-SAYS-TANGERINE',
      'the skill to be followed',
    )
    passed(`a skill is found, read and followed (cards: ${String(skill.cards)})`)

    const found = await turn(
      app.page,
      agent,
      'Find the order',
      [{ tool: 'mcp__orders__find_order', args: { number: '42' } }],
      { name: 'connector' },
    )

    must(server.orders.calls.length === 1, `one call to the connector, got ${result(found.last)}`)
    must(result(found.last).includes('ORDER-SHIPPED'), 'its answer')
    passed(`a connector tool is called and answers (cards: ${String(found.cards)})`)

    await stopCommand(app.page, agent)
    passed('Stop ends the running command and leaves no process of it')

    const closed = await quit(app, executable)

    note(`the app ${closed ? 'closed when asked' : 'had to be ended'}; no process of it is left`)
    must(closed, 'the app to close when asked')
    app = await launch(executable, stack.email, root)
    await until(
      'Pi back',
      async () => (await runtimes()).find((r) => r.id === pi.id && r.local?.online),
      2 * 60_000,
    )
    await openAgent(app.page, 'Pi Agent')
    await app.page.getByText(read.marker).first().waitFor()
    await shot(app.page, 'reopened')
    const again = await turn(app.page, agent, 'Still there', [], { name: 'after-reopen' })

    must(
      JSON.stringify(again.last.messages).includes(read.marker),
      'the history to reach the model',
    )
    passed('after closing and opening the app, the same conversation goes on with its history')

    await quit(app, executable)
    app = undefined
    const received = await fakeGoogle(resources)
    const dir = join(agentHome, 'users', userId, 'pi-home', '.pi', 'agent')

    mkdirSync(dir, { recursive: true })
    connectGoogle(dir, stack.teamId)
    app = await launch(executable, stack.email, root)
    await until(
      'Pi back',
      async () => (await runtimes()).find((r) => r.id === pi.id && r.local?.online),
      2 * 60_000,
    )
    await sendPdf(app.page, stack, pi.id, received)
    passed('a PDF asks with the send card and goes only after Approve once')
  }
  note(
    `ALL PASSED: ${String(done.length)} steps; ${String(requests().length)} simulated AI requests`,
  )
} catch (error) {
  failed = true
  console.error(error)
  appendFileSync(join(artifacts, 'passos.log'), `FAIL ${String(error).slice(0, 3000)}\n`)
  if (app) await shot(app.page, 'failure')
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
process.exit(failed ? 1 : 0)
