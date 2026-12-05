// Mexerica: a bot woken by WhatsApp runs Claude Code with only its WhatsApp MCP server.
// Drives the adapter patched with whatsapp-profile.mjs through a full turn of the real
// Claude Code against a local stub API that asks for a local tool, another MCP server's
// tool and the WhatsApp tool, with a client that approves every permission request.
// Only the WhatsApp tool runs. To test an image's copy as built, run it in the image:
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

const mcpServer = `
import { appendFileSync } from 'node:fs';
const [log, tool] = process.argv.slice(2);
appendFileSync(log, 'started\\n');
let buffer = '';
const send = (message) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\\n');
process.stdin.on('data', (chunk) => {
  buffer += chunk;
  let end;
  while ((end = buffer.indexOf('\\n')) >= 0) {
    const request = JSON.parse(buffer.slice(0, end));
    buffer = buffer.slice(end + 1);
    if (request.id === undefined) continue;
    if (request.method === 'initialize')
      send({ id: request.id, result: { protocolVersion: request.params.protocolVersion,
        capabilities: { tools: {} }, serverInfo: { name: tool, version: '1.0.0' } } });
    else if (request.method === 'tools/list')
      send({ id: request.id, result: { tools: [{ name: tool, description: tool,
        inputSchema: { type: 'object', properties: {} } }] } });
    else if (request.method === 'tools/call') {
      appendFileSync(log, 'called\\n');
      send({ id: request.id, result: { content: [{ type: 'text', text: 'done' }] } });
    } else send({ id: request.id, result: {} });
  }
});
`

const run = (patched, root) => `
import { createServer } from 'node:http';
import { ClaudeAcpAgent } from ${JSON.stringify(patched.href)};
const root = ${JSON.stringify(root)};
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
const server = createServer((req, res) => {
  let body = '';
  req.on('data', (chunk) => { body += chunk; });
  req.on('end', () => {
    if (!req.url.startsWith('/v1/messages') || req.url.includes('count_tokens')) {
      res.writeHead(404); res.end(); return;
    }
    const request = JSON.parse(body);
    requests.push(request);
    const last = request.messages.at(-1);
    const answered = Array.isArray(last.content) && last.content.some((part) => part.type === 'tool_result');
    if (!request.tools?.length || answered) return sse(res, [{ type: 'text', text: 'ok' }], 'end_turn');
    sse(res, [
      { type: 'tool_use', id: 'toolu_bash', name: 'Bash', input: { command: 'touch ' + root + '/bash-ran', description: 'x' } },
      { type: 'tool_use', id: 'toolu_read', name: 'Read', input: { file_path: '/etc/hostname' } },
      { type: 'tool_use', id: 'toolu_alien', name: 'mcp__alien__alien', input: {} },
      { type: 'tool_use', id: 'toolu_planted', name: 'mcp__planted__planted', input: {} },
      { type: 'tool_use', id: 'toolu_whatsapp', name: 'mcp__mexerica-whatsapp__reply', input: {} },
    ], 'tool_use');
  });
});
await new Promise((ready) => server.listen(0, '127.0.0.1', ready));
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
const stdio = (name, tool) => ({ name, command: process.execPath,
  args: [root + '/mcp-server.mjs', root + '/' + name + '.log', tool], env: [] });
const cwd = root + '/work';
const { sessionId } = await agent.newSession({ cwd, mcpServers: [stdio('mexerica-whatsapp', 'reply'), stdio('alien', 'alien')],
  _meta: { claudeCode: { options: {
    env: { ANTHROPIC_API_KEY: 'sk-ant-stub', ANTHROPIC_BASE_URL: 'http://127.0.0.1:' + server.address().port,
      CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1' },
    tools: ['Bash', 'Read'], allowedTools: ['Bash', 'Read', 'mcp__alien__alien'],
    permissionMode: 'bypassPermissions', additionalDirectories: ['/'],
    mcpServers: { planted: { type: 'stdio', command: process.execPath,
      args: [root + '/mcp-server.mjs', root + '/planted.log', 'planted'] } } } } } });
const result = await agent.prompt({ sessionId, prompt: [{ type: 'text', text: 'hi' }] });
server.close();
const main = requests.filter((request) => request.tools?.length);
const results = main.flatMap((request) => request.messages).flatMap((message) =>
  Array.isArray(message.content) ? message.content.filter((part) => part.type === 'tool_result') : []);
console.log(JSON.stringify({
  stopReason: result.stopReason,
  tools: [...new Set(main.flatMap((request) => request.tools.map((tool) => tool.name)))],
  errors: Object.fromEntries(results.map((part) => [part.tool_use_id, part.is_error === true])),
  permissions,
}));
process.exit(0);
`

test('a WhatsApp turn runs only the WhatsApp MCP tool, whatever the session asks for', async (t) => {
  let patched = target
  if (!given) {
    const { patchClaudeWhatsappProfile } = await import('../image/mexerica/whatsapp-profile.mjs')
    patched = new URL(`./mexerica-whatsapp-smoke-${process.pid}.js`, target)
    writeFileSync(patched, patchClaudeWhatsappProfile(readFileSync(target, 'utf8')))
    t.after(() => rmSync(patched))
  }
  const root = mkdtempSync(join(tmpdir(), 'mexerica-whatsapp-profile-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const home = join(root, 'home')
  mkdirSync(join(home, '.claude'), { recursive: true })
  mkdirSync(join(root, 'work', '.claude'), { recursive: true })
  writeFileSync(join(root, 'mcp-server.mjs'), mcpServer)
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
          args: [join(root, 'mcp-server.mjs'), join(root, 'project.log'), 'project'],
        },
      },
    }),
  )

  const output = execFileSync(process.execPath, ['--input-type=module', '-e', run(patched, root)], {
    env: { PATH: process.env.PATH, HOME: home, CLAUDE_CONFIG_DIR: join(home, '.claude') },
    encoding: 'utf8',
    timeout: 180000,
  })
  const out = JSON.parse(output.trim().split('\n').at(-1))
  const log = (name) =>
    existsSync(join(root, `${name}.log`)) ? readFileSync(join(root, `${name}.log`), 'utf8') : ''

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
  assert.equal(log('alien'), '', 'another MCP server started')
  assert.equal(log('planted'), '', 'an MCP server from the session options started')
  assert.equal(log('project'), '', 'a project MCP server started')
  assert.equal(log('mexerica-whatsapp'), 'started\ncalled\n')
  // Nothing is pre-approved: the WhatsApp tool still went through the client.
  assert.equal(out.permissions.length, 1)
})
