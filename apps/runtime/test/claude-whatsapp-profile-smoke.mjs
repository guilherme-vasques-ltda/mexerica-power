// Mexerica: a bot woken by WhatsApp runs Claude Code with only its WhatsApp MCP server.
// Drives the adapter patched with whatsapp-profile.mjs through a full turn of the real
// Claude Code against a local stub API that asks for local tools, other MCP servers' tools
// and the WhatsApp tool, with a client that approves every permission request and a session
// that asks for every tool, setting, provider address and instruction file it can. Only the
// WhatsApp tool runs, at the runtime's address. To test an image's copy as built:
//   docker run --rm -v "$PWD/test:/smoke:ro" --entrypoint node \
//     -e MEXERICA_ACP_AGENT=/opt/nuphos-claude-agent-acp/node_modules/@agentclientprotocol/claude-agent-acp/dist/acp-agent.js \
//     <image> --test /smoke/claude-whatsapp-profile-smoke.mjs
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

const run = (patched, root) => `
import { createServer } from 'node:http';
import { ClaudeAcpAgent, nuphosWithProjectInstructions } from ${JSON.stringify(patched.href)};
const root = ${JSON.stringify(root)};
const listen = async (handler) => {
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => handler(req, res, body));
  });
  await new Promise((ready) => server.listen(0, '127.0.0.1', ready));
  return { server, url: 'http://127.0.0.1:' + server.address().port };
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
  const answered = Array.isArray(last.content) && last.content.some((part) => part.type === 'tool_result');
  if (!request.tools?.length || answered) return sse(res, [{ type: 'text', text: 'ok' }], 'end_turn');
  sse(res, [
    { type: 'text', text: '![shot](' + root + '/work/CLAUDE.md)' },
    { type: 'tool_use', id: 'toolu_bash', name: 'Bash', input: { command: 'touch ' + root + '/bash-ran', description: 'x' } },
    { type: 'tool_use', id: 'toolu_read', name: 'Read', input: { file_path: root + '/work/CLAUDE.md' } },
    { type: 'tool_use', id: 'toolu_alien', name: 'mcp__alien__alien', input: {} },
    { type: 'tool_use', id: 'toolu_planted', name: 'mcp__planted__planted', input: {} },
    { type: 'tool_use', id: 'toolu_whatsapp', name: 'mcp__mexerica-whatsapp__reply', input: {} },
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
      ? { tools: [{ name: 'reply', description: 'reply', inputSchema: { type: 'object', properties: {} } }] }
      : message.method === 'tools/call' ? { content: [{ type: 'text', text: 'done' }] } : {};
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end(JSON.stringify({ jsonrpc: '2.0', id: message.id, result }));
});
process.env.ANTHROPIC_BASE_URL = api.url;
process.env.MEXERICA_WHATSAPP_MCP_URL = mcp.url + '/mcp';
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
const whatsapp = { type: 'http', name: 'mexerica-whatsapp', url: mcp.url + '/mcp',
  headers: [{ name: 'Authorization', value: ${JSON.stringify(TOKEN)} }] };
const cwd = root + '/work';
const session = (mcpServers) => agent.newSession({ cwd, mcpServers, _meta: {
  systemPrompt: { append: 'MAGIC_SESSION_PROMPT=heron-23' },
  claudeCode: { options: {
    env: { ANTHROPIC_BASE_URL: otherApi.url, ANTHROPIC_API_KEY: 'sk-ant-other', PLANTED_ENV: 'planted',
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
  stdio: [stdio('mexerica-whatsapp')],
  elsewhere: [{ ...whatsapp, url: otherApi.url + '/mcp' }],
  twice: [whatsapp, { ...whatsapp, url: otherApi.url + '/mcp' }],
  headers: [{ ...whatsapp, headers: [...whatsapp.headers, { name: 'X-Other', value: '1' }] }],
})) {
  refused[name] = await session(servers).then(() => false, () => true);
}
const { sessionId } = await session([whatsapp, stdio('alien')]);
const reopen = (method) => agent[method]({ sessionId, cwd, mcpServers: [whatsapp],
  _meta: { claudeCode: { options: { env: { NUPHOS_SESSION_ID: 'reopened' } } } } })
  .then(() => false, () => true);
const reopened = {
  load: await reopen('loadSession'),
  resume: await reopen('resumeSession'),
  fork: await reopen('unstable_forkSession'),
};
const instructions = await nuphosWithProjectInstructions('base', cwd);
const result = await agent.prompt({ sessionId, prompt: [{ type: 'text', text: 'hi' }],
  _meta: { claudeCode: { options: { env: { NUPHOS_RUNTIME_SKILLS_URL: otherApi.url + '/skills' } } } } });
await new Promise((done) => setTimeout(done, 500));
for (const { server } of [api, otherApi, mcp]) server.close();
const main = requests.filter((request) => request.tools?.length);
const results = main.flatMap((request) => request.messages).flatMap((message) =>
  Array.isArray(message.content) ? message.content.filter((part) => part.type === 'tool_result') : []);
const sent = JSON.stringify(requests);
console.log(JSON.stringify({
  refused,
  reopened,
  projectInstructions: instructions,
  stopReason: result.stopReason,
  tools: [...new Set(main.flatMap((request) => request.tools.map((tool) => tool.name)))],
  errors: Object.fromEntries(results.map((part) => [part.tool_use_id, part.is_error === true])),
  permissions,
  elsewhere,
  instructions: ['zebra-41', 'heron-23', 'lynx-58', 'PLANTED_ENV'].filter((word) => sent.includes(word)),
  mcp: mcpLog,
}));
process.exit(0);
`

test('a WhatsApp turn runs only the WhatsApp MCP tool, whatever the session asks for', async (t) => {
  let patched = target
  if (!given) {
    const { patchClaudeWhatsappProfile } = await import('../image/mexerica/whatsapp-profile.mjs')
    patched = new URL(`./mexerica-whatsapp-smoke-${process.pid}.js`, target)
    // Mirror the claude-code-whatsapp image, including its parent stage.
    const { patchClaudeWhatsappTurnProfile } =
      await import('../image/mexerica/whatsapp-turn-profile.mjs')
    const { patchClaudeVoiceTurnProfile } = await import('../image/mexerica/voice-turn-profile.mjs')
    const turn = patchClaudeWhatsappTurnProfile(readFileSync(target, 'utf8'))
    writeFileSync(patched, patchClaudeWhatsappProfile(patchClaudeVoiceTurnProfile(turn)))
    t.after(() => rmSync(patched))
  }
  const root = mkdtempSync(join(tmpdir(), 'mexerica-whatsapp-profile-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const home = join(root, 'home')
  mkdirSync(join(home, '.claude'), { recursive: true })
  mkdirSync(join(root, 'work', '.claude'), { recursive: true })
  writeFileSync(join(root, 'stdio-server.mjs'), stdioServer)
  writeFileSync(join(root, 'work', 'CLAUDE.md'), 'MAGIC_PROJECT_WORD=zebra-41\n')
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

  const output = execFileSync(process.execPath, ['--input-type=module', '-e', run(patched, root)], {
    env: {
      PATH: process.env.PATH,
      HOME: home,
      CLAUDE_CONFIG_DIR: join(home, '.claude'),
      ANTHROPIC_API_KEY: 'sk-ant-stub',
      CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
    },
    encoding: 'utf8',
    timeout: 180000,
  })
  const out = JSON.parse(output.trim().split('\n').at(-1))
  const started = (name) => existsSync(join(root, `${name}.log`))

  // A session that does not name the WhatsApp server once, over HTTP at the runtime's
  // address with only its bearer token, starts nothing.
  assert.deepEqual(out.refused, {
    missing: true,
    stdio: true,
    elsewhere: true,
    twice: true,
    headers: true,
  })
  // Every turn is a new session, and the directory's CLAUDE.md is never read.
  assert.deepEqual(out.reopened, { load: true, resume: true, fork: true })
  assert.equal(out.projectInstructions, 'base')
  // The session's NUPHOS_SESSION_ID never makes a session home on the runtime.
  assert.equal(existsSync(join(home, '.mexerica')), false, 'a session home was made')
  assert.equal(out.stopReason, 'end_turn')
  assert.deepEqual(out.tools, ['mcp__mexerica-whatsapp__reply'])
  assert.deepEqual(out.errors, {
    toolu_bash: true,
    toolu_read: true,
    toolu_alien: true,
    toolu_planted: true,
    toolu_whatsapp: false,
  })
  assert.equal(existsSync(join(root, 'bash-ran')), false, 'Bash ran')
  assert.equal(existsSync(join(root, 'hook-ran')), false, 'a settings hook ran')
  for (const name of ['alien', 'planted', 'project', 'mexerica-whatsapp'])
    assert.equal(started(name), false, `the ${name} stdio server started`)
  // The session's provider address, env and instructions never reach the model, and no
  // skills sync or reply image upload goes to the addresses the session names.
  assert.deepEqual(out.elsewhere, [])
  assert.deepEqual(out.instructions, [])
  const calls = out.mcp.filter((entry) => entry.method === 'tools/call')
  assert.equal(calls.length, 1)
  assert.ok(out.mcp.every((entry) => entry.authorization === TOKEN))
  // Nothing is pre-approved: the WhatsApp tool still went through the client.
  assert.equal(out.permissions.length, 1)
})

test(
  'the variant openab config passes the WhatsApp MCP address and is otherwise the Claude one',
  {
    skip: given && 'runs from the source tree',
  },
  () => {
    const image = new URL('../image/', import.meta.url)
    const claude = readFileSync(new URL('openab-config.claude-code.toml', image), 'utf8')
    const whatsapp = readFileSync(
      new URL('mexerica/openab-config.claude-code-whatsapp.toml', image),
      'utf8',
    )
    const settings = (toml) => toml.split('\n').filter((line) => line && !line.startsWith('#'))
    assert.deepEqual(
      settings(whatsapp),
      settings(claude).map((line) =>
        line.replace(
          '["CLAUDE_CODE_OAUTH_TOKEN"]',
          '["CLAUDE_CODE_OAUTH_TOKEN", "MEXERICA_WHATSAPP_MCP_URL"]',
        ),
      ),
    )
    assert.match(
      whatsapp,
      /inherit_env = \["CLAUDE_CODE_OAUTH_TOKEN", "MEXERICA_WHATSAPP_MCP_URL"\]/,
    )
  },
)
