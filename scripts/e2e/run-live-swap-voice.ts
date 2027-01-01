// Live voice calls while the server is swapped behind the local proxy (MEP-2656). The caller is the
// protocol an app speaks, not an app; the provider says back what it hears.
// SWAP_OTHER: another checkout's apps/backend, which every second server runs.
import { randomInt } from 'node:crypto'
import { resolve } from 'node:path'

import { client } from './binding-access-scenarios.ts'
import { prepareBot } from './live-swap-app.ts'
import { stopAll } from './processes.ts'
import { startStack } from './stack.ts'
import { nextServer, retire, sleep } from './swap-steps.ts'

const SWAPS = Number(process.env.SWAPS ?? 3)
/** One person may ask for 60 calls an hour, so few go on all the time and the rest meet each swap. */
const CALLERS = Number(process.env.CALLERS ?? 2)
const AT_SWAP = Number(process.env.AT_SWAP ?? 6)
const CALL_MS = [3_000, 15_000, 40_000]
/** 20 ms of sound at 24 kHz. */
const SOUND = new Uint8Array(960).fill(1)

type Call = { plannedMs: number; refused?: string; heard: number; lastedMs: number; ended?: string }

let failed: boolean

try {
  const stack = await startStack({
    redis: true,
    proxy: true,
    backendStub: {
      preload: resolve(import.meta.dirname, 'voice-provider-stub.ts'),
      env: {
        LINEAR_TOKEN_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString('base64'),
        MEXERICA_VOICE: 'true',
        MEXERICA_VOICE_REALTIME: 'true',
        MEXERICA_VOICE_MAX_CALLS_PER_PERSON: '10',
      },
    },
  })
  const api = client(stack.apiUrl, stack.token)

  await api('PUT', '/auth/ai-consent', { version: '2026-11-23', accepted: true })
  const saved = await api('PUT', '/mexerica-voice/keys/openai', { key: 'e2e-not-a-key-0123456789' })

  if (saved.status >= 300) throw new Error(`Key: ${String(saved.status)} ${saved.text}`)
  const sessionId = await prepareBot(stack)
  const path = `/mexerica-voice/relay/calls`
  const calls: Call[] = []
  const run = { stopped: false }

  const call = async (plannedMs: number, gapMs = randomInt(1_000)): Promise<Call> => {
    const asked = await api('POST', `${path}?teamId=${stack.teamId}`, {
      sessionId,
      provider: 'openai',
      language: 'pt-BR',
    }).catch((error: unknown) => ({ status: 0, text: String(error), body: {} }))

    if (asked.status >= 300 || asked.status === 0)
      return {
        plannedMs,
        refused: `asking ${String(asked.status)} ${asked.text}`,
        heard: 0,
        lastedMs: 0,
      }
    const { id } = (asked.body as { call: { id: string } }).call

    // An app on a phone takes a moment between the two requests.
    await sleep(gapMs)

    return new Promise((done) => {
      const url = `${stack.apiUrl.replace(/^http/, 'ws')}${path}/${id}/socket?teamId=${stack.teamId}`
      const socket = new WebSocket(url, {
        headers: { authorization: `Bearer ${stack.token}` },
      } as unknown as string[])
      const result: Call = { plannedMs, heard: 0, lastedMs: 0 }
      let readyAt = 0
      let talking: ReturnType<typeof setInterval> | undefined

      socket.binaryType = 'arraybuffer'
      socket.addEventListener('message', ({ data }) => {
        if (typeof data !== 'string') {
          result.heard++

          return
        }
        const message = JSON.parse(data) as {
          type: string
          n?: number
          reason?: string
          seq?: number
        }

        if (message.type === 'ping') socket.send(JSON.stringify({ type: 'pong', n: message.n }))
        else if (message.type === 'ended') result.ended = message.reason
        else if (message.type === 'ready') {
          readyAt = Date.now()
          talking = setInterval(() => socket.send(SOUND), 200)
          setTimeout(() => socket.send('{"type":"hangup"}'), plannedMs)
        }
      })
      socket.addEventListener('close', () => {
        clearInterval(talking)
        result.lastedMs = readyAt ? Date.now() - readyAt : 0
        if (!readyAt) result.refused = `connecting ${result.ended ?? ''}`
        done(result)
      })
    })
  }
  const person = async (turn: number) => {
    let n = turn

    while (!run.stopped) {
      calls.push(await call(CALL_MS[n++ % CALL_MS.length]!))
      await sleep(randomInt(500))
    }
  }
  const people = Array.from({ length: CALLERS }, (_, n) => person(n))
  let current = stack.firstBackend

  await sleep(10_000)
  for (let swap = 1; swap <= SWAPS; swap++) {
    const at = Date.now()
    const next = await nextServer(stack, swap % 2 ? process.env.SWAP_OTHER : undefined)

    await sleep(2_500)
    // Asked for just before the old server leaves, connected just after.
    const crossing = Array.from({ length: AT_SWAP }, () => call(3_000, 2_500))

    await sleep(500)
    await retire(current)
    calls.push(...(await Promise.all(crossing)))
    current = next
    console.log(`STEP swap ${String(swap)} ${String(Math.round((Date.now() - at) / 1000))}s`)
    await sleep(5_000)
  }
  run.stopped = true
  await Promise.all(people)
  const refused = calls.filter((one) => one.refused)
  const cut = calls.filter((one) => !one.refused && one.ended !== 'hangup')
  const silent = calls.filter((one) => !one.refused && one.heard === 0)

  for (const one of [...refused, ...cut, ...silent]) console.log(`WRONG ${JSON.stringify(one)}`)
  console.log(
    `RESULT ${JSON.stringify({ calls: calls.length, refused: refused.length, cut: cut.length, silent: silent.length, swaps: SWAPS })}`,
  )
  failed = refused.length + cut.length + silent.length > 0 || calls.length < CALLERS
} catch (error) {
  failed = true
  console.error(error)
} finally {
  await stopAll()
}
process.exit(failed ? 1 : 0)
