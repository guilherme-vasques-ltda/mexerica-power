// Mexerica: what the rehearsals of the move between the built-in AI and Pi start from: the server, one
// computer with both engines, a key of the person's own, and an Agent on the built-in AI.
import { execFileSync } from 'node:child_process'
import { join, resolve } from 'node:path'

import { client, must } from './binding-access-scenarios.ts'
import { mongo } from './database.ts'
import { startKeyAi } from './key-ai-stub.ts'
import { freePorts, until } from './processes.ts'
import { DESKTOP_DIR, startSecondComputer } from './second-computer.ts'
import { startStack } from './stack.ts'

import type { Json } from './run-pi-common.ts'

export const KEY = 'e2e-own-key-0001'
const host = join(DESKTOP_DIR, 'build', 'e2e-engine-host.mjs')
const engineFile =
  process.env.ENGINE_FILE ??
  join(DESKTOP_DIR, 'build/local-runtime/.cache/mexerica-engine/core.mjs')

/** `env` is read each time the server starts, so a rehearsal can change it and start the server again. */
export async function startMove({
  env = { MEXERICA_ENGINE_ENABLED: 'true', MEXERICA_ENGINE_PI_MOVE: 'true' },
}: { env?: Record<string, string> } = {}) {
  execFileSync('bun', [resolve(import.meta.dirname, 'engine-host-build.ts'), host], {
    cwd: DESKTOP_DIR,
    stdio: 'inherit',
  })
  const ai = await startKeyAi(['first', 'second', 'third'])
  const stack = await startStack({
    backendStub: {
      preload: resolve(import.meta.dirname, 'cli-release-stub.ts'),
      env,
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
  // This computer notices a new sign-in of Pi, then reads its models, up to a minute apart.
  const moved = (label: string) =>
    until(
      label,
      async () => {
        const answer = await move()

        if (answer.status !== 200) throw new Error(answer.text)

        return true
      },
      3 * 60_000,
    )

  return {
    ai,
    stack,
    as,
    owner,
    computer,
    local,
    runtime,
    instanceId,
    engine,
    botId,
    conversation,
    offer,
    move,
    moved,
  }
}
