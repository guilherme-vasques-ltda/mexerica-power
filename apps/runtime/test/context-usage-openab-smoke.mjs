import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import {
  closeSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import net from 'node:net'
import { networkInterfaces, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

async function until(check, label) {
  const deadline = Date.now() + 8_000
  do {
    const value = await check()
    if (value) return value
    await sleep(20)
  } while (Date.now() < deadline)
  assert.fail(`timed out: ${label}`)
}

async function agent(directory) {
  const sessionId = 'fixture-inner'
  let model = 'mock-a'
  let cancelledId
  const options = () => [
    {
      id: 'model',
      category: 'model',
      name: 'Fixture model',
      type: 'select',
      currentValue: model,
      options: ['mock-a', 'mock-b'].map((value) => ({ value, name: value })),
    },
  ]
  const send = (frame) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...frame })}\n`)
  const result = (id, value) => send({ id, result: value })
  const update = (sessionUpdate, extra = {}, id = sessionId) =>
    send({
      method: 'session/update',
      params: { sessionId: id, update: { sessionUpdate, ...extra } },
    })
  const usage = (used, id) => update('usage_update', { used, size: 150 }, id)
  const chunk = (text) => update('agent_message_chunk', { content: { type: 'text', text } })
  const lateUsage = async (marker, used, id) => {
    await until(() => existsSync(join(directory, marker)), `release ${marker}`)
    usage(used, id)
    update('available_commands_update', {
      availableCommands: [{ name: marker, description: 'marker' }],
    })
  }
  for await (const text of createInterface({ input: process.stdin })) {
    const { id, method, params } = JSON.parse(text)
    switch (method) {
      case 'initialize':
        result(id, {
          protocolVersion: 1,
          agentInfo: { name: 'context-fixture', version: '1' },
          agentCapabilities: {},
        })
        break
      case 'session/new':
        result(id, { sessionId, configOptions: options() })
        break
      case 'session/set_config_option':
        assert.equal(params.configId, 'model')
        model = params.value
        result(id, { configOptions: options() })
        break
      case 'session/prompt': {
        const scenario = params.prompt.find((block) => block.type === 'text').text
        if (scenario.includes('fixture-agent-cancel')) {
          usage(111)
          chunk('fixture-agent-cancelled')
          result(id, { stopReason: 'cancelled' })
        } else if (scenario.includes('fixture-cancel')) {
          cancelledId = id
          usage(99)
          chunk('fixture-cancel-ready')
        } else if (scenario.includes('fixture-after-only')) {
          chunk('fixture-no-reading')
          result(id, { stopReason: 'end_turn' })
          await lateUsage('after-only', 5)
        } else if (scenario.includes('fixture-first')) {
          usage(100)
          chunk('fixture-first-chunk')
          usage(75)
          usage(149, 'fixture-other')
          result(id, { stopReason: 'end_turn', usage: { totalTokens: 9999 } })
          await lateUsage('foreign-seen', 1, 'fixture-other')
          await lateUsage('late-seen', 2)
        } else {
          usage(31)
          chunk('fixture-recovered')
          result(id, { stopReason: 'end_turn' })
        }
        break
      }
      case 'session/cancel':
        assert.notEqual(cancelledId, undefined)
        usage(133)
        result(cancelledId, { stopReason: 'cancelled' })
        cancelledId = undefined
        break
      default:
        if (id !== undefined)
          send({ id, error: { code: -32601, message: 'unsupported fixture method' } })
    }
  }
}

async function verify(binary, directory, logPath) {
  const loopback = Object.values(networkInterfaces())
    .flat()
    .find((entry) => entry?.internal && entry.family === 'IPv4')?.address
  assert.ok(loopback, 'IPv4 loopback must be enabled')
  const server = net.createServer()
  server.listen(0, loopback)
  await once(server, 'listening')
  const { port } = server.address()
  const endpoint = `${loopback}:${port}`
  await new Promise((resolve) => server.close(resolve))
  const config = join(directory, 'config.toml')
  const home = join(directory, 'home')
  mkdirSync(home)
  writeFileSync(
    config,
    [
      '[agent]',
      `command = ${JSON.stringify(process.execPath)}`,
      `args = ${JSON.stringify([fileURLToPath(import.meta.url), '--agent', directory])}`,
      `working_dir = ${JSON.stringify(directory)}`,
      '',
    ].join('\n'),
  )
  const log = openSync(logPath, 'w', 0o600)
  const child = spawn(resolve(binary), ['run', '--config', config], {
    cwd: directory,
    env: {
      HOME: home,
      PATH: process.env.PATH,
      TMPDIR: directory,
      LC_ALL: 'C',
      OPENAB_ACP_ENABLED: '1',
      OPENAB_ACP_STREAMING: '1',
      OPENAB_RUNTIME_CONSOLE: 'false',
      GATEWAY_ALLOWED_USERS: 'acp_client',
      GATEWAY_LISTEN: endpoint,
      RUST_LOG: 'error',
    },
    stdio: ['ignore', log, log],
  })
  closeSync(log)
  let ws
  try {
    await until(async () => {
      assert.equal(child.exitCode, null, 'openab exited before readiness')
      return fetch(`http://${endpoint}/`, { signal: AbortSignal.timeout(200) }).then(
        (res) => res.ok,
        () => false,
      )
    }, 'openab ready')
    ws = new WebSocket(`ws://${endpoint}/acp`)
    await once(ws, 'open', { signal: AbortSignal.timeout(8_000) })
    const responses = new Map()
    const frames = []
    ws.addEventListener('message', ({ data }) => {
      const frame = JSON.parse(data)
      frames.push(frame)
      if (!frame.method && frame.id !== undefined) responses.set(frame.id, frame)
    })
    let sequence = 0
    const send = (method, params, notify = false) => {
      const id = notify ? undefined : ++sequence
      ws.send(JSON.stringify({ jsonrpc: '2.0', id, method, params }))
      return id
    }
    const response = async (id) => {
      const frame = await until(() => responses.get(id), `response ${id}`)
      assert.equal(frame.error, undefined, JSON.stringify(frame.error))
      return frame.result
    }
    const rpc = (method, params) => response(send(method, params))
    await rpc('initialize', {
      protocolVersion: 1,
      clientCapabilities: { _meta: { 'dev.openab/sessionSnapshots': true } },
    })
    const { sessionId } = await rpc('session/new', { cwd: directory, mcpServers: [] })
    const prompt = (text) => send('session/prompt', { sessionId, prompt: [{ type: 'text', text }] })
    const snapshot = () => rpc('_openab/session/state', { sessionId })
    const idle = () =>
      until(async () => {
        const value = await snapshot()
        return value.phase === 'idle' && value
      }, 'gateway idle')
    const stopped = () =>
      until(async () => {
        const value = await snapshot()
        return value.phase === 'cancelled' && value
      }, 'gateway cancellation settled')
    const release = (name) => {
      writeFileSync(join(directory, name), '')
      return until(async () => {
        const value = await snapshot()
        return value.commands?.some((command) => command.name === name) && value
      }, name)
    }
    const expected = (model, usedTokens) => ({ model, usedTokens, limitTokens: 150 })

    assert.equal((await snapshot()).contextUsage, undefined)
    const first = prompt('fixture-first')
    assert.equal((await response(first)).stopReason, 'end_turn')
    const firstEnd = frames.findIndex((frame) => frame.id === first && !frame.method)
    const firstChunk = frames.findIndex(
      (frame) => frame.params?.update?.content?.text === 'fixture-first-chunk',
    )
    assert.ok(
      firstChunk >= 0 && firstChunk < firstEnd,
      'chunk must reach WS before prompt response',
    )
    assert.deepEqual((await idle()).contextUsage, expected('mock-a', 75))
    console.log(
      'before end_turn: last in-scope usage (75/150); plain text delivered before response',
    )

    const afterForeign = await release('foreign-seen')
    console.log(
      `after end_turn, foreign usage: ${JSON.stringify(afterForeign.contextUsage ?? null)}`,
    )
    const afterLate = await release('late-seen')
    console.log(
      `after end_turn, late same-session usage: ${JSON.stringify(afterLate.contextUsage ?? null)}`,
    )

    const changed = await rpc('session/set_config_option', {
      sessionId,
      configId: 'model',
      value: 'mock-b',
    })
    assert.equal(
      changed.configOptions.find((option) => option.id === 'model').currentValue,
      'mock-b',
    )
    assert.equal((await idle()).contextUsage, undefined)
    assert.equal((await response(prompt('fixture-measure-b'))).stopReason, 'end_turn')
    assert.deepEqual((await idle()).contextUsage, expected('mock-b', 31))
    console.log('model switch: old reading removed; next success measured mock-b (31/150)')

    const cancelled = prompt('fixture-cancel')
    await until(
      () => frames.some((frame) => frame.params?.update?.content?.text === 'fixture-cancel-ready'),
      'agent ready for cancel',
    )
    assert.equal((await snapshot()).contextUsage, undefined)
    send('session/cancel', { sessionId }, true)
    const clientCancelReason = (await response(cancelled)).stopReason
    assert.equal((await stopped()).contextUsage, undefined)
    assert.equal((await response(prompt('fixture-recover'))).stopReason, 'end_turn')
    assert.deepEqual((await idle()).contextUsage, expected('mock-b', 31))
    console.log(
      `client cancel: stopReason=${clientCancelReason}, no reading; next turn recovers mock-b`,
    )

    const agentCancelReason = (await response(prompt('fixture-agent-cancel'))).stopReason
    const agentCancelUsage = (await (agentCancelReason === 'cancelled' ? stopped() : idle()))
      .contextUsage
    console.log(
      `agent cancel: stopReason=${agentCancelReason}, reading=${JSON.stringify(agentCancelUsage ?? null)}`,
    )

    assert.equal((await response(prompt('fixture-after-only'))).stopReason, 'end_turn')
    assert.equal((await idle()).contextUsage, undefined)
    assert.equal((await release('after-only')).contextUsage, undefined)
    console.log('usage only after end_turn does not create a reading')

    assert.deepEqual(
      {
        foreign: afterForeign.contextUsage,
        late: afterLate.contextUsage,
        clientCancelReason,
        agentCancelReason,
        agentCancelUsage,
      },
      {
        foreign: expected('mock-a', 75),
        late: expected('mock-a', 75),
        clientCancelReason: 'cancelled',
        agentCancelReason: 'cancelled',
        agentCancelUsage: undefined,
      },
    )
  } finally {
    ws?.close()
    if (child.pid && child.exitCode === null && child.signalCode === null) {
      child.kill('SIGKILL')
      await once(child, 'exit')
    }
  }
}

const [first, second] = process.argv.slice(2)
assert.ok(
  first && second,
  'Usage: node context-usage-openab-smoke.mjs <openab binary> <runtime log>',
)
if (first === '--agent') await agent(second)
else {
  const directory = mkdtempSync(join(tmpdir(), 'context-'))
  try {
    await verify(first, directory, second)
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}
