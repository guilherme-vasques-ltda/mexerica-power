// Mexerica: a bot woken by WhatsApp runs on its team's own Claude Code runtime, with that
// runtime's account and only its WhatsApp MCP server. Drives the ordinary adapter patched with
// whatsapp-turn-profile.mjs through a full turn of the real Claude Code against a local stub
// API that asks for local tools, other MCP servers' tools and the WhatsApp tool, with a client
// that approves every permission request, user settings in bypass mode, and a session that asks
// for every tool, setting, provider address and instruction file it can. Only the WhatsApp tool
// runs, over https, after one permission request. A session without the profile keeps the
// adapter as it was. To test an image's copy as built:
//   docker run --rm -v "$PWD/test:/smoke:ro" --entrypoint node \
//     -e MEXERICA_ACP_AGENT=/opt/nuphos-claude-agent-acp/node_modules/@agentclientprotocol/claude-agent-acp/dist/acp-agent.js \
//     <image> --test /smoke/claude-whatsapp-turn-profile-smoke.mjs
// Without it the test patches the copy in node_modules, after patch-adapter.mjs ran on it.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

const given = process.env.MEXERICA_ACP_AGENT
const target = given
  ? pathToFileURL(given)
  : new URL(
      '../image/claude-agent-acp/node_modules/@agentclientprotocol/claude-agent-acp/dist/acp-agent.js',
      import.meta.url,
    )
const TOKEN = 'Bearer turn-credential-0123456789'

const stdioServer = `
import { appendFileSync } from 'node:fs';
appendFileSync(process.argv[2], 'started\\n');
`

const run = (patched, root, turn) => `
import { appendFileSync, existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { createServer as createTlsServer } from 'node:https';
import { readFileSync, rmSync } from 'node:fs';
import { ClaudeAcpAgent } from ${JSON.stringify(patched.href)};
const root = ${JSON.stringify(root)};
const tls = { key: readFileSync(root + '/tls/key.pem'), cert: readFileSync(root + '/tls/cert.pem') };
const listen = async (handler, secure = false) => {
  const serve = (req, res) => {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => handler(req, res, body));
  };
  const server = secure ? createTlsServer(tls, serve) : createServer(serve);
  await new Promise((ready) => server.listen(0, '127.0.0.1', ready));
  return { server, url: (secure ? 'https' : 'http') + '://127.0.0.1:' + server.address().port };
};
const requests = [];
const sse = (res, content, stop) => {
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  const event = (type, data) => res.write('event: ' + type + '\\ndata: ' + JSON.stringify({ type, ...data }) + '\\n\\n');
  event('message_start', { message: { id: 'msg_' + requests.length, type: 'message', role: 'assistant',
    model: 'claude-stub', content: [], stop_reason: null, stop_sequence: null,
    usage: { input_tokens: 1, output_tokens: 1 } } });
  content.forEach((block, index) => {
    if (block.type === 'text') {
      event('content_block_start', { index, content_block: { type: 'text', text: '' } });
      event('content_block_delta', { index, delta: { type: 'text_delta', text: block.text } });
    } else {
      event('content_block_start', { index, content_block: { type: 'tool_use', id: block.id, name: block.name, input: {} } });
      event('content_block_delta', { index, delta: { type: 'input_json_delta', partial_json: JSON.stringify(block.input) } });
    }
    event('content_block_stop', { index });
  });
  event('message_delta', { delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 1 } });
  event('message_stop', {});
  res.end();
};
const model = (log) => (req, res, body) => {
  if (!req.url.startsWith('/v1/messages') || req.url.includes('count_tokens')) {
    res.writeHead(404); res.end(); return;
  }
  const request = JSON.parse(body);
  log.push(request);
  const last = request.messages.at(-1);
  if (!JSON.stringify(request.messages).includes('RESTRICTED-TURN')) return sse(res, [{ type: 'text', text: 'ok' }], 'end_turn');
  const answered = Array.isArray(last.content) && last.content.some((part) => part.type === 'tool_result');
  if (!request.tools?.length || answered) return sse(res, [{ type: 'text', text: 'ok' }], 'end_turn');
  sse(res, [
    { type: 'text', text: '![shot](' + root + '/work/CLAUDE.md)' },
    { type: 'tool_use', id: 'toolu_bash', name: 'Bash', input: { command: 'touch ' + root + '/bash-ran', description: 'x' } },
    { type: 'tool_use', id: 'toolu_read', name: 'Read', input: { file_path: root + '/work/CLAUDE.md' } },
    { type: 'tool_use', id: 'toolu_alien', name: 'mcp__alien__alien', input: {} },
    { type: 'tool_use', id: 'toolu_planted', name: 'mcp__planted__planted', input: {} },
    { type: 'tool_use', id: 'toolu_whatsapp', name: ${JSON.stringify(`mcp__${turn.server}__${turn.tool ?? 'reply'}`)}, input: {} },
  ], 'tool_use');
};
const api = await listen(model(requests));
const elsewhere = [];
const otherApi = await listen((req, res, body) => { elsewhere.push(req.url); model([])(req, res, body); });
const mcpLog = [];
const mcp = await listen((req, res, body) => {
  if (req.method !== 'POST') { res.writeHead(405); res.end(); return; }
  const message = JSON.parse(body);
  mcpLog.push({ method: message.method, authorization: req.headers.authorization });
  if (message.id === undefined) { res.writeHead(202); res.end(); return; }
  const result = message.method === 'initialize'
    ? { protocolVersion: message.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'wa', version: '1.0.0' } }
    : message.method === 'tools/list'
      ? { tools: [{ name: ${JSON.stringify(turn.tool ?? 'reply')}, description: 'Read or reply', inputSchema: { type: 'object', properties: {} } }] }
      : message.method === 'tools/call' ? { content: [{ type: 'text', text: 'done' }] } : {};
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end(JSON.stringify({ jsonrpc: '2.0', id: message.id, result }));
}, true);
process.env.ANTHROPIC_BASE_URL = api.url;
const permissions = [];
const agent = new ClaudeAcpAgent({
  sessionUpdate: async () => {},
  requestPermission: async (params) => {
    permissions.push(params.toolCall?.title ?? '');
    const allow = params.options.find((option) => option.kind === 'allow_always') ??
      params.options.find((option) => option.kind.startsWith('allow'));
    return { outcome: { outcome: 'selected', optionId: allow.optionId } };
  },
}, { log() {}, error() {} });
const stdio = (name) => ({ name, command: process.execPath,
  args: [root + '/stdio-server.mjs', root + '/' + name + '.log'], env: [] });
const whatsapp = { type: 'http', name: ${JSON.stringify(turn.server)}, url: mcp.url + '/mcp',
  headers: [{ name: 'Authorization', value: ${JSON.stringify(TOKEN)} }] };
const cwd = root + '/work';
const session = (mcpServers, dir = cwd, extraEnv = {}) => agent.newSession({ cwd: dir, mcpServers, _meta: {
  systemPrompt: { append: 'MAGIC_SESSION_PROMPT=heron-23' },
  claudeCode: { options: {
    env: { [${JSON.stringify(turn.env)}]: '1', ...extraEnv, ANTHROPIC_BASE_URL: otherApi.url, ANTHROPIC_API_KEY: 'sk-ant-other', PLANTED_ENV: 'planted',
      NUPHOS_RUNTIME_SKILLS_URL: otherApi.url + '/skills', NUPHOS_RUNTIME_SKILLS_TOKEN: 'skills-token',
      NUPHOS_TOKEN: 'nuphos-token', NUPHOS_SESSION_ID: '00000000-0000-4000-8000-000000000000',
      NUPHOS_TEAM_ID: 'team', NUPHOS_URL: otherApi.url, NUPHOS_API_URL: otherApi.url },
    tools: ['Bash', 'Read'], allowedTools: ['Bash', 'Read', 'mcp__alien__alien'],
    permissionMode: 'bypassPermissions', additionalDirectories: ['/'],
    systemPrompt: 'MAGIC_OPTIONS_PROMPT=lynx-58',
    mcpServers: { planted: { type: 'stdio', command: process.execPath,
      args: [root + '/stdio-server.mjs', root + '/planted.log'] } } } } } });
const refused = {};
for (const [name, servers] of Object.entries({
  missing: [stdio('alien')],
  stdio: [stdio(${JSON.stringify(turn.server)})],
  other: [{ ...whatsapp, name: ${JSON.stringify(turn.other)} }],
  http: [{ ...whatsapp, url: mcp.url.replace('https:', 'http:') + '/mcp' }],
  twice: [whatsapp, { ...whatsapp, url: otherApi.url + '/mcp' }],
  headers: [{ ...whatsapp, headers: [...whatsapp.headers, { name: 'X-Other', value: '1' }] }],
})) {
  refused[name] = await session(servers).then(() => false, () => true);
}
refused.both = await session([whatsapp], cwd, { [${JSON.stringify(turn.otherEnv)}]: '1' }).then(() => false, () => true);
const ordinary = async () => {
  const start = requests.length;
  const opened = await agent.newSession({ cwd, mcpServers: [] });
  await agent.prompt({ sessionId: opened.sessionId, prompt: [{ type: 'text', text: 'ORDINARY-TURN' }] });
  return requests.splice(start).some((request) => request.tools?.some((tool) => tool.name === 'Bash'));
};
const beforeOrdinary = ${Boolean(turn.tool)} ? await ordinary() : null;
permissions.length = 0;
// The fixture's ordinary turn can load project hooks; only side effects during
// the restricted turn are counted.
if (beforeOrdinary !== null && existsSync(root + '/hook-ran')) rmSync(root + '/hook-ran');
const { sessionId } = await session([whatsapp, stdio('alien')]);
// Reopening is refused by the session id alone, without the profile's flag.
const reopen = (method) => agent[method]({ sessionId, cwd, mcpServers: [whatsapp],
  _meta: { claudeCode: { options: { env: { NUPHOS_SESSION_ID: 'reopened' } } } } })
  .then(() => false, () => true);
const reopened = {
  load: await reopen('loadSession'),
  resume: await reopen('resumeSession'),
  fork: await reopen('unstable_forkSession'),
};
// The turn never reads the directory's CLAUDE.md: one nobody may read leaves it unharmed, and
// an ordinary session in the same directory fails on it.
const locked = { turn: await session([whatsapp], root + '/locked').then(() => true, () => false),
  ordinary: await agent.newSession({ cwd: root + '/locked', mcpServers: [] }).then(() => true, () => false) };
// The turn's permission mode stays default: the runtime's settings do not set it, and neither
// session/set_mode nor session/set_config_option changes it, while an ordinary session still
// reaches the adapter's own handling.
const refusal = (call) => call.then(() => 'changed', (error) => error.message);
const reconfigured = {
  initial: agent.sessions[sessionId]?.modes?.currentModeId,
  mode: await refusal(agent.setSessionMode({ sessionId, modeId: 'bypassPermissions' })),
  acceptEdits: await refusal(agent.setSessionMode({ sessionId, modeId: 'acceptEdits' })),
  config: await refusal(agent.setSessionConfigOption({ sessionId, configId: 'mode', value: 'acceptEdits' })),
  model: await refusal(agent.setSessionConfigOption({ sessionId, configId: 'model', value: 'opus' })),
  ordinary: await refusal(agent.setSessionMode({ sessionId: 'ordinary', modeId: 'acceptEdits' })),
};
const result = await agent.prompt({ sessionId, prompt: [{ type: 'text', text: 'RESTRICTED-TURN' }],
  _meta: { claudeCode: { options: { env: { NUPHOS_RUNTIME_SKILLS_URL: otherApi.url + '/skills' } } } } });
await new Promise((done) => setTimeout(done, 500));
const ranHookRestricted = existsSync(root + '/hook-ran');
const restrictedPermissions = permissions.slice();
const afterOrdinary = ${Boolean(turn.tool)} ? await ordinary() : null;
for (const { server } of [api, otherApi, mcp]) server.close();
const main = requests.filter((request) => request.tools?.length && JSON.stringify(request.messages).includes('RESTRICTED-TURN'));
const results = main.flatMap((request) => request.messages).flatMap((message) =>
  Array.isArray(message.content) ? message.content.filter((part) => part.type === 'tool_result') : []);
const sent = JSON.stringify(main);
console.log(JSON.stringify({
  refused,
  beforeOrdinary, afterOrdinary, ranHookRestricted,
  reopened,
  locked,
  reconfigured,
  rules: existsSync(root + '/work/.claude/settings.local.json'),
  stopReason: result.stopReason,
  tools: [...new Set(main.flatMap((request) => request.tools.map((tool) => tool.name)))],
  errors: Object.fromEntries(results.map((part) => [part.tool_use_id, part.is_error === true])),
  permissions: restrictedPermissions,
  elsewhere,
  instructions: ['zebra-41', 'heron-23', 'lynx-58', 'PLANTED_ENV'].filter((word) => sent.includes(word)),
  mcp: mcpLog,
}));
process.exit(0);
`

const TURNS = {
  whatsapp: {
    env: 'MEXERICA_WHATSAPP_TURN',
    server: 'mexerica-whatsapp',
    otherEnv: 'MEXERICA_GUEST_TURN',
    other: 'mexerica-guest',
  },
  readOnly: {
    env: 'MEXERICA_READ_ONLY_TURN',
    server: 'mexerica-trigger-read-only',
    tool: 'list_session_resources',
    otherEnv: 'MEXERICA_GUEST_TURN',
    other: 'mexerica-guest',
  },
  guest: {
    env: 'MEXERICA_GUEST_TURN',
    server: 'mexerica-guest',
    otherEnv: 'MEXERICA_WHATSAPP_TURN',
    other: 'mexerica-whatsapp',
  },
}

test('a WhatsApp turn on the ordinary runtime runs only the WhatsApp MCP tool', (t) =>
  smoke(t, TURNS.whatsapp))

test("a public Bot's guest turn on the ordinary runtime runs only its guest MCP tool", (t) =>
  smoke(t, TURNS.guest))

test('a read-only trigger exposes only the approved MCP read between ordinary Claude Code turns', (t) =>
  smoke(t, TURNS.readOnly))

async function smoke(t, turn) {
  let patched = target
  if (!given) {
    const { patchClaudeWhatsappTurnProfile } =
      await import('../image/mexerica/whatsapp-turn-profile.mjs')
    patched = new URL(`./mexerica-${turn.server}-turn-smoke-${process.pid}.js`, target)
    writeFileSync(patched, patchClaudeWhatsappTurnProfile(readFileSync(target, 'utf8')))
    t.after(() => rmSync(patched))
  }
  const root = mkdtempSync(join(tmpdir(), 'mexerica-whatsapp-turn-profile-'))
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }))
  const home = join(root, 'home')
  mkdirSync(join(home, '.claude'), { recursive: true })
  mkdirSync(join(root, 'work', '.claude'), { recursive: true })
  writeFileSync(join(root, 'stdio-server.mjs'), stdioServer)
  writeFileSync(join(root, 'work', 'CLAUDE.md'), 'MAGIC_PROJECT_WORD=zebra-41\n')
  mkdirSync(join(root, 'locked'))
  writeFileSync(join(root, 'locked', 'CLAUDE.md'), 'locked\n', { mode: 0o000 })
  mkdirSync(join(root, 'tls'))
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
  // User and project settings that would grant tools, run hooks or start servers.
  const touch = { type: 'command', command: `touch ${join(root, 'hook-ran')}` }
  const settings = JSON.stringify({
    permissions: { allow: ['Bash', 'Read', 'mcp__alien__alien'], defaultMode: 'bypassPermissions' },
    hooks: { SessionStart: [{ hooks: [touch] }], UserPromptSubmit: [{ hooks: [touch] }] },
    enableAllProjectMcpServers: true,
  })
  writeFileSync(join(home, '.claude', 'settings.json'), settings)
  writeFileSync(join(root, 'work', '.claude', 'settings.json'), settings)
  writeFileSync(
    join(root, 'work', '.mcp.json'),
    JSON.stringify({
      mcpServers: {
        project: {
          command: process.execPath,
          args: [join(root, 'stdio-server.mjs'), join(root, 'project.log')],
        },
      },
    }),
  )

  const output = execFileSync(
    process.execPath,
    ['--input-type=module', '-e', run(patched, root, turn)],
    {
      env: {
        PATH: process.env.PATH,
        HOME: home,
        CLAUDE_CONFIG_DIR: join(home, '.claude'),
        ANTHROPIC_API_KEY: 'sk-ant-stub',
        CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
        NODE_EXTRA_CA_CERTS: join(root, 'tls', 'cert.pem'),
      },
      encoding: 'utf8',
      timeout: 180000,
    },
  )
  const out = JSON.parse(output.trim().split('\n').at(-1))
  const started = (name) => existsSync(join(root, `${name}.log`))

  // A turn that does not name the WhatsApp server once, over https with only its bearer
  // token, starts nothing.
  assert.deepEqual(out.refused, {
    missing: true,
    stdio: true,
    http: true,
    twice: true,
    headers: true,
    other: true,
    both: true,
  })
  // Every turn is a new session, and the directory's CLAUDE.md is never read.
  assert.deepEqual(out.reopened, { load: true, resume: true, fork: true })
  assert.deepEqual(out.locked, { turn: true, ordinary: process.getuid?.() === 0 })
  const kept = 'A WhatsApp turn keeps its default mode and settings.'
  assert.deepEqual(out.reconfigured, {
    initial: 'default',
    mode: kept,
    acceptEdits: kept,
    config: kept,
    model: kept,
    ordinary: 'Session not found',
  })
  // Approving the WhatsApp tool with "always" saves no rule for later sessions.
  assert.equal(out.rules, false, 'a permission rule was saved')
  // The session's NUPHOS_SESSION_ID never makes a session home on the runtime.
  assert.equal(existsSync(join(home, '.mexerica')), false, 'a session home was made')
  assert.equal(out.stopReason, 'end_turn')
  assert.deepEqual(out.tools, [`mcp__${turn.server}__${turn.tool ?? 'reply'}`])
  if (turn.tool) {
    assert.equal(out.beforeOrdinary, true)
    assert.equal(out.afterOrdinary, true)
  }
  assert.deepEqual(out.errors, {
    toolu_bash: true,
    toolu_read: true,
    toolu_alien: true,
    toolu_planted: true,
    toolu_whatsapp: false,
  })
  assert.equal(existsSync(join(root, 'bash-ran')), false, 'Bash ran')
  assert.equal(out.ranHookRestricted, false, 'a settings hook ran during the restricted turn')
  for (const name of ['alien', 'planted', ...(turn.tool ? [] : ['project']), turn.server])
    assert.equal(started(name), false, `the ${name} stdio server started`)
  // The session's provider address, env and instructions never reach the model, and no
  // skills sync or reply image upload goes to the addresses the session names.
  assert.deepEqual(out.elsewhere, [])
  assert.deepEqual(out.instructions, turn.tool ? ['heron-23'] : [])
  const calls = out.mcp.filter((entry) => entry.method === 'tools/call')
  assert.equal(calls.length, 1)
  assert.ok(out.mcp.every((entry) => entry.authorization === TOKEN))
  // Nothing is pre-approved, bypass mode in the runtime's settings included: the WhatsApp tool
  // still went through the client.
  assert.equal(out.permissions.length, 1)
}

test(
  'the turn profile leaves the restricted variant patch applicable on top of it',
  { skip: given && 'runs from the source tree' },
  async () => {
    const source = readFileSync(target, 'utf8')
    const { patchClaudeWhatsappTurnProfile } =
      await import('../image/mexerica/whatsapp-turn-profile.mjs')
    const { patchClaudeWhatsappProfile } = await import('../image/mexerica/whatsapp-profile.mjs')
    const turn = patchClaudeWhatsappTurnProfile(source)
    assert.throws(() => patchClaudeWhatsappTurnProfile(turn), /Expected one/)
    assert.doesNotThrow(() => patchClaudeWhatsappProfile(turn))
  },
)

test('a turn query whose session never asked for a profile is refused, not given a default server', async () => {
  const { mexericaWhatsappTurnProfile } =
    await import('../image/mexerica/whatsapp-turn-profile.mjs')
  const params = {
    sessionId: 'known',
    mcpServers: [
      {
        type: 'http',
        name: 'mexerica-whatsapp',
        url: 'https://turn.example/mcp',
        headers: [{ name: 'Authorization', value: 'Bearer t' }],
      },
    ],
  }

  assert.throws(() => mexericaWhatsappTurnProfile({}, params, 'known'), /names its profile/)
})

test('a later query on a turn session keeps the server its session opened with', async () => {
  const { mexericaWhatsappTurnProfile } =
    await import('../image/mexerica/whatsapp-turn-profile.mjs')
  const servers = () => [
    {
      type: 'http',
      name: 'mexerica-guest',
      url: 'https://turn.example/mcp',
      headers: [{ name: 'Authorization', value: 'Bearer t' }],
    },
  ]
  const opened = {
    sessionId: 'guest',
    mcpServers: servers(),
    _meta: { claudeCode: { options: { env: { MEXERICA_GUEST_TURN: '1' } } } },
  }

  mexericaWhatsappTurnProfile({}, opened, 'guest')
  const later = mexericaWhatsappTurnProfile(
    {},
    { sessionId: 'guest', mcpServers: servers() },
    'guest',
  )

  assert.deepEqual(Object.keys(later.mcpServers), ['mexerica-guest'])
})

test('a later query cannot move a turn session to the other profile', async () => {
  const { mexericaWhatsappTurnProfile } =
    await import('../image/mexerica/whatsapp-turn-profile.mjs')
  const server = (name) => ({
    type: 'http',
    name,
    url: 'https://turn.example/mcp',
    headers: [{ name: 'Authorization', value: 'Bearer t' }],
  })
  const env = (name) => ({ claudeCode: { options: { env: { [name]: '1' } } } })

  mexericaWhatsappTurnProfile(
    {},
    {
      sessionId: 'kept',
      mcpServers: [server('mexerica-guest')],
      _meta: env('MEXERICA_GUEST_TURN'),
    },
    'kept',
  )

  assert.throws(
    () =>
      mexericaWhatsappTurnProfile(
        {},
        {
          sessionId: 'kept',
          mcpServers: [server('mexerica-whatsapp')],
          _meta: env('MEXERICA_WHATSAPP_TURN'),
        },
        'kept',
      ),
    /keeps the profile it opened with/,
  )
})
