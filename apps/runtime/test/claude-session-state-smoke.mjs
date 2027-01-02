// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint-disable sonarjs/no-internal-api-use -- Regression tests exercise the exact pinned adapter bundle patched in the runtime image. */
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { promisify } from 'node:util'

import { ClaudeAcpAgent } from '../image/claude-agent-acp/node_modules/@agentclientprotocol/claude-agent-acp/dist/acp-agent.js'
import { Pushable } from '../image/claude-agent-acp/node_modules/@agentclientprotocol/claude-agent-acp/dist/utils.js'

const SESSION = 'state-session'
const tick = () => new Promise((resolve) => setImmediate(resolve))

async function until(predicate, message = 'adapter did not reach expected state') {
  for (let n = 0; n < 200; n++) {
    if (predicate()) return
    await tick()
  }
  assert.ok(predicate(), message)
}

const usage = {
  input_tokens: 10,
  output_tokens: 5,
  cache_read_input_tokens: 0,
  cache_creation_input_tokens: 0,
}
const result = (uuid) => ({
  type: 'result',
  subtype: 'success',
  stop_reason: 'end_turn',
  is_error: false,
  result: 'done',
  errors: [],
  duration_ms: 0,
  duration_api_ms: 0,
  num_turns: 1,
  total_cost_usd: 0,
  usage,
  modelUsage: {},
  permission_denials: [],
  uuid: randomUUID(),
  session_id: SESSION,
  user_message_uuid: uuid,
  origin: { kind: 'human' },
})
const state = (value) => ({ type: 'system', subtype: 'session_state_changed', state: value })
const echo = (uuid) => ({
  type: 'user',
  uuid,
  isReplay: true,
  message: { role: 'user', content: [{ type: 'text', text: 'hi' }] },
  parent_tool_use_id: null,
  session_id: SESSION,
})

// An SDK query stream the test drives message by message, and can fail.
function sdkStream() {
  const queued = [],
    waiting = []
  const deliver = (item) => {
    const next = waiting.shift()
    if (next) item.error ? next.reject(item.error) : next.resolve(item.value)
    else queued.push(item)
  }
  return {
    next() {
      const item = queued.shift()
      if (item) return item.error ? Promise.reject(item.error) : Promise.resolve(item.value)
      return new Promise((resolve, reject) => waiting.push({ resolve, reject }))
    },
    push: (message) => deliver({ value: { value: message, done: false } }),
    fail: (error) => deliver({ error }),
    end: () => deliver({ value: { value: undefined, done: true } }),
    close() {},
    interrupt: async () => {},
  }
}

function newSession(query) {
  return {
    cancelled: false,
    cwd: '/test',
    titles: { onTurnEnd: async () => {}, onAssistantText: () => {}, onPrompt: () => {} },
    modes: { currentModeId: 'default', availableModes: [] },
    models: { currentModelId: 'default', availableModels: [] },
    modelInfos: [],
    settingsManager: { dispose() {}, getSettings: () => ({}) },
    accumulatedUsage: {
      inputTokens: 0,
      outputTokens: 0,
      cachedReadTokens: 0,
      cachedWriteTokens: 0,
    },
    accumulatedModelUsage: {},
    lastModelUsageReading: {},
    configOptions: [],
    abortController: new AbortController(),
    cancelController: new AbortController(),
    contextWindowSize: 200000,
    taskState: new Map(),
    toolUseCache: {},
    emittedToolCalls: new Set(),
    liveBackgroundTasks: new Map(),
    owedTrailingIdles: 0,
    messageIdToUuid: new Map(),
    sessionFailureState: { epoch: randomUUID(), revisions: new Map(), active: new Map() },
    fileChangeReportRequestIds: new Set(),
    turnQueue: [],
    activeTurn: null,
    input: new Pushable(),
    query,
  }
}

function harness(t) {
  const updates = [],
    errors = []
  const agent = new ClaudeAcpAgent(
    { sessionUpdate: async (notification) => void updates.push(notification) },
    { log: () => {}, error: (...args) => errors.push(args.map(String).join(' ')) },
  )
  const query = sdkStream()
  const session = newSession(query)
  const inputs = session.input[Symbol.asyncIterator]()

  agent.sessions[SESSION] = session
  session.consumer = agent.runConsumer(session, { sessionId: SESSION })
  t.after(async () => {
    if (!session.queryClosed) query.end()
    await session.consumer
  })

  const states = () =>
    updates
      .map(({ update }) => update._meta?.['ai.nuphos/sessionState']?.state)
      .filter((value) => value !== undefined)

  return {
    agent,
    session,
    query,
    errors,
    updates,
    states,
    lastState: () => states().at(-1),
    async prompt() {
      const response = agent.prompt({ sessionId: SESSION, prompt: [{ type: 'text', text: 'hi' }] })
      const { uuid } = (await inputs.next()).value

      return { response, uuid }
    },
    async emit(message) {
      query.push(message)
      await tick()
      await tick()
    },
  }
}

test('a turn held for subagents and cancelled after the SDK went idle publishes idle', async (t) => {
  const h = harness(t),
    { response, uuid } = await h.prompt()

  await h.emit(state('running'))
  await h.emit(echo(uuid))
  h.session.activeTurn.spawnedTaskIds = new Set(['task'])
  h.session.liveBackgroundTasks.set('task', { isSubagent: true })
  await h.emit(result(uuid))
  await h.emit(state('idle'))
  assert.equal(h.lastState(), 'active')

  await h.agent.cancel({ sessionId: SESSION })
  assert.equal((await response).stopReason, 'cancelled')
  await until(() => h.lastState() === 'idle', `stuck at ${h.lastState()}`)
})

test('a force-cancelled turn on a wedged query publishes idle', async (t) => {
  const h = harness(t),
    { response, uuid } = await h.prompt()

  h.agent.forceCancelGraceMs = 0
  await h.emit(state('running'))
  await h.emit(echo(uuid))
  assert.equal(h.lastState(), 'active')

  await h.agent.cancel({ sessionId: SESSION })
  assert.equal((await response).stopReason, 'cancelled')
  await until(() => h.lastState() === 'idle', `stuck at ${h.lastState()}`)
  assert.ok(h.errors.some((line) => line.includes('cancel floor elapsed')))

  await h.emit(state('running'))
  assert.equal(h.lastState(), 'active')
})

test('a completed turn stays active until the SDK trailing idle', async (t) => {
  const h = harness(t),
    { response, uuid } = await h.prompt()

  await h.emit(state('running'))
  await h.emit(echo(uuid))
  await h.emit(result(uuid))
  assert.equal((await response).stopReason, 'end_turn')
  await tick()
  assert.equal(h.lastState(), 'active')
  await h.emit(state('idle'))
  assert.equal(h.lastState(), 'idle')
})

test('a prompt the SDK has not picked up yet is active through an earlier idle', async (t) => {
  const h = harness(t),
    { response, uuid } = await h.prompt()

  await h.emit(state('idle'))
  assert.equal(h.lastState(), 'active')
  await h.emit(state('running'))
  await h.emit(echo(uuid))
  await h.emit(result(uuid))
  await h.emit(state('idle'))
  await response
  assert.equal(h.lastState(), 'idle')
})

test('an SDK stream error settles the prompt and publishes interrupted', async (t) => {
  const h = harness(t),
    { response, uuid } = await h.prompt()

  await h.emit(state('running'))
  await h.emit(echo(uuid))
  h.query.fail(new Error('stream broke'))
  await assert.rejects(response)
  await until(() => h.lastState() === 'interrupted', `stuck at ${h.lastState()}`)
  assert.equal(h.states().includes('idle'), false)
})

test('an SDK stream end mid-turn settles the prompt and publishes interrupted', async (t) => {
  const h = harness(t),
    { response, uuid } = await h.prompt()

  await h.emit(state('running'))
  await h.emit(echo(uuid))
  h.query.end()
  await response.catch(() => {})
  await until(() => h.lastState() === 'interrupted', `stuck at ${h.lastState()}`)
})

test('loading a session publishes its state and records restoration phases', async (t) => {
  const home = await mkdtemp(join(tmpdir(), 'claude-restore-'))
  const previous = process.env.HOME
  process.env.HOME = home
  t.after(async () => {
    if (previous === undefined) delete process.env.HOME
    else process.env.HOME = previous
    await rm(home, { recursive: true })
  })
  const conversation = randomUUID()
  const file = join(
    home,
    '.mexerica',
    'session-homes',
    createHash('sha256').update(conversation).digest('hex'),
    'session-restore.json',
  )
  const updates = []
  const agent = new ClaudeAcpAgent(
    { sessionUpdate: async (notification) => void updates.push(notification) },
    { log: () => {}, error: () => {} },
  )

  agent.getOrCreateSession = async ({ sessionId }) => {
    agent.sessions[sessionId] = newSession(sdkStream())
    return { sessionId }
  }
  agent.replaySessionHistory = async () => {
    const snapshot = JSON.parse(await readFile(file, 'utf8'))
    assert.equal(snapshot.phase, 'history-replay')
    assert.equal(snapshot.status, 'running')
  }
  agent.sendAvailableCommandsUpdate = async () => {}
  for (const method of ['loadSession', 'resumeSession']) {
    updates.length = 0
    await agent[method]({
      sessionId: SESSION,
      cwd: '/test',
      mcpServers: [],
      _meta: { claudeCode: { options: { env: { NUPHOS_SESSION_ID: conversation } } } },
    })
    const diagnostic = JSON.parse(await readFile(file, 'utf8'))
    assert.equal(diagnostic.status, 'completed')
    const phases = diagnostic.steps.map((step) => step.phase)
    assert.ok(phases.includes('provider-update'))
    assert.ok(phases.includes('sdk-session'))
    assert.equal(phases.includes('history-replay'), method === 'loadSession')
    assert.deepEqual(
      updates.map(({ update }) => update._meta?.['ai.nuphos/sessionState']?.state),
      ['idle'],
      method,
    )
    assert.equal(agent.sessions[SESSION].activeTurn, null)
  }
  await tick()
})

test('a prompt suggestion after the turn is forwarded as session info', async (t) => {
  const h = harness(t),
    { response, uuid } = await h.prompt()

  await h.emit(state('running'))
  await h.emit(echo(uuid))
  await h.emit(result(uuid))
  await h.emit(state('idle'))
  assert.equal((await response).stopReason, 'end_turn')

  await h.emit({
    type: 'prompt_suggestion',
    suggestion: 'run the tests',
    uuid: randomUUID(),
    session_id: SESSION,
  })
  assert.deepEqual(
    h.updates.map(({ update }) => update._meta?.['ai.nuphos/promptSuggestion']).filter(Boolean),
    [{ suggestion: 'run the tests' }],
  )
})

// The real Claude Code, against a stub API: it asked for three titles per session,
// one of them with the whole first message again, and no screen shows any.
test('an ordinary conversation asks the model for its answer and for no title', async (t) => {
  const home = await mkdtemp(join(tmpdir(), 'claude-titles-'))
  const requests = []
  const api = createServer((req, res) => {
    let body = ''
    req.on('data', (chunk) => (body += chunk))
    req.on('end', () => {
      if (!req.url.startsWith('/v1/messages') || req.url.includes('count_tokens'))
        return res.writeHead(404).end()
      const { model, messages } = JSON.parse(body)
      requests.push(JSON.stringify(messages))
      const events = [
        {
          type: 'message_start',
          message: {
            id: 'msg_stub',
            type: 'message',
            role: 'assistant',
            model,
            content: [],
            stop_reason: null,
            stop_sequence: null,
            usage: { input_tokens: 1, output_tokens: 1 },
          },
        },
        { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
        { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'answered' } },
        { type: 'content_block_stop', index: 0 },
        {
          type: 'message_delta',
          delta: { stop_reason: 'end_turn', stop_sequence: null },
          usage: { output_tokens: 1 },
        },
        { type: 'message_stop' },
      ]
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      res.end(
        events.map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join(''),
      )
    })
  })
  await new Promise((ready) => api.listen(0, '127.0.0.1', ready))
  t.after(async () => {
    api.close()
    await rm(home, { recursive: true, force: true })
  })
  const adapter = new URL(
    '../image/claude-agent-acp/node_modules/@agentclientprotocol/claude-agent-acp/dist/acp-agent.js',
    import.meta.url,
  )
  const { stdout } = await promisify(execFile)(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `
    import { ClaudeAcpAgent } from ${JSON.stringify(adapter.href)};
    const states = [];
    const agent = new ClaudeAcpAgent({ sessionUpdate: async ({ update }) => {
      const state = update._meta?.['ai.nuphos/sessionState']?.state;
      if (state) states.push(state);
    } }, { log() {}, error() {} });
    const { sessionId } = await agent.newSession({ cwd: process.env.HOME, mcpServers: [],
      _meta: { claudeCode: { options: { env: { NUPHOS_SESSION_ID: 'ordinary', NUPHOS_TOKEN: 'synthetic' } } } } });
    const { stopReason } = await agent.prompt({ sessionId,
      prompt: [{ type: 'text', text: 'Explain this project. ' + 'word '.repeat(500) }] });
    // Titles were asked for beside the answer and after the turn went idle.
    await new Promise((done) => setTimeout(done, 3000));
    console.log(JSON.stringify({ stopReason, last: states.at(-1) }));
    process.exit(0);
  `,
    ],
    {
      cwd: home,
      env: {
        PATH: process.env.PATH,
        HOME: home,
        CLAUDE_CONFIG_DIR: join(home, '.claude'),
        ANTHROPIC_API_KEY: 'sk-ant-stub',
        ANTHROPIC_BASE_URL: `http://127.0.0.1:${api.address().port}`,
      },
      encoding: 'utf8',
      timeout: 60_000,
    },
  )

  assert.deepEqual(JSON.parse(stdout.trim().split('\n').at(-1)), {
    stopReason: 'end_turn',
    last: 'idle',
  })
  assert.equal(requests.length, 1, requests.map((body) => body.slice(0, 200)).join('\n'))
  assert.match(requests[0], /Explain this project/)
})

// Recorded from SDK 0.3.322: a steer sent with priority 'now' during a
// task-notification cycle aborts that cycle, then answers the steer in a cycle
// of its own whose result carries the steer's uuid and no origin.
test('a steer during a cycle Claude Code started on its own is injected and completes', async (t) => {
  const h = harness(t)
  let refreshes = 0

  globalThis.nuphosRefreshSkills = async () => void refreshes++
  t.after(() => delete globalThis.nuphosRefreshSkills)
  const steer = (text) =>
    h.agent.steer({
      sessionId: SESSION,
      prompt: [{ type: 'text', text }],
      _meta: { steering: { idleBehavior: 'promptRequired' } },
    })

  assert.deepEqual(await steer('nothing runs'), {
    outcome: 'promptRequired',
    reason: 'noRunningTurn',
  })
  await h.emit(state('running'))
  assert.equal(h.lastState(), 'active')

  assert.deepEqual(await steer('stop'), { outcome: 'injected' })
  const { value: sent } = await h.session.input[Symbol.asyncIterator]().next()
  assert.equal(sent.priority, 'now')
  // It carries no credential of its own, so it does not wait on a skills re-sync.
  assert.equal(refreshes, 0)

  await h.emit({ ...result(undefined), origin: { kind: 'task-notification' } })
  await h.emit({ ...result(sent.uuid), origin: undefined })
  await h.emit(state('idle'))
  await until(() => h.session.turnQueue.every((turn) => turn.settled), 'steer never settled')
  assert.equal(h.lastState(), 'idle')
  assert.deepEqual(h.errors, [])
})
