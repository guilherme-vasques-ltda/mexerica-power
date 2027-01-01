// Mexerica: `node --experimental-strip-types scripts/e2e/run-pi-move.ts`. An Agent on a key of the
// person's own goes from the built-in AI to Pi and back: the server, both engines and the copy of
// the connection are the real ones, and only the model provider is not. ENGINE_FILE is core.mjs.
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

import { client, must } from './binding-access-scenarios.ts'
import { mongo } from './database.ts'
import { startKeyAi } from './key-ai-stub.ts'
import { artifacts, freePorts, stopAll, until } from './processes.ts'
import { DESKTOP_DIR, startSecondComputer } from './second-computer.ts'
import { startStack } from './stack.ts'

type Json = Record<string, any>

const KEY = 'e2e-own-key-0001'
const host = join(DESKTOP_DIR, 'build', 'e2e-engine-host.mjs')
const engineFile =
  process.env.ENGINE_FILE ??
  join(DESKTOP_DIR, 'build/local-runtime/.cache/mexerica-engine/core.mjs')
let failed = false

try {
  console.log(`Artifacts: ${artifacts}`)
  execFileSync('bun', [resolve(import.meta.dirname, 'engine-host-build.ts'), host], {
    cwd: DESKTOP_DIR,
    stdio: 'inherit',
  })
  const ai = await startKeyAi(['first', 'second', 'third'])
  const stack = await startStack({
    backendStub: {
      preload: resolve(import.meta.dirname, 'cli-release-stub.ts'),
      env: { MEXERICA_ENGINE_ENABLED: 'true', MEXERICA_ENGINE_PI_MOVE: 'true' },
    },
  })
  const as = client(stack.apiUrl, stack.token)
  const { teamId } = stack
  const owner = mongo(
    stack,
    `return (await db.collection('users').findOne({ email: args }))._id.toHexString()`,
    stack.email,
  ) as string
  const [port] = await freePorts(1)
  const computer = await startSecondComputer(stack, 'E2E Pi move', {
    builtHost: host,
    runtimeDir: process.env.RUNTIME_DIR,
    env: {
      E2E_ENGINE_OWNER: owner,
      E2E_ENGINE_FILE: engineFile,
      E2E_ENGINE_PORT: String(port),
    },
  })
  /** What the window asks its computer for. */
  const local = async (path: string, body: Json = {}) => {
    const response = await fetch(`http://127.0.0.1:${String(port)}${path}`, {
      method: 'POST',
      body: JSON.stringify(body),
    })
    const text = await response.text()

    must(response.ok, `${path} to be done, got ${text}`)

    return (JSON.parse(text) as { value: any }).value
  }
  const runtimes = async () =>
    ((await as('GET', `/teams/${teamId}/agent-runtimes?mexericaEngine=1`)).body as Json)
      .runtimes as Json[]
  const runtime = async (provider: string) =>
    (await runtimes()).find(
      (row) => row.provider === provider && String(row.id).includes(computer.deviceId),
    )
  const connection = await local('/connect', {
    key: KEY,
    baseUrl: ai.baseUrl,
    models: ['first', 'second', 'third'],
  })
  const { instanceId } = connection as Json

  await local('/show', { instanceId, visible: ['first', 'second'] })
  await until(
    'the built-in AI to be online',
    async () => (await runtime('mexerica-engine'))?.local?.signedIn,
  )
  const engine = (await runtime('mexerica-engine'))!
  const made = await as('POST', `/agent/bots?teamId=${teamId}`, {
    title: 'Own key Agent',
    runtimeId: engine.id,
    agentRuntime: 'mexerica-engine',
  })

  must(made.status === 201, `the Agent to be made, got ${made.text}`)
  const botId = (made.body as Json).sessionId as string
  const conversation = async () =>
    (await as('GET', `/agent/conversations/${botId}?teamId=${teamId}`)).body as Json
  const say = async (word: string, more = '') => {
    const response = await fetch(`${stack.apiUrl}/agent/chat`, {
      method: 'POST',
      headers: { authorization: `Bearer ${stack.token}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        id: botId,
        teamId,
        messages: [
          { id: randomUUID(), role: 'user', parts: [{ type: 'text', text: `${more}SAY:${word}` }] },
        ],
      }),
    })

    must(response.status === 200, `the message to be taken, got ${await response.clone().text()}`)
    await response.body?.cancel()
    await until(
      `the answer ${word}`,
      async () => {
        const { messages, activeStreamId } = await conversation()

        return (
          !activeStreamId &&
          (messages as Json[]).some(
            ({ role, parts }) =>
              role === 'assistant' &&
              (parts as Json[]).some(({ text }) => String(text).includes(word)),
          )
        )
      },
      2 * 60_000,
    )
  }
  const offer = async () =>
    ((await as('GET', `/agent/bots/${botId}/engine?teamId=${teamId}`)).body as Json).move as Json
  const move = async (known?: Json) => {
    const { fromRuntimeId, runtimeId } = known ?? (await offer())

    return as('POST', `/agent/bots/${botId}/engine?teamId=${teamId}`, {
      teamId,
      fromRuntimeId,
      runtimeId,
    })
  }
  const moved = (label: string) =>
    until(label, async () => {
      const answer = await move()

      if (answer.status !== 200) throw new Error(answer.text)

      return true
    })
  const last = () => ai.requests.at(-1)!

  await say('ON-BUILT-IN')
  must(last().key === `Bearer ${KEY}`, 'the built-in AI to use the key')
  console.log('PASS the Agent answers on the built-in AI with its own key')

  const refused = await move()

  must(
    refused.status === 409 && (await offer()).ready === false,
    `no move before the key is in Pi, got ${refused.text}`,
  )
  console.log('PASS without the pair the server refuses the move')

  must((await local('/copy', { instanceId, models: (await offer()).models })) === true, 'the copy')
  must((await local('/copy', { instanceId, models: [] })) === false, 'no second copy')
  const [pair] = (await local('/pi')) as Json[]

  const there = await offer()

  await computer.stop()
  const off = await move(there)

  must(off.status === 409, `no move while the computer is off, got ${off.text}`)
  await computer.start()
  await until('the pair in the report', async () => (await offer())?.ready)
  await moved('the move to Pi')
  must((await conversation()).runtimeId === (await runtime('pi'))!.id, 'the Agent on Pi')
  await say('ON-PI')
  must(last().key === `Bearer ${KEY}` && last().model === 'first', 'the same key and model on Pi')
  must(last().text.includes('ON-BUILT-IN'), 'the earlier messages to reach Pi')
  console.log('PASS a computer that was off moves once it is back, to the same key and model')

  await say('RAN', 'RUN:echo from-pi > moved.txt;')
  const file = join(computer.home, '.nuphos-agent', 'users', owner, 'workspace', 'moved.txt')

  must(existsSync(file), 'the command to have run')
  console.log('PASS on Pi the Agent uses the terminal')

  await moved('the way back')
  must((await conversation()).runtimeId === engine.id, 'the Agent on the built-in AI')
  await say('BACK-AGAIN')
  must(last().key === `Bearer ${KEY}` && last().text.includes('ON-PI'), 'the same key and history')
  must(existsSync(file), 'the file to stay on the computer')
  console.log('PASS the Agent comes back to its connection, and the file stays')

  await moved('the second move to Pi')
  await local('/pi-remove', { instanceId: pair.id })
  await until('the way back without the key in Pi', async () => (await offer())?.ready)
  await moved('the way back after the key left Pi')
  await say('WITHOUT-PI-KEY')
  console.log('PASS a key removed from Pi does not hold the Agent there')

  const secret = new RegExp(KEY, 'u')
  const leaks = readdirSync(artifacts).filter(
    (name) => name.endsWith('.log') && secret.test(readFileSync(join(artifacts, name), 'utf8')),
  )
  const stored = mongo(
    stack,
    `for (const { name } of await db.listCollections().toArray())
       for await (const row of db.collection(name).find()) if (JSON.stringify(row).includes(args)) return name
     return null`,
    KEY,
  )

  must(
    !leaks.length && stored === null,
    `no key in a log or the database: ${leaks.join()} ${stored}`,
  )
  console.log('PASS the key is in no log and not in the database')
  ai.close()
} catch (error) {
  failed = true
  console.error(error)
  console.error(`FAIL: logs are in ${artifacts}`)
} finally {
  await stopAll()
}
process.exit(failed ? 1 : 0)
