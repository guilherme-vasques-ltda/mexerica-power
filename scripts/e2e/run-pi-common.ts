// Mexerica: what the run-pi-*.ts scripts share: the real server, OpenAB and packaged Pi, one computer,
// and a conversation driven through the routes the app uses. Only the model is simulated.
import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

import { client, must } from './binding-access-scenarios.ts'
import { mongo } from './database.ts'
import { GATEWAY_URL, steps } from './mexerica-ai-steps.ts'
import { artifacts, stopAll, until } from './processes.ts'
import { DESKTOP_DIR, startSecondComputer } from './second-computer.ts'
import { startStack } from './stack.ts'

import type { Step } from './mexerica-ai-steps.ts'
import type { Stack } from './stack.ts'

export type Json = Record<string, any>

export const RUNTIME_DIR =
  process.env.RUNTIME_DIR ?? join(DESKTOP_DIR, 'build', 'local-runtime', 'linux-x64')
/** One pixel. */
export const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
const aiLog = join(artifacts, 'mexerica-ai.jsonl')

/** Every request the simulated gateway behind Mexerica AI got, oldest first. */
export const requests = (): Json[] =>
  existsSync(aiLog)
    ? readFileSync(aiLog, 'utf8')
        .trim()
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line) as Json)
    : []

export const count = (value: unknown, text: string) => JSON.stringify(value).split(text).length - 1

/** Lets the person use Mexerica AI, as a plan of their own does. */
export const grantMexericaAi = (stack: Stack, email: string) =>
  mongo(
    stack,
    `const user = await db.collection('users').findOne({ email: args })
     await db.collection('mexerica_ai_access').insertOne({ _id: user._id.toHexString(), source: 'e2e', grantedAt: new Date() })`,
    email,
  )

/** The stack with the simulated gateway. */
export async function startPiServer({
  env = {},
  redis = false,
}: { env?: Record<string, string>; redis?: boolean } = {}) {
  console.log(`Artifacts: ${artifacts}`)

  return startStack({
    redis,
    backendStub: {
      preload: resolve(import.meta.dirname, 'mexerica-ai-stub.ts'),
      // The caller's own object, read again each time the server starts.
      env: Object.assign(env, {
        MEXERICA_AI_GATEWAY: 'true',
        MEXERICA_PI: 'everyone',
        MEXERICA_AI_GATEWAY_URL: GATEWAY_URL,
        MEXERICA_AI_GATEWAY_TOKEN: 'e2e-gateway-token',
        MEXERICA_AI_GATEWAY_ROUTES: 'mexerica-e2e=openrouter/e2e',
        MEXERICA_AI_GATEWAY_IMAGE_ROUTES: 'mexerica-e2e',
        MEXERICA_AI_GATEWAY_ESTIMATE_USD_PER_MTOK: '0:0',
        MEXERICA_E2E_AI_LOG: aiLog,
        ...env,
      }),
    },
  })
}

/** That stack, and one computer that runs the packaged Pi. */
export async function startPi({
  env,
  runtimeDir = RUNTIME_DIR,
  redis,
  prepare,
}: {
  env?: Record<string, string>
  runtimeDir?: string
  redis?: boolean
  /** Runs on the computer's home before it starts. */
  prepare?: (home: string) => void
} = {}) {
  const stack = await startPiServer({ env, redis })
  const computer = await startSecondComputer(stack, 'E2E Pi computer', { runtimeDir, prepare })

  return { stack, computer, as: client(stack.apiUrl, stack.token) }
}

/** The Pi a person sees on a computer, or nothing. */
export async function piOn(stack: Stack, deviceId: string, token = stack.token) {
  const listed = await client(stack.apiUrl, token)('GET', `/teams/${stack.teamId}/agent-runtimes`)

  return ((listed.body as Json).runtimes as Json[]).find(
    (r) => r.provider === 'pi' && String(r.id).includes(deviceId) && r.local?.online,
  )
}

export async function piReady(stack: Stack, deviceId: string, token = stack.token) {
  await until(
    'Pi to be ready with Mexerica AI',
    async () => (await piOn(stack, deviceId, token))?.local?.mexericaAi,
    2 * 60_000,
  )

  return (await piOn(stack, deviceId, token))!
}

/** A conversation as its person uses it; with no id, a new Agent on `runtimeId` is made. */
export async function agentOn(
  stack: Stack,
  runtimeId: string,
  {
    title = 'Pi Agent',
    token = stack.token,
    asks = true,
    id,
  }: { title?: string; token?: string; asks?: boolean; id?: string } = {},
) {
  const as = client(stack.apiUrl, token)
  const team = `teamId=${stack.teamId}`

  const made = !id

  if (!id) {
    const created = await as('POST', `/agent/bots?${team}`, { title, runtimeId })

    must(created.status === 201, `the Agent to be made, got ${created.text}`)
    id = (created.body as Json).sessionId as string
  }
  const sessionId = id
  const read = async () =>
    (await as('GET', `/agent/conversations/${sessionId}?${team}`)).body as Json
  const messages = async () => ((await read()).messages ?? []) as Json[]
  /** What the Agent wrote: a marker sent is also in the message that carried it. */
  const texts = async () =>
    (await messages())
      .filter((m) => m.role === 'assistant')
      .flatMap((m) => m.parts as Json[])
      .filter((p) => p.type === 'text')
      .map((p) => String(p.text))
  const waiting = async () =>
    ((await read()).approvalCards as Json[] | undefined)?.find((card) => card.status === 'waiting')
  const send = async (text: string, parts: Json[] = [], more: Json = {}) => {
    const response = await fetch(`${stack.apiUrl}/agent/chat`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        id: sessionId,
        teamId: stack.teamId,
        messages: [{ id: randomUUID(), role: 'user', parts: [{ type: 'text', text }, ...parts] }],
        ...more,
      }),
    })

    if (response.status !== 200)
      throw new Error(`The message answered ${String(response.status)}: ${await response.text()}`)
    await response.body?.cancel()
  }
  const answered = (marker: string, ms = 2 * 60_000) =>
    until(
      `the answer ${marker}`,
      async () => (await texts()).some((text) => text.includes(marker)),
      ms,
    )
  const idle = (ms = 60_000) =>
    until('the turn to end', async () => (await read()).runtimeState?.state !== 'active', ms)
  const decide = async (decision: 'allow' | 'reject') => {
    await until('the approval card', waiting, 90_000)
    const card = (await waiting())!
    const decided = await as(
      'POST',
      `/agent/conversations/${sessionId}/tool-approvals/${String(card.toolCallId)}?${team}`,
      { waitId: card.waitId, resolutionId: randomUUID(), decision },
    )

    must(decided.status === 200, `the decision to be taken, got ${decided.text}`)

    return card
  }
  const fullAccess = async (bypass: boolean) => {
    const set = await as('PUT', '/agent/auto-mode/bypass', { sessionId, bypass })

    must(set.status === 200, `Full Access to be set, got ${set.text}`)
  }

  /** One turn: what the model does, every card on the way answered; returns what each card asked. */
  const turn = async (
    say: string,
    list: Step[],
    {
      decision = 'allow',
      parts = [],
      more = {},
      usage,
    }: { decision?: 'allow' | 'reject'; parts?: Json[]; more?: Json; usage?: Step['usage'] } = {},
  ) => {
    const marker = `PI-${randomUUID().slice(0, 8)}`
    const cards: Json[] = []

    await send(steps(`${say} ${marker}`, [...list, { text: `DONE-${marker}`, usage }]), parts, more)
    await until(
      `the turn "${say.slice(0, 60)}" to answer`,
      async () => {
        if (await waiting()) cards.push(await decide(decision))

        return (await texts()).some((text) => text.includes(`DONE-${marker}`))
      },
      2 * 60_000,
    )
    await idle()
    const sent = turnRequests(marker)

    return { marker, cards, sent, last: sent.at(-1)! }
  }

  if (asks && made) await fullAccess(false)

  return {
    sessionId,
    as,
    team,
    read,
    messages,
    texts,
    waiting,
    send,
    answered,
    idle,
    decide,
    fullAccess,
    turn,
  }
}

export type Agent = Awaited<ReturnType<typeof agentOn>>

/** A file uploaded as the app uploads one, as the part its message carries. */
export async function attach(
  stack: Stack,
  fileName: string,
  body: Uint8Array<ArrayBuffer>,
  contentType: string,
): Promise<Json> {
  const as = client(stack.apiUrl, stack.token)
  const transfers = `/teams/${stack.teamId}/file-transfers`
  const created = await as('POST', transfers, {
    direction: 'upload',
    files: [{ fileName, size: body.length, contentType }],
  })

  must(created.status === 201, `the upload to start, got ${created.text}`)
  const { groupId, files } = created.body as Json
  const put = await fetch(files[0].uploadUrl, {
    method: 'PUT',
    body,
    headers: { 'content-type': contentType },
  })

  must(put.ok, `the file to be stored, got ${String(put.status)}`)
  const done = await as('POST', `${transfers}/${String(groupId)}/finalize`)

  must(done.status === 200, `the upload to end, got ${done.text}`)

  return {
    type: 'transfer-upload',
    groupId,
    status: 'ready',
    files: [{ fileName, status: 'ready' }],
  }
}

/** The requests of the turn that carried `marker` in its last message from the person. */
export const turnRequests = (marker: string) =>
  requests().filter((r) =>
    JSON.stringify((r.messages as Json[]).findLast((m) => m.role === 'user') ?? '').includes(
      marker,
    ),
  )

/** Runs the proof, stops everything and exits with its result. */
export async function prove(body: () => Promise<void>): Promise<never> {
  let failed = false

  try {
    await body()
  } catch (error) {
    failed = true
    console.error(error)
    console.error(`FAIL: logs are in ${artifacts}`)
  } finally {
    await stopAll()
  }
  process.exit(failed ? 1 : 0)
}

export const pass = (what: string) => console.log(`PASS ${what}`)
