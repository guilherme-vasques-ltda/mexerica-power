// Mexerica: `node --experimental-strip-types scripts/e2e/run-pi-move.ts`. An Agent on a key of the
// person's own goes from the built-in AI to Pi and back: the server, both engines and the copy of
// the connection are the real ones, and only the model provider is not. ENGINE_FILE is core.mjs.
import { randomUUID } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { must } from './binding-access-scenarios.ts'
import { mongo } from './database.ts'
import { KEY, startMove } from './pi-move-setup.ts'
import { artifacts, stopAll, until } from './processes.ts'

type Json = Record<string, any>

let failed = false

try {
  console.log(`Artifacts: ${artifacts}`)
  const {
    ai,
    stack,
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
  } = await startMove()
  const { teamId } = stack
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
        const { messages, runtimeState } = await conversation()

        return (
          runtimeState?.state !== 'active' &&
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
