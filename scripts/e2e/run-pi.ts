// Mexerica: `node --experimental-strip-types scripts/e2e/run-pi.ts`. A person with IA do Mexerica and
// no AI of their own makes an Agent on a computer that has only what Mexerica brought, and it works
// there through Pi: answers, asks before a command, edits a file, stops, and keeps its history when
// the server and the computer start again. Everything is the real one except the model.
// RUNTIME_DIR names a local runtime built with `local-runtime/prepare.mjs`.
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

import { client, must } from './binding-access-scenarios.ts'
import { mongo } from './database.ts'
import { GATEWAY_URL, steps } from './mexerica-ai-steps.ts'
import { artifacts, stopAll, until } from './processes.ts'
import { DESKTOP_DIR, startSecondComputer } from './second-computer.ts'
import { startStack } from './stack.ts'

type Json = Record<string, any>

const aiLog = join(artifacts, 'mexerica-ai.jsonl')
const runtimeDir =
  process.env.RUNTIME_DIR ?? join(DESKTOP_DIR, 'build', 'local-runtime', 'linux-x64')
/** A length no other program waits, to find the command by. */
const SLEEP = '300.0417'
const sleeping = () => {
  try {
    return execFileSync('pgrep', ['-fx', `sleep ${SLEEP}`]).length > 0
  } catch {
    return false
  }
}
let failed = false

try {
  console.log(`Artifacts: ${artifacts}`)
  const stack = await startStack({
    backendStub: {
      preload: resolve(import.meta.dirname, 'mexerica-ai-stub.ts'),
      env: {
        MEXERICA_AI_GATEWAY: 'true',
        MEXERICA_AI_GATEWAY_URL: GATEWAY_URL,
        MEXERICA_AI_GATEWAY_TOKEN: 'e2e-gateway-token',
        MEXERICA_AI_GATEWAY_ROUTES: 'mexerica-e2e=openrouter/e2e',
        MEXERICA_AI_GATEWAY_ESTIMATE_USD_PER_MTOK: '0:0',
        MEXERICA_E2E_AI_LOG: aiLog,
      },
    },
  })
  const as = client(stack.apiUrl, stack.token)
  const { teamId } = stack
  const runtimes = async () =>
    ((await as('GET', `/teams/${teamId}/agent-runtimes`)).body as Json).runtimes as Json[]
  const computer = await startSecondComputer(stack, 'E2E Pi computer', { runtimeDir })
  const pi = async () =>
    (await runtimes()).find(
      (r) => r.provider === 'pi' && String(r.id).includes(computer.deviceId) && r.local?.online,
    )

  must(!(await pi()), 'no Pi in the list of a person without IA do Mexerica')
  mongo(
    stack,
    `const user = await db.collection('users').findOne({ email: args })
     await db.collection('mexerica_ai_access').insertOne({ _id: user._id.toHexString(), source: 'e2e', grantedAt: new Date() })`,
    stack.email,
  )
  await until(
    'Pi to be ready with IA do Mexerica',
    async () => (await pi())?.local?.mexericaAi,
    2 * 60_000,
  )
  const runtime = (await pi())!
  const userId = String(runtime.local.ownerUserId)
  const made = await as('POST', `/agent/bots?teamId=${teamId}`, {
    title: 'Pi Agent',
    runtimeId: runtime.id,
  })

  must(made.status === 201, `the Agent to be made, got ${made.text}`)
  const botId = (made.body as Json).sessionId as string
  const conversation = async () =>
    (await as('GET', `/agent/conversations/${botId}?teamId=${teamId}`)).body as Json
  /** What the Agent wrote: a marker sent is also in the message that carried it. */
  const texts = async () =>
    ((await conversation()).messages as Json[])
      .filter((m) => m.role === 'assistant')
      .flatMap((m) => m.parts as Json[])
      .filter((p) => p.type === 'text')
      .map((p) => String(p.text))
  const send = async (text: string) => {
    const response = await fetch(`${stack.apiUrl}/agent/chat`, {
      method: 'POST',
      headers: { authorization: `Bearer ${stack.token}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        id: botId,
        teamId,
        messages: [{ id: randomUUID(), role: 'user', parts: [{ type: 'text', text }] }],
      }),
    })

    must(response.status === 200, `the message to be taken, got ${String(response.status)}`)
    await response.body?.cancel()
  }
  const waiting = async () =>
    ((await conversation()).approvalCards as Json[] | undefined)?.find(
      (card) => card.status === 'waiting',
    )
  const decide = async (decision: string) => {
    await until('the approval card', waiting, 90_000)
    const card = (await waiting())!
    const decided = await as(
      'POST',
      `/agent/conversations/${botId}/tool-approvals/${String(card.toolCallId)}?teamId=${teamId}`,
      { waitId: card.waitId, resolutionId: randomUUID(), decision },
    )

    must(decided.status === 200, `the decision to be taken, got ${decided.text}`)
  }
  const answered = (marker: string) =>
    until(
      `the answer ${marker}`,
      async () => (await texts()).some((text) => text.includes(marker)),
      2 * 60_000,
    )

  await send(steps('Say hello', [{ text: 'PI-HELLO' }]))
  await answered('PI-HELLO')
  console.log('PASS Pi answers through IA do Mexerica')

  await send(
    steps('Full access', [
      { tool: 'bash', args: { command: 'echo open > full-access.txt && cat full-access.txt' } },
      { text: 'PI-OPEN' },
    ]),
  )
  await answered('PI-OPEN')
  must(!(await waiting()), 'no card in Full Access')
  console.log('PASS a command runs on its own in Full Access')
  const asks = await as('PUT', '/agent/auto-mode/bypass', { sessionId: botId, bypass: false })

  must(asks.status === 200, `Full Access to be turned off, got ${asks.text}`)

  await send(
    steps('Make the file', [
      { tool: 'bash', args: { command: 'pwd && echo made-by-pi > pi-proof.txt' } },
      { text: 'PI-COMMAND' },
    ]),
  )
  await decide('allow')
  await answered('PI-COMMAND')
  console.log('PASS a command runs after approval')

  await send(
    steps('Edit the file', [
      {
        tool: 'edit',
        args: { path: 'pi-proof.txt', edits: [{ oldText: 'made-by-pi', newText: 'edited-by-pi' }] },
      },
      { tool: 'read', args: { path: 'pi-proof.txt' } },
      { text: 'PI-EDIT' },
    ]),
  )
  await decide('allow')
  await answered('PI-EDIT')
  const requests = () =>
    readFileSync(aiLog, 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line) as Json)
  const last = requests().at(-1)!

  must(JSON.stringify(last.messages.at(-1)).includes('edited-by-pi'), 'the edit to be read back')
  console.log('PASS a file is edited after approval and read without one')

  await send(
    steps('Refused', [
      { tool: 'bash', args: { command: 'echo no > refused.txt' } },
      { text: 'PI-REFUSED' },
    ]),
  )
  await decide('reject')
  await answered('PI-REFUSED')
  const workspace = join(computer.home, '.nuphos-agent', 'users', userId, 'workspace')

  must(existsSync(join(workspace, 'pi-proof.txt')), 'the files in the computer’s workspace')
  must(!existsSync(join(workspace, 'refused.txt')), 'the refused command not to have run')
  console.log('PASS a refused command does not run')

  await stack.restartBackend()
  await until('Pi back after the server restarted', pi, 90_000)
  await computer.stop()
  await computer.start()
  await until('Pi back after the computer restarted', pi, 90_000)
  await send(steps('Say goodbye', [{ text: 'PI-AGAIN' }]))
  await answered('PI-AGAIN')
  const again = JSON.stringify(requests().at(-1)!.messages)

  must(again.includes('Say hello'), 'the history to reach the model after both restarts')
  console.log('PASS the history is kept after the server and the computer start again')

  await send(
    steps('Wait', [{ tool: 'bash', args: { command: `sleep ${SLEEP}` } }, { text: 'PI-NEVER' }]),
  )
  await decide('allow')
  await until('the command to run', async () => sleeping())
  const stopped = await as('POST', `/agent/conversations/${botId}/cancel-runtime?teamId=${teamId}`)

  must(stopped.status === 200, `Stop to be taken, got ${stopped.text}`)
  await until('the turn to end', async () => !(await conversation()).activeStreamId, 30_000)
  await until('the command to end', async () => !sleeping(), 15_000)
  must(!(await texts()).some((text) => text.includes('PI-NEVER')), 'nothing after Stop')
  console.log('PASS Stop ends the turn')
  console.log('PASS Pi, from a new Agent to Stop, through the real server')
} catch (error) {
  failed = true
  console.error(error)
  console.error(`FAIL: logs are in ${artifacts}`)
} finally {
  await stopAll()
}
process.exit(failed ? 1 : 0)
