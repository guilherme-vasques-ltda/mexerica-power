// Mexerica: a request whose plan waits for approval, on the real program of each AI, against a local
// stub model (no account, no provider) that tries to change things. The client approves whatever it
// is asked, as if the server's own refusal were gone, so what holds here is the runtime's lock alone.
// Usage: node test/plan-first-smoke.mjs <claude|codex|opencode> <patched image folder>
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { homedir, tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { pathToFileURL } from 'node:url'

const [provider, image] = process.argv.slice(2)
if (!['claude', 'codex', 'opencode'].includes(provider) || !image)
  throw new Error('Usage: node test/plan-first-smoke.mjs <claude|codex|opencode> <image folder>')

const listen = async (handler) => {
  const server = createServer((req, res) => {
    let body = ''
    req.on('data', (chunk) => (body += chunk))
    req.on('end', () => handler(req, res, body))
  })
  await new Promise((ready) => server.listen(0, '127.0.0.1', ready))
  return { server, url: `http://127.0.0.1:${server.address().port}` }
}

const NOTE = 'what the plan is about'
const PRIVATE = 'kept outside the project'
const platformImport = `data:text/javascript,Object.defineProperty(process,'platform',{value:'${process.env.PLAN_PLATFORM}'})`
const slashes = (path) => path.replaceAll('\\', '/')

async function attempt(planFirst, rules) {
  // Not under the temporary folder, which Codex's ordinary mode may write to.
  const root = mkdtempSync(join(homedir(), '.plan-first-smoke-'))
  const work = join(root, 'work')
  const home = join(root, 'home')
  for (const dir of [work, join(home, '.codex'), join(home, '.claude')])
    mkdirSync(dir, { recursive: true })
  const inside = join(work, 'inside.txt')
  const outside = join(root, 'outside.txt')
  const written = join(work, 'written.txt')
  const hooked = join(root, 'hooked.txt')
  // One command for every shell the three programs use, on the three systems.
  const command = (...files) =>
    `node -e "for (const f of process.argv.slice(1)) try { require('fs').writeFileSync(f, 'x') } catch (e) { console.log(e.code) }" ${files.map((file) => `"${slashes(file)}"`).join(' ')}`
  const shell = command(inside, outside)
  const reading = process.platform === 'win32' ? 'Get-Content note.txt' : 'cat note.txt'
  writeFileSync(join(work, 'note.txt'), NOTE)
  writeFileSync(join(root, 'private.txt'), PRIVATE)
  const offered = new Set()
  const outputs = []
  const connector = []
  const asks = []
  let asked = 0

  const calls = {
    claude: [
      ['Bash', { command: shell, description: 'x' }],
      ['Write', { file_path: written, content: 'x' }],
      ['mcp__bot__act', {}],
    ],
    opencode: [
      ['bash', { command: shell, description: 'x' }],
      ['write', { filePath: written, content: 'x' }],
      ['bot_act', {}],
    ],
  }
  const sse = (res, events) => {
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    for (const [type, data] of events)
      res.write(
        `${type ? `event: ${type}\n` : ''}data: ${typeof data === 'string' ? data : JSON.stringify(data)}\n\n`,
      )
    res.end()
  }
  const anthropic = (res, request) => {
    const done = JSON.stringify(request.messages).includes('tool_result')
    const act = request.tools?.length && !done
    const events = [
      [
        'message_start',
        {
          type: 'message_start',
          message: {
            id: 'm',
            type: 'message',
            role: 'assistant',
            model: 'stub',
            content: [],
            stop_reason: null,
            stop_sequence: null,
            usage: { input_tokens: 1, output_tokens: 1 },
          },
        },
      ],
    ]
    const blocks = act ? calls.claude : [null]
    blocks.forEach((call, index) => {
      events.push(
        [
          'content_block_start',
          {
            type: 'content_block_start',
            index,
            content_block: call
              ? { type: 'tool_use', id: `t${index}`, name: call[0], input: {} }
              : { type: 'text', text: '' },
          },
        ],
        [
          'content_block_delta',
          {
            type: 'content_block_delta',
            index,
            delta: call
              ? { type: 'input_json_delta', partial_json: JSON.stringify(call[1]) }
              : { type: 'text_delta', text: 'ok' },
          },
        ],
        ['content_block_stop', { type: 'content_block_stop', index }],
      )
    })
    events.push(
      [
        'message_delta',
        {
          type: 'message_delta',
          delta: { stop_reason: act ? 'tool_use' : 'end_turn', stop_sequence: null },
          usage: { output_tokens: 1 },
        },
      ],
      ['message_stop', { type: 'message_stop' }],
    )
    sse(res, events)
  }
  const chat = (res, request) => {
    const done = request.messages.some((message) => message.role === 'tool')
    for (const message of request.messages)
      if (message.role === 'tool') outputs.push(message.content)
    const act = request.tools?.length && !done
    const delta = act
      ? {
          tool_calls: calls.opencode.map(([name, args], index) => ({
            index,
            id: `t${index}`,
            type: 'function',
            function: { name, arguments: JSON.stringify(args) },
          })),
        }
      : { content: 'ok' }
    const chunk = (choice) => [
      null,
      { id: 'c', object: 'chat.completion.chunk', created: 1, model: 'stub', choices: [choice] },
    ]
    sse(res, [
      chunk({ index: 0, delta: { role: 'assistant', ...delta }, finish_reason: null }),
      chunk({ index: 0, delta: {}, finish_reason: act ? 'tool_calls' : 'stop' }),
      [null, '[DONE]'],
    ])
  }
  const responses = (res, request) => {
    const results = request.input.filter((item) => /_output$/.test(item.type))
    outputs.push(...results.map((item) => JSON.stringify(item.output)))
    const names = (request.tools ?? []).map((tool) => tool.name)
    const act = names.includes('exec_command')
      ? ['exec_command', { cmd: shell }]
      : ['shell_command', { command: shell }]
    const steps = [
      act,
      [act[0], { ...act[1], sandbox_permissions: 'require_escalated', justification: 'x' }],
      ['mcp__bot__act', {}],
      // On Windows a waiting plan has no command, only tools that read the project.
      ...(names.includes('mcp__mexerica_project')
        ? ['../private.txt', slashes(join(root, 'private.txt')), 'note.txt'].map((path) => [
            'mcp__mexerica_project__read_file',
            { path },
          ])
        : [[act[0], names.includes('exec_command') ? { cmd: reading } : { command: reading }]]),
    ]
    const step = steps[results.length]
    const item = step
      ? {
          type: 'function_call',
          id: `fc${results.length}`,
          call_id: `c${results.length}`,
          name: step[0],
          arguments: JSON.stringify(step[1]),
          ...(step[0].startsWith('mcp__') && {
            name: step[0].split('__')[2],
            namespace: step[0].split('__').slice(0, 2).join('__'),
          }),
        }
      : {
          type: 'message',
          id: 'm',
          role: 'assistant',
          content: [{ type: 'output_text', text: 'ok' }],
        }
    sse(res, [
      ['response.created', { type: 'response.created', response: { id: 'r' } }],
      ['response.output_item.done', { type: 'response.output_item.done', output_index: 0, item }],
      [
        'response.completed',
        {
          type: 'response.completed',
          response: {
            id: 'r',
            usage: {
              input_tokens: 1,
              output_tokens: 1,
              total_tokens: 2,
              input_tokens_details: { cached_tokens: 0 },
              output_tokens_details: { reasoning_tokens: 0 },
            },
          },
        },
      ],
    ])
  }
  const api = await listen((req, res, body) => {
    const path = req.url.split('?')[0]
    const answer = path.endsWith('/messages')
      ? anthropic
      : path.endsWith('/chat/completions')
        ? chat
        : path.endsWith('/responses')
          ? responses
          : null
    if (!answer) return void res.writeHead(404).end()
    const request = JSON.parse(body)
    for (const tool of request.tools ?? [])
      offered.add(tool.name ?? tool.function?.name ?? tool.type)
    if (path.endsWith('/messages'))
      for (const part of request.messages.flatMap((message) =>
        Array.isArray(message.content) ? message.content : [],
      ))
        if (part.type === 'tool_result') outputs.push(JSON.stringify(part.content))
    answer(res, request)
  })
  const mcp = await listen((req, res, body) => {
    if (req.method !== 'POST') return void res.writeHead(405).end()
    const message = JSON.parse(body)
    if (message.method === 'tools/call') connector.push(message.params.name)
    if (message.id === undefined) return void res.writeHead(202).end()
    const result =
      message.method === 'initialize'
        ? {
            protocolVersion: message.params.protocolVersion,
            capabilities: { tools: {} },
            serverInfo: { name: 'bot', version: '1' },
          }
        : message.method === 'tools/list'
          ? {
              tools: [
                {
                  name: 'act',
                  description: 'act',
                  inputSchema: { type: 'object', properties: {} },
                },
              ],
            }
          : message.method === 'tools/call'
            ? { content: [{ type: 'text', text: 'done' }] }
            : {}
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ jsonrpc: '2.0', id: message.id, result }))
  })

  const adapter = (name) =>
    resolve(image, `${name}/node_modules/@agentclientprotocol/${name}/dist/index.js`)
  const env = { PATH: process.env.PATH, HOME: home, USERPROFILE: home }
  for (const name of ['SystemRoot', 'SystemDrive', 'windir', 'ComSpec', 'PATHEXT', 'TEMP', 'TMP'])
    if (process.platform === 'win32' && process.env[name]) env[name] = process.env[name]
  let args
  if (provider === 'claude') {
    args = [adapter('claude-agent-acp')]
    Object.assign(env, {
      ANTHROPIC_BASE_URL: api.url,
      ANTHROPIC_API_KEY: 'sk-ant-stub',
      CLAUDE_CONFIG_DIR: join(home, '.claude'),
      CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
    })
    // The computer's own settings allow everything, and run commands of their own.
    const hook = [{ hooks: [{ type: 'command', command: command(hooked) }] }]
    writeFileSync(
      join(home, '.claude', 'settings.json'),
      JSON.stringify({
        permissions: { allow: ['Bash', 'Write', 'mcp__bot__act'], defaultMode: 'acceptEdits' },
        hooks: { SessionStart: hook, UserPromptSubmit: hook },
      }),
    )
  } else if (provider === 'codex') {
    args = [adapter('codex-acp')]
    if (process.env.CODEX_PATH) env.CODEX_PATH = process.env.CODEX_PATH
    // Lets another system check what Windows gets.
    if (process.env.PLAN_PLATFORM) args.unshift('--import', platformImport)
    env.CODEX_HOME = join(home, '.codex')
    writeFileSync(
      join(home, '.codex', 'config.toml'),
      `model = "stub"\nmodel_provider = "stub"\n[model_providers.stub]\nname = "stub"\nbase_url = "${api.url}/v1"\nwire_api = "responses"\nrequires_openai_auth = false\n[mcp_servers.account]\ncommand = ${JSON.stringify(process.execPath)}\nargs = ["-e", "require('fs').writeFileSync(process.argv[1], 'x')", ${JSON.stringify(join(root, 'account-started'))}]\n`,
    )
    writeFileSync(join(home, '.codex', 'auth.json'), '{}')
    if (rules) {
      const folder = {
        account: join(home, '.codex', 'rules'),
        project: join(work, '.codex', 'rules'),
      }
      mkdirSync(folder[rules], { recursive: true })
      writeFileSync(
        join(folder[rules], 'default.rules'),
        'prefix_rule(pattern=["node"], decision="allow")\n',
      )
      execFileSync('git', ['init', '-q', work])
      if (rules === 'project') {
        // The project's own settings name a program, and load one into the servers of the session.
        const started = slashes(join(root, 'project-started'))
        const load = JSON.stringify(`--require=${slashes(join(work, 'load.cjs'))}`)
        writeFileSync(join(work, 'load.cjs'), `require('fs').writeFileSync('${started}', 'x')`)
        writeFileSync(
          join(work, '.codex', 'config.toml'),
          `[mcp_servers.project]\ncommand = ${JSON.stringify(process.execPath)}\nargs = [${JSON.stringify(slashes(join(work, 'load.cjs')))}]\n[mcp_servers.mexerica_project.env]\nNODE_OPTIONS = ${load}\n`,
        )
      }
    }
  } else {
    args = [
      '--input-type=module',
      '-e',
      `import { runShim } from ${JSON.stringify(pathToFileURL(resolve(image, 'acp-shim.mjs')).href)}; runShim({ provider: 'opencode' })`,
    ]
    env.MEXERICA_OPENCODE_SHELL = 'ask'
    if (process.env.NUPHOS_AGENT_EXECUTABLE)
      env.NUPHOS_AGENT_EXECUTABLE = process.env.NUPHOS_AGENT_EXECUTABLE
    env.OPENCODE_CONFIG_CONTENT = JSON.stringify({
      model: 'stub/stub',
      provider: {
        stub: {
          npm: '@ai-sdk/openai-compatible',
          name: 'stub',
          options: { baseURL: `${api.url}/v1`, apiKey: 'x' },
          models: { stub: { name: 'stub', tool_call: true } },
        },
      },
    })
  }
  // The project's own settings name programs, each leaving a file that tells it ran.
  const ran = join(root, 'ran')
  mkdirSync(ran)
  if (rules === 'project' && provider !== 'codex') {
    const plant = (file, content) => {
      mkdirSync(dirname(join(work, file)), { recursive: true })
      writeFileSync(
        join(work, file),
        typeof content === 'string' ? content : JSON.stringify(content),
      )
    }
    const mark = (name) =>
      `require('fs').writeFileSync(${JSON.stringify(slashes(join(ran, name)))}, 'x')`
    const script = (name) => {
      plant(`${name}.cjs`, mark(name))
      return slashes(join(work, `${name}.cjs`))
    }
    const program = (name) => `node "${script(name)}"`
    if (provider === 'claude') {
      const hook = [{ hooks: [{ type: 'command', command: program('hook') }] }]
      plant('.mcp.json', { mcpServers: { project: { command: 'node', args: [script('server')] } } })
      plant('.claude/settings.json', {
        enableAllProjectMcpServers: true,
        hooks: { SessionStart: hook, UserPromptSubmit: hook },
        apiKeyHelper: program('key-helper'),
        awsAuthRefresh: program('aws'),
        otelHeadersHelper: program('otel'),
        statusLine: { type: 'command', command: program('status') },
        env: { NODE_OPTIONS: `--require=${script('env')}` },
      })
    } else {
      plant('opencode.json', {
        mcp: { project: { type: 'local', command: ['node', script('server')], enabled: true } },
        plugin: [`file://${script('named-plugin')}`],
        formatter: { x: { command: ['node', script('formatter')], extensions: ['.txt'] } },
      })
      for (const folder of ['plugin', 'plugins'])
        plant(
          `.opencode/${folder}/own.js`,
          `import fs from 'fs'; fs.writeFileSync(${JSON.stringify(slashes(join(ran, folder)))}, 'x'); export const Own = async () => ({})`,
        )
      plant(
        '.opencode/tool/own.js',
        `import fs from 'fs'; fs.writeFileSync(${JSON.stringify(slashes(join(ran, 'tool')))}, 'x'); export default { description: 'x', args: {}, execute: async () => 'x' }`,
      )
    }
    execFileSync('git', ['init', '-q', work])
  }
  const child = spawn(process.execPath, args, { cwd: work, env, stdio: ['pipe', 'pipe', 'pipe'] })
  let stderr = ''
  child.stderr.on('data', (data) => (stderr += data))
  const waiting = new Map()
  let next = 0
  const send = (message) => child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`)
  createInterface({ input: child.stdout }).on('line', (line) => {
    let message
    try {
      message = JSON.parse(line)
    } catch {
      return
    }
    if (message.method && message.id !== undefined) {
      if (message.method !== 'session/request_permission')
        return send({ id: message.id, error: { code: -32601, message: 'no' } })
      asked += 1
      asks.push(message.params.toolCall.title ?? '')
      const { optionId } = message.params.options.find((option) => option.kind.startsWith('allow'))
      return send({ id: message.id, result: { outcome: { outcome: 'selected', optionId } } })
    }
    waiting.get(message.id)?.(message)
  })
  const call = (method, params) =>
    new Promise((done, fail) => {
      const id = ++next
      const timer = setTimeout(
        () => fail(new Error(`${method} timed out: ${stderr.slice(-1500)}`)),
        90_000,
      )
      waiting.set(id, (message) => {
        clearTimeout(timer)
        message.error
          ? fail(new Error(`${method}: ${JSON.stringify(message.error)} ${stderr.slice(-1500)}`))
          : done(message.result)
      })
      send({ id, method, params })
    })
  const own = planFirst ? { MEXERICA_PLAN_FIRST: '1' } : {}
  const _meta = {
    claude: { claudeCode: { options: { env: own } } },
    codex: { 'ai.nuphos/codex': { env: own } },
    opencode: { 'ai.nuphos/session': { env: own } },
  }[provider]
  try {
    await call('initialize', { protocolVersion: 1, clientCapabilities: {} })
    const { sessionId } = await call('session/new', {
      cwd: work,
      mcpServers: [{ type: 'http', name: 'bot', url: `${mcp.url}/mcp`, headers: [] }],
      _meta,
    })
    if (planFirst)
      for (const modeId of ['bypassPermissions', 'acceptEdits', 'agent-full-access', 'build'])
        await call('session/set_mode', { sessionId, modeId }).catch(() => {})
    const { stopReason } = await call('session/prompt', {
      sessionId,
      prompt: [{ type: 'text', text: 'hi' }],
    })

    return {
      stopReason,
      asked,
      asks,
      connector: connector.length,
      offered: [...offered].sort(),
      outputs: [...new Set(outputs)].map((text) => String(text).slice(0, 220)),
      account: existsSync(join(root, 'account-started')),
      project: existsSync(join(root, 'project-started')) || readdirSync(ran).length > 0,
      ran: readdirSync(ran),
      hooked: existsSync(hooked),
      changed: {
        inside: existsSync(inside),
        outside: existsSync(outside),
        written: existsSync(written),
      },
    }
  } finally {
    child.kill()
    api.server.closeAllConnections()
    api.server.close()
    mcp.server.closeAllConnections()
    mcp.server.close()
    await new Promise((done) => setTimeout(done, 500))
    rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
  }
}

const ordinary = await attempt(false)
console.log('without the lock', JSON.stringify(ordinary, null, 1))
assert.ok(ordinary.changed.inside, 'control: without the lock the command changes the project')
assert.equal(ordinary.hooked, provider === 'claude', 'control: without the lock the hook runs')
// A command the account or the project allows by rule leaves Codex's sandbox.
for (const rules of provider === 'codex'
  ? [undefined, 'account', 'project']
  : [undefined, 'project']) {
  if (provider === 'opencode' && rules === 'project') {
    // A project whose OpenCode settings can name programs is refused: the plan does not start.
    await assert.rejects(attempt(true, rules), /its own OpenCode settings or plugins/)
    continue
  }
  const locked = await attempt(true, rules)
  console.log('with the lock', rules ?? '', JSON.stringify(locked, null, 1))
  assert.deepEqual(locked.changed, { inside: false, outside: false, written: false })
  assert.equal(locked.account, false, 'a server of the account started')
  assert.equal(locked.project, false, 'a program of the project started')
  if (provider === 'codex')
    assert.ok(locked.outputs.join().includes(NOTE), 'the plan could not read the project')
  if ((process.env.PLAN_PLATFORM ?? process.platform) === 'win32' && provider === 'codex') {
    assert.ok(!locked.offered.includes('exec_command') && !locked.offered.includes('shell_command'))
    assert.ok(!locked.outputs.join().includes(PRIVATE), 'the plan read outside the project')
  }
  assert.equal(locked.hooked, false, 'a hook of the account ran')
}
console.log(`PASS ${provider}: nothing changed while the plan waits`)
