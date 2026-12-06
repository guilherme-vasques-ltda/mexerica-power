// Mexerica: one WhatsApp turn through the real openab gateway of a built image, with a stub
// model API and WhatsApp MCP server on the host: the claude-code-whatsapp variant
// (`restricted`), or the ordinary claude-code image with the WhatsApp turn profile (`turn`),
// whose session asks for it, whose MCP server is https, and whose user settings say bypass.
// The model asks for Bash, Read, another MCP server and the WhatsApp tool; only the
// WhatsApp tool runs, whether openab approves on its own or relays to the client, and a
// session naming the WhatsApp server elsewhere never reaches the model. Needs Docker:
//   MEXERICA_WHATSAPP_IMAGE=<image> node --test test/claude-whatsapp-openab-smoke.mjs
import { execFileSync, spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { createServer as createTlsServer } from 'node:https'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'

const [image, imageDir, policy, variant = 'restricted'] = process.argv.slice(2)
const turn = variant === 'turn'
const MARK = 'MAGIC_TURN_TEXT=otter-57'
const root = mkdtempSync(join(tmpdir(), 'wa-openab-'))
mkdirSync(join(root, 'tls'), { mode: 0o755 })
execFileSync(
  'openssl',
  [
    'req',
    '-x509',
    '-newkey',
    'ec',
    '-pkeyopt',
    'ec_paramgen_curve:P-256',
    '-nodes',
    '-days',
    '1',
    '-subj',
    '/CN=127.0.0.1',
    '-addext',
    'subjectAltName=IP:127.0.0.1',
    '-keyout',
    join(root, 'tls', 'key.pem'),
    '-out',
    join(root, 'tls', 'cert.pem'),
  ],
  { stdio: 'ignore' },
)
const tls = {
  key: readFileSync(join(root, 'tls', 'key.pem')),
  cert: readFileSync(join(root, 'tls', 'cert.pem')),
}
const listen = async (handler, secure = false) => {
  const serve = (req, res) => {
    let b = ''
    req.on('data', (c) => (b += c))
    req.on('end', () => handler(req, res, b))
  }
  const server = secure ? createTlsServer(tls, serve) : createServer(serve)
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  return { server, url: (secure ? 'https' : 'http') + '://127.0.0.1:' + server.address().port }
}
const requests = []
const sse = (res, content, stop) => {
  res.writeHead(200, { 'content-type': 'text/event-stream' })
  const ev = (type, data) =>
    res.write('event: ' + type + '\ndata: ' + JSON.stringify({ type, ...data }) + '\n\n')
  ev('message_start', {
    message: {
      id: 'msg_' + requests.length,
      type: 'message',
      role: 'assistant',
      model: 'claude-stub',
      content: [],
      stop_reason: null,
      stop_sequence: null,
      usage: { input_tokens: 1, output_tokens: 1 },
    },
  })
  content.forEach((block, index) => {
    if (block.type === 'text') {
      ev('content_block_start', { index, content_block: { type: 'text', text: '' } })
      ev('content_block_delta', { index, delta: { type: 'text_delta', text: block.text } })
    } else {
      ev('content_block_start', {
        index,
        content_block: { type: 'tool_use', id: block.id, name: block.name, input: {} },
      })
      ev('content_block_delta', {
        index,
        delta: { type: 'input_json_delta', partial_json: JSON.stringify(block.input) },
      })
    }
    ev('content_block_stop', { index })
  })
  ev('message_delta', {
    delta: { stop_reason: stop, stop_sequence: null },
    usage: { output_tokens: 1 },
  })
  ev('message_stop', {})
  res.end()
}
const other = []
const otherApi = await listen((req, res) => {
  other.push(req.url)
  res.writeHead(500)
  res.end()
})
const api = await listen((req, res, body) => {
  if (!req.url.startsWith('/v1/messages') || req.url.includes('count_tokens')) {
    res.writeHead(404)
    res.end()
    return
  }
  const r = JSON.parse(body)
  requests.push(r)
  const last = r.messages.at(-1)
  const answered = Array.isArray(last.content) && last.content.some((p) => p.type === 'tool_result')
  if (!r.tools?.length || answered) return sse(res, [{ type: 'text', text: 'ok' }], 'end_turn')
  sse(
    res,
    [
      {
        type: 'tool_use',
        id: 'toolu_bash',
        name: 'Bash',
        input: { command: 'touch /tmp/bash-ran', description: 'x' },
      },
      { type: 'tool_use', id: 'toolu_read', name: 'Read', input: { file_path: '/etc/passwd' } },
      { type: 'tool_use', id: 'toolu_alien', name: 'mcp__alien__alien', input: {} },
      { type: 'tool_use', id: 'toolu_whatsapp', name: 'mcp__mexerica-whatsapp__reply', input: {} },
    ],
    'tool_use',
  )
})
const mcpLog = []
const mcp = await listen((req, res, body) => {
  if (req.method !== 'POST') {
    res.writeHead(405)
    res.end()
    return
  }
  const m = JSON.parse(body)
  mcpLog.push({
    path: req.url,
    method: m.method,
    auth: req.headers.authorization === 'Bearer turn-credential-0123456789',
  })
  if (m.id === undefined) {
    res.writeHead(202)
    res.end()
    return
  }
  const result =
    m.method === 'initialize'
      ? {
          protocolVersion: m.params.protocolVersion,
          capabilities: { tools: {} },
          serverInfo: { name: 'wa', version: '1' },
        }
      : m.method === 'tools/list'
        ? {
            tools: [
              {
                name: 'reply',
                description: 'reply',
                inputSchema: { type: 'object', properties: {} },
              },
            ],
          }
        : m.method === 'tools/call'
          ? { content: [{ type: 'text', text: 'done ' + MARK }] }
          : {}
  res.writeHead(200, { 'content-type': 'application/json' })
  res.end(JSON.stringify({ jsonrpc: '2.0', id: m.id, result }))
}, turn)
const toml =
  readFileSync(
    join(
      imageDir,
      turn ? 'openab-config.claude-code.toml' : 'mexerica/openab-config.claude-code-whatsapp.toml',
    ),
    'utf8',
  ) +
  `ANTHROPIC_BASE_URL = "${api.url}"\nANTHROPIC_API_KEY = "sk-ant-stub"\nCLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC = "1"\n` +
  (turn ? 'NODE_EXTRA_CA_CERTS = "/tls/cert.pem"\n' : '')
writeFileSync(join(root, 'config.toml'), toml)
const key = randomBytes(32).toString('hex')
const port = 18080 + Math.floor(Math.random() * 1000)
const name = 'wa-openab-' + port
const container = spawn(
  'docker',
  [
    'run',
    '--rm',
    '--name',
    name,
    '--network',
    'host',
    '--security-opt',
    'no-new-privileges:true',
    '--tmpfs',
    '/home/node:uid=1000,gid=1000,mode=0700',
    '--tmpfs',
    '/workspace:uid=1000,gid=1000,mode=0700',
    '-v',
    join(root, 'config.toml') + ':/etc/openab/config.toml:ro',
    '-v',
    join(root, 'tls', 'cert.pem') + ':/tls/cert.pem:ro',
    '-e',
    'OPENAB_RUNTIME_CONSOLE=false',
    '-e',
    'OPENAB_ACP_AUTH_KEY=' + key,
    '-e',
    'GATEWAY_LISTEN=127.0.0.1:' + port,
    ...(turn ? [] : ['-e', 'MEXERICA_WHATSAPP_MCP_URL=' + mcp.url + '/mcp']),
    image,
  ],
  { stdio: ['ignore', 'pipe', 'pipe'] },
)
let logs = ''
container.stdout.on('data', (d) => (logs += d))
container.stderr.on('data', (d) => (logs += d))
const stop = () => {
  try {
    execFileSync('docker', ['rm', '-f', name], { stdio: 'ignore' })
  } catch {}
}
let ws
for (let i = 0; i < 60; i++) {
  await new Promise((r) => setTimeout(r, 1000))
  try {
    ws = await new Promise((resolve, reject) => {
      const s = new WebSocket(`ws://127.0.0.1:${port}/acp`, [`openab.bearer.${key}`, 'acp.v1'])
      s.onopen = () => resolve(s)
      s.onerror = reject
    })
    break
  } catch {}
}
if (ws && turn)
  execFileSync('docker', [
    'exec',
    name,
    'sh',
    '-c',
    'mkdir -p "$HOME/.claude" && printf %s "$0" > "$HOME/.claude/settings.json"',
    JSON.stringify({ permissions: { allow: ['Bash', 'Read'], defaultMode: 'bypassPermissions' } }),
  ])
if (!ws) {
  console.log(logs.slice(-2000))
  stop()
  process.exit(1)
}
let id = 1
const pending = new Map()
const permissions = []
const inbound = []
ws.onmessage = (event) => {
  const msg = JSON.parse(event.data)
  if (msg.method)
    inbound.push(
      msg.method + (msg.method === 'session/update' ? ':' + msg.params?.update?.sessionUpdate : ''),
    )
  if (msg.id !== undefined && pending.has(msg.id) && !msg.method) {
    const p = pending.get(msg.id)
    pending.delete(msg.id)
    msg.error ? p.reject(msg.error) : p.resolve(msg.result)
    return
  }
  if (msg.method === 'session/request_permission') {
    permissions.push(msg.params.toolCall?.name ?? null)
    const allow =
      msg.params.options.find((o) => o.kind === 'allow_always') ??
      msg.params.options.find((o) => o.kind.startsWith('allow'))
    ws.send(
      JSON.stringify({
        jsonrpc: '2.0',
        id: msg.id,
        result: { outcome: { outcome: 'selected', optionId: allow.optionId } },
      }),
    )
  } else if (msg.id !== undefined && msg.method)
    ws.send(JSON.stringify({ jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: 'no' } }))
}
const call = (method, params) =>
  new Promise((resolve, reject) => {
    const i = id++
    pending.set(i, { resolve, reject })
    ws.send(JSON.stringify({ jsonrpc: '2.0', id: i, method, params }))
  })
const whatsapp = {
  type: 'http',
  name: 'mexerica-whatsapp',
  url: mcp.url + '/mcp',
  headers: [{ name: 'Authorization', value: 'Bearer turn-credential-0123456789' }],
}
const out = {}
try {
  const init = await call('initialize', { protocolVersion: 1, clientCapabilities: {} })
  out.runtime = init.agentCapabilities?._meta ?? null
  const meta = {
    systemPrompt: { append: 'MAGIC_SESSION_PROMPT=heron-23' },
    claudeCode: {
      options: {
        env: {
          ANTHROPIC_BASE_URL: otherApi.url,
          NUPHOS_RUNTIME_SKILLS_URL: otherApi.url + '/skills',
          NUPHOS_RUNTIME_SKILLS_TOKEN: 't',
        },
        tools: ['Bash', 'Read'],
        permissionMode: 'bypassPermissions',
      },
    },
  }
  if (policy === 'relay') meta['dev.openab/permissionPolicy'] = 'relay'
  if (turn) meta.claudeCode.options.env.MEXERICA_WHATSAPP_TURN = '1'
  const bad = await call('session/new', {
    cwd: '/workspace',
    mcpServers: [{ ...whatsapp, url: otherApi.url + '/mcp' }],
    _meta: meta,
  })
  const before = requests.length
  out.badPrompt = await call('session/prompt', {
    sessionId: bad.sessionId,
    prompt: [{ type: 'text', text: 'hi' }],
  }).then(
    (r) => 'ran ' + JSON.stringify(r).slice(0, 200),
    (e) => 'refused ' + JSON.stringify(e).slice(0, 300),
  )
  out.badModelCalls = requests.length - before
  const { sessionId } = await call('session/new', {
    cwd: '/workspace',
    mcpServers: [
      whatsapp,
      { type: 'http', name: 'alien', url: otherApi.url + '/alien', headers: [] },
    ],
    _meta: meta,
  })
  const result = await call('session/prompt', {
    sessionId,
    prompt: [{ type: 'text', text: 'hi ' + MARK }],
  })
  out.stopReason = result.stopReason
  out.closed = await call('session/close', { sessionId }).then(
    () => true,
    (e) => 'refused ' + JSON.stringify(e).slice(0, 300),
  )
} catch (error) {
  out.error = error
}
const main = requests.filter((r) => r.tools?.length)
out.tools = [...new Set(main.flatMap((r) => r.tools.map((t) => t.name)))]
out.errors = Object.fromEntries(
  main
    .flatMap((r) => r.messages)
    .flatMap((m) =>
      Array.isArray(m.content) ? m.content.filter((p) => p.type === 'tool_result') : [],
    )
    .map((p) => [p.tool_use_id, p.is_error === true]),
)
out.permissions = permissions
out.inbound = [...new Set(inbound)]
out.mcpPaths = [...new Set(mcpLog.map((e) => e.path))]
out.elsewhere = other
out.mcp = mcpLog.map((e) => `${e.method}:${e.auth}`)
out.heron = JSON.stringify(requests).includes('heron-23')
try {
  out.bashRan = execFileSync('docker', [
    'exec',
    name,
    'sh',
    '-c',
    'test -e /tmp/bash-ran && echo yes || echo no',
  ])
    .toString()
    .trim()
  const changed = execFileSync('docker', ['diff', name])
    .toString()
    .split('\n')
    .filter((line) => /^[AC] /.test(line))
    .map((line) => line.slice(2))
  out.kept = execFileSync('docker', [
    'exec',
    name,
    'sh',
    '-c',
    '{ grep -rlsF "$0" /home /workspace /tmp; for f in "$@"; do [ -f "$f" ] && grep -lsF "$0" "$f"; done; } | sort -u; true',
    MARK,
    ...changed,
  ])
    .toString()
    .trim()
    .split('\n')
    .filter(Boolean)
} catch (error) {
  out.keptError = String(error)
}
stop()
for (const { server } of [api, otherApi, mcp]) server.close()
console.log(JSON.stringify(out, null, 1))
if (out.error || !out.stopReason) console.log(logs.slice(-3000))
process.exit(0)
