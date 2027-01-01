// Mexerica: `node --experimental-strip-types scripts/e2e/run-pi-usage.ts`. What a turn on Mexerica AI
// used, kept once beside the gateway's own count, and the day's limit reached in the middle of a
// turn: what already ran never runs again.
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'

import { must } from './binding-access-scenarios.ts'
import { mongo } from './database.ts'
import { steps } from './mexerica-ai-steps.ts'
import { until } from './processes.ts'
import {
  agentOn,
  count,
  grantMexericaAi,
  pass,
  piOn,
  piReady,
  prove,
  requests,
  startPi,
} from './run-pi-common.ts'

import type { Agent, Json } from './run-pi-common.ts'

/** The messages waiting for a conversation, as the server keeps them. */
function queueOf(env: Record<string, string>, userId: string, sessionId: string) {
  const cli = (port: string, ...args: string[]) =>
    execFileSync('redis-cli', ['-p', port, ...args])
      .toString()
      .trim()
  const sentinel = env.ATLAS_REDIS_SENTINELS!.split(':')[1]!
  const port = cli(sentinel, 'sentinel', 'get-master-addr-by-name', 'mymaster').split('\n')[1]!
  const key = `atlas:agentrun-pending:${userId}:${sessionId}`

  return {
    read: () =>
      cli(port, 'lrange', key, '0', '-1')
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line) as Json),
    write: (message: Json) => cli(port, 'lset', key, '0', JSON.stringify(message)),
  }
}

await prove(async () => {
  const { stack, computer } = await startPi({
    redis: true,
    env: { MEXERICA_AI_GATEWAY_DAILY_REQUESTS: '5' },
  })

  grantMexericaAi(stack, stack.email)
  const runtime = await piReady(stack, computer.deviceId)
  const userId = String(runtime.local.ownerUserId)
  const workspace = join(computer.home, '.nuphos-agent', 'users', userId, 'workspace')
  const agent = await agentOn(stack, runtime.id)
  const rows = (collection: string, query: Json) =>
    mongo(stack, `return db.collection(args.collection).find(args.query).toArray()`, {
      collection,
      query,
    }) as Json[]

  await agent.turn('Work', [
    { tool: 'bash', args: { command: 'echo one' }, usage: [1000, 400, 50] },
    { tool: 'bash', args: { command: 'echo two' }, usage: [2000, 1500, 60] },
  ])
  const own = rows('agent_token_usage', { sessionId: agent.sessionId, kind: 'step_total' })
  const gateway = rows('mexerica_ai_gateway_usage', { userId })

  must(
    own.length === 1 &&
      own[0]!.provider === 'pi' &&
      own[0]!.modelId === 'mexerica-ai/mexerica-e2e' &&
      own[0]!.tokens.inputTokens === 3100 &&
      own[0]!.tokens.cachedInputTokens === 1900 &&
      own[0]!.tokens.outputTokens === 120,
    `the turn once, with its model and the tokens of its three answers, got ${JSON.stringify(own)}`,
  )
  must(
    gateway.length === 3 &&
      gateway.reduce((sum, row) => sum + row.promptTokens, 0) === 3100 &&
      gateway.reduce((sum, row) => sum + row.completionTokens, 0) === 120,
    `one gateway record per answer with the same tokens, got ${JSON.stringify(gateway)}`,
  )
  const total = (await agent.read()).tokenUsage as Json

  must(
    total.inputTokens === 3100 && total.outputTokens === 120 && total.providers.length === 1,
    `the conversation’s total to count the turn once, got ${JSON.stringify(total)}`,
  )
  pass('a turn on Mexerica AI is recorded once, and its gateway records add up to the same')

  /** A turn that the day's limit cuts right after its command; returns what lets the rest run. */
  async function cutByLimit(cut: Agent, marker: string, file: string) {
    // One request is left: the command’s, and none for what the model would do with its result.
    mongo(
      stack,
      `return db.collection('mexerica_ai_gateway_counters').updateMany({ _id: { $regex: '^' + args } }, { $set: { count: 4 } })`,
      userId,
    )
    await cut.send(
      steps(marker, [
        { tool: 'bash', args: { command: `echo ran >> ${file}` } },
        { text: 'PI-PAST-LIMIT' },
      ]),
    )
    await cut.decide('allow')
    await until('the command to have run', async () => existsSync(join(workspace, file)))
    // Pi tries a few times before it gives up, so the limit takes some seconds to end the turn.
    await until('the limit to end the turn', async () =>
      JSON.stringify((await cut.messages()).at(-1)).includes('"cause":"usage_limit"'),
    )
    const last = JSON.stringify((await cut.messages()).at(-1))

    must(last.includes('goes on from there by itself'), `the person to be told, got ${last}`)
    const queue = queueOf(stack.backendEnv, userId, cut.sessionId)

    await until('the rest of the turn to wait', async () => queue.read().length === 1)
    const [waiting] = queue.read()

    must(
      /-after-limit-1$/u.test(waiting!.id) && !String(waiting!.renderedText).includes(marker),
      `a continuation and not the message itself, got ${JSON.stringify(waiting)}`,
    )

    return {
      left: () => queue.read().length,
      /** The day ends: the count starts over, and the wait for it too. */
      renew: () => {
        mongo(stack, `return db.collection('mexerica_ai_gateway_counters').deleteMany({})`)
        queue.write({ ...waiting, retryAfter: new Date().toISOString(), usageHold: undefined })
      },
    }
  }

  const proof = join(workspace, 'limit.txt')
  const limit = await cutByLimit(agent, 'LIMIT-TURN', 'limit.txt')

  limit.renew()
  await agent.answered('ok')
  await agent.idle()
  const sent = requests().at(-1)!.messages as Json[]

  must(readFileSync(proof, 'utf8') === 'ran\n', 'the command to have run once')
  must(
    count(sent, 'LIMIT-TURN') === 1 && count(sent.at(-1), 'Go on from where you stopped') === 1,
    `the same session, asked to go on, got ${JSON.stringify(sent.slice(-4))}`,
  )
  must(count(sent.at(-1), 'bash x1') + count(sent.at(-1), 'Steps already run') > 0, 'the steps')
  must(!(await agent.waiting()) && limit.left() === 0, 'nothing left to run')
  pass('a limit in the middle of a turn: the command ran once, and the turn went on in its session')

  // The same cut, and the computer no longer has any record of the session when the limit renews.
  const other = await agentOn(stack, runtime.id, { title: 'Loses its session' })
  const lost = await cutByLimit(other, 'LOST-TURN', 'lost.txt')

  await computer.stop()
  const root = join(computer.home, '.nuphos-agent', 'users', userId)

  rmSync(join(root, 'pi-home', '.mexerica', 'session-homes'), { recursive: true })
  rmSync(join(root, 'openab-home-pi', '.openab'), { recursive: true })
  await computer.start()
  await until('Pi back', () => piOn(stack, computer.deviceId), 90_000)
  const asked = requests().length

  lost.renew()
  await until('the person to be asked', async () =>
    JSON.stringify((await other.messages()).at(-1)).includes('Ask it to continue if you want'),
  )
  await other.idle()
  const notice = JSON.stringify((await other.messages()).at(-1))

  must(/Steps already run: \S/u.test(notice), `the steps in the notice, got ${notice}`)
  must(requests().length === asked, 'the model not to be asked')
  must(readFileSync(join(workspace, 'lost.txt'), 'utf8') === 'ran\n', 'the command run once')
  must(lost.left() === 0, 'nothing left to run')
  pass('a limit whose Pi session was lost: nothing runs again, and the notice names the steps done')

  // Only Pi's own files are gone: the computer still has the session, and opens an empty one for it.
  const files = (dir: string) =>
    readdirSync(dir, { recursive: true, encoding: 'utf8' })
      .filter((file) => file.endsWith('.jsonl') && file.includes('/sessions/'))
      .map((file) => join(dir, file))
  const loseSessions = async () => {
    await computer.stop()
    const kept = files(join(root, 'pi-home', '.mexerica', 'session-homes'))

    must(kept.length > 0, 'Pi to keep its sessions in files')
    for (const file of kept) rmSync(file)
    await computer.start()
    await until('Pi back', () => piOn(stack, computer.deviceId), 90_000)
  }
  const talk = await agentOn(stack, runtime.id, { title: 'Loses its file' })

  await talk.turn('The color is TANGERINE-ONE', [])
  await loseSessions()
  const next = await talk.turn('What is the color?', [])

  must(
    count(next.last.messages, 'TANGERINE-ONE') > 0 && next.sent.length === 1,
    `the history with the message, once, got ${JSON.stringify(next.sent.map((r) => r.messages))}`,
  )
  const after = await talk.turn('And again?', [])

  must(
    count(after.last.messages, 'What is the color?') > 0 && after.sent.length === 1,
    'the conversation to go on in the new session',
  )
  pass('a Pi session whose file is gone: the message arrives once, with the history')

  const halfway = await agentOn(stack, runtime.id, { title: 'Loses its file at a limit' })
  const gone = await cutByLimit(halfway, 'GONE-TURN', 'gone.txt')

  await loseSessions()
  const before = requests().length

  gone.renew()
  await until('the person to be asked', async () =>
    JSON.stringify((await halfway.messages()).at(-1)).includes('Ask it to continue if you want'),
  )
  await halfway.idle()
  must(requests().length === before, 'the model not to be asked')
  must(readFileSync(join(workspace, 'gone.txt'), 'utf8') === 'ran\n', 'the command run once')
  pass('a limit whose Pi file was lost: nothing runs again, and the person is asked')
})
