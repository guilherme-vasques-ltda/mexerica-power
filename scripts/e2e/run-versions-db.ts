// Two versions on one database (MEP-2656): the one in use, this one, and the one in use again, as in
// a rollback; on an empty database, then on a filled one. No index may go or change, and each reads
// what the other wrote. SWAP_OTHER is the apps/backend of the version in use.
import { randomUUID } from 'node:crypto'
import { resolve } from 'node:path'

import { fixtureRuntimeId } from './backend-log.ts'
import { client } from './binding-access-scenarios.ts'
import { artifacts, stopAll } from './processes.ts'
import { startStack } from './stack.ts'
import { nextServer, retire } from './swap-steps.ts'

const { MongoClient } = (await import(
  resolve(import.meta.dirname, '../../apps/backend/node_modules/mongodb')
)) as typeof import('mongodb')
const HERE = resolve(import.meta.dirname, '../../apps/backend')
const OTHER = process.env.SWAP_OTHER

if (!OTHER || process.env.E2E_FIRST_BACKEND !== OTHER)
  throw new Error('Set SWAP_OTHER and E2E_FIRST_BACKEND to the version in use')
let failed = false
const check = (label: string, wrong: string[]) => {
  console.log(`${wrong.length ? 'FAIL' : 'PASS'} ${label}`)
  for (const line of wrong) console.log(`  ${line}`)
  if (wrong.length) failed = true
}

try {
  console.log(`Artifacts: ${artifacts}`)
  const stack = await startStack({ redis: true, proxy: true })
  const mongo = await new MongoClient(stack.mongoUri).connect()
  const db = mongo.db('nuphos_e2e')
  const api = client(stack.apiUrl, stack.token)
  const must = async (method: string, path: string, body?: object) => {
    const made = await api(method, path, body && { teamId: stack.teamId, ...body })

    if (made.status >= 300) throw new Error(`${path}: ${String(made.status)} ${made.text}`)

    return made
  }
  const indexes = async () => {
    const found = new Map<string, string>()

    for (const { name, type } of await db.listCollections().toArray())
      if (type !== 'view')
        for (const { name: index, v: _, ...rest } of await db.collection(name).indexes())
          found.set(`${name}.${String(index)}`, JSON.stringify(rest))

    return found
  }
  const lost = (before: Map<string, string>, after: Map<string, string>) =>
    [...before].flatMap(([name, shape]) =>
      after.get(name) === shape ? [] : [`${name}: ${shape} became ${after.get(name) ?? 'nothing'}`],
    )
  const chats: { chat: string; text: string }[] = []
  /** What a person leaves behind: an Agent, a chat with it, a post and a routine. */
  const write = async (who: string) => {
    const bot = (
      (
        await must('POST', '/agent/bots', {
          title: `Agent ${who}`,
          avatar: '07-ada',
          agentRuntime: 'claude-code',
          runtimeId: await fixtureRuntimeId(stack),
        })
      ).body as { sessionId: string }
    ).sessionId
    const chat = ((await must('POST', '/agent/channels', {})).body as { sessionId: string })
      .sessionId
    const text = `Written by ${who}`

    await must('POST', `/agent/conversations/${chat}/agents`, { sessionId: bot })
    await must('POST', `/agent/conversations/${chat}/channel-messages`, { id: randomUUID(), text })
    await must('POST', '/agent/triggers', {
      targetSessionId: bot,
      name: `Routine ${who}`,
      triggerType: 'cron',
      cronExpression: '0 5 * * *',
      messageTemplate: 'Good morning',
    })
    chats.push({ chat, text })
  }
  const unread = async () => {
    const wrong: string[] = []
    const routines = (await must('GET', `/agent/triggers?teamId=${stack.teamId}`)).text

    for (const { chat, text } of chats) {
      const read = await api('GET', `/agent/conversations/${chat}?teamId=${stack.teamId}`)

      if (!read.text.includes(text)) wrong.push(`${text}: ${String(read.status)}`)
      if (!routines.includes(text.replace('Written by', 'Routine'))) wrong.push(`${text}: routine`)
    }

    return wrong
  }
  let current = stack.firstBackend
  const swap = async (dir: string) => {
    const next = await nextServer(stack, dir)

    await retire(current)
    current = next
  }

  for (const round of ['empty', 'filled']) {
    const before = await indexes()

    await write(`${round} in use`)
    await swap(HERE)
    const after = await indexes()

    check(
      `${round}: this version keeps the ${String(before.size)} indexes in use`,
      lost(before, after),
    )
    check(`${round}: this version reads what the one in use wrote`, await unread())
    await write(`${round} this`)
    await swap(OTHER)
    check(
      `${round}: a rollback keeps the ${String(after.size)} indexes`,
      lost(after, await indexes()),
    )
    check(`${round}: the version in use reads what this one wrote`, await unread())
  }
  await mongo.close()
} catch (error) {
  failed = true
  console.error(error)
} finally {
  await stopAll()
}
process.exit(failed ? 1 : 0)
