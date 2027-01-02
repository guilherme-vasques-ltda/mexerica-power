import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

import { patchCodexStopCommands } from '../image/codex-acp/stop-commands.mjs'

const source = `class Client {
  constructor(codexClient) { this.codexClient = codexClient }
  heard(data) {
      const serverNotification = data;
  }
  async turnInterrupt(params) {
    await this.codexClient.turnInterrupt({
      threadId: params.threadId,
      turnId: params.turnId
    });
  }
}`
const helpers = readFileSync(
  new URL('../image/codex-acp/stop-commands.mjs', import.meta.url),
  'utf8',
)
  .split('const NOTIFIED')[0]
  .replaceAll(/^export /gmu, '')

/** A Codex with one command left by an earlier turn and one of the turn that runs now. */
function conversation(code, { older = false } = {}) {
  const running = new Map([
    ['server', '11'],
    ['copy', '22'],
  ])
  const codex = {
    interrupted: [],
    turnInterrupt: async ({ turnId }) => void codex.interrupted.push(turnId),
    sendRequest: async ({ method, params }) => {
      if (older) throw new Error(`unknown variant ${method}`)
      if (method === 'thread/backgroundTerminals/list')
        return { data: [...running].map(([itemId, processId]) => ({ itemId, processId })) }
      assert.equal(method, 'thread/backgroundTerminals/terminate')
      for (const [id, processId] of running) if (processId === params.processId) running.delete(id)
    },
  }
  const Client = new Function('logger', `${helpers}; ${code}; return Client`)({ error() {} })
  const client = new Client(codex)
  const started = (turnId, id, type = 'commandExecution') =>
    client.heard({
      method: 'item/started',
      params: { threadId: 'chat', turnId, item: { id, type } },
    })

  started('first', 'server')
  started('second', 'note', 'agentMessage')
  started('second', 'copy')

  return { client, codex, left: () => [...running.keys()] }
}
const stop = (client, turnId) => client.turnInterrupt({ threadId: 'chat', turnId })

test('Stop ends the command its turn started and keeps the one an earlier turn left running', async () => {
  const before = conversation(source)

  await stop(before.client, 'second')
  assert.deepEqual(before.left(), ['server', 'copy'])

  const { client, codex, left } = conversation(patchCodexStopCommands(source))

  await stop(client, 'second')
  assert.deepEqual(codex.interrupted, ['second'])
  assert.deepEqual(left(), ['server'])
})

test('a turn that started no command, and a Codex without the request, are still interrupted', async () => {
  const quiet = conversation(patchCodexStopCommands(source))

  await stop(quiet.client, 'third')
  assert.deepEqual(quiet.codex.interrupted, ['third'])
  assert.deepEqual(quiet.left(), ['server', 'copy'])

  const old = conversation(patchCodexStopCommands(source), { older: true })

  await stop(old.client, 'second')
  assert.deepEqual(old.codex.interrupted, ['second'])
  assert.throws(() => patchCodexStopCommands('nothing to patch'))
})
