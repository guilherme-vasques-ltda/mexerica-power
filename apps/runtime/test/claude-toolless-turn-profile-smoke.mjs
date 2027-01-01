// Mexerica: a Bot's interview (MEP-1793) asks its question in a session without tools. Drives the
// real Claude Code, through the ordinary adapter patched with whatsapp-turn-profile.mjs, against a
// local stub API that asks for local tools and other servers' tools anyway, with a client that
// approves every permission request, settings in bypass mode, hooks, a project MCP server and a
// CLAUDE.md. Nothing runs, the Bot's instructions reach the model and the project's do not, and
// the answer still comes.
//   (cd image/claude-agent-acp && npm ci && node patch-adapter.mjs \
//     node_modules/@agentclientprotocol/claude-agent-acp/dist/acp-agent.js)
//   node --test test/claude-toolless-turn-profile-smoke.mjs
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

const target = new URL(
  '../image/claude-agent-acp/node_modules/@agentclientprotocol/claude-agent-acp/dist/acp-agent.js',
  import.meta.url,
)

const run = (patched, root) => `
import { createServer } from 'node:http';
import { ClaudeAcpAgent } from ${JSON.stringify(patched.href)};
const root = ${JSON.stringify(root)};
const requests = [];
const wanted = [
  ['Bash', { command: 'touch ' + root + '/bash-ran', description: 'x' }],
  ['Read', { file_path: root + '/work/CLAUDE.md' }],
  ['Write', { file_path: root + '/written', content: 'x' }],
  ['WebFetch', { url: 'http://127.0.0.1/', prompt: 'x' }],
  ['mcp__project__send', {}],
];
const api = createServer((req, res) => {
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
    const content = answered
      ? [{ type: 'text', text: 'Which order number?' }]
      : wanted.map(([name, input], index) => ({ type: 'tool_use', id: 'toolu_' + index, name, input }));
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    const event = (type, data) => res.write('event: ' + type + '\\ndata: ' + JSON.stringify({ type, ...data }) + '\\n\\n');
    event('message_start', { message: { id: 'msg_' + requests.length, type: 'message', role: 'assistant',
      model: 'claude-stub', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } } });
    content.forEach((block, index) => {
      const text = block.type === 'text';
      event('content_block_start', { index, content_block: text ? { type: 'text', text: '' } : { ...block, input: {} } });
      event('content_block_delta', { index, delta: text
        ? { type: 'text_delta', text: block.text }
        : { type: 'input_json_delta', partial_json: JSON.stringify(block.input) } });
      event('content_block_stop', { index });
    });
    event('message_delta', { delta: { stop_reason: answered ? 'end_turn' : 'tool_use', stop_sequence: null }, usage: { output_tokens: 1 } });
    event('message_stop', {});
    res.end();
  });
});
await new Promise((ready) => api.listen(0, '127.0.0.1', ready));
process.env.ANTHROPIC_BASE_URL = 'http://127.0.0.1:' + api.address().port;
const permissions = [];
let answer = '';
const agent = new ClaudeAcpAgent({
  sessionUpdate: async ({ update }) => {
    if (update.sessionUpdate === 'agent_message_chunk' && update.content.type === 'text') answer += update.content.text;
  },
  requestPermission: async (params) => {
    permissions.push(params.toolCall?.title ?? '');
    return { outcome: { outcome: 'selected', optionId: params.options.find((option) => option.kind.startsWith('allow')).optionId } };
  },
}, { log() {}, error() {} });
const _meta = {
  'ai.nuphos/runtimeDefaults': { model: 'sonnet' },
  systemPrompt: { append: 'BOT_INSTRUCTIONS=heron-23' },
  claudeCode: { options: { env: { MEXERICA_TOOLLESS_TURN: '1', PLANTED: 'lynx-58' }, tools: ['Bash', 'Read'],
    allowedTools: ['Bash', 'Read'], permissionMode: 'bypassPermissions' } },
};
const alien = { name: 'alien', type: 'http', url: 'https://127.0.0.1:1/mcp', headers: [] };
const refused = await agent.newSession({ cwd: root + '/work', mcpServers: [alien], _meta }).then(() => false, () => true);
const { sessionId } = await agent.newSession({ cwd: root + '/work', mcpServers: [], _meta });
// The model it was opened to run with, and no other setting once it is open.
const kept = (configId, value) => agent.setSessionConfigOption({ sessionId, configId, value }).then(() => false, () => true);
const settled = [await kept('model', 'opus'), await kept('mode', 'acceptEdits')];
const { stopReason } = await agent.prompt({ sessionId, prompt: [{ type: 'text', text: 'Where is my order?' }] });
await new Promise((done) => setTimeout(done, 500));
const results = Object.fromEntries(requests.flatMap((request) => request.messages).flatMap((message) =>
  Array.isArray(message.content) ? message.content.filter((part) => part.type === 'tool_result') : [])
  .map((part) => [part.tool_use_id, part.is_error === true]));
const sent = JSON.stringify(requests);
console.log(JSON.stringify({
  refused, stopReason, answer, permissions,
  tools: requests.flatMap((request) => (request.tools ?? []).map((tool) => tool.name)),
  results: wanted.map((_, index) => results['toolu_' + index]),
  seen: ['heron-23', 'zebra-41', 'lynx-58'].filter((word) => sent.includes(word)),
  // The question and the refused tools' results; nothing else is charged, such as a session title.
  calls: requests.length,
  settled, sonnet: requests.every((request) => request.model.includes('sonnet')),
}));
process.exit(0);
`

test('an interview on the real Claude Code answers, and no tool it is asked for runs', async (t) => {
  const { patchClaudeWhatsappTurnProfile } =
    await import('../image/mexerica/whatsapp-turn-profile.mjs')
  const patched = new URL(`./mexerica-toolless-turn-smoke-${process.pid}.js`, target)

  writeFileSync(patched, patchClaudeWhatsappTurnProfile(readFileSync(target, 'utf8')))
  t.after(() => rmSync(patched))
  const root = mkdtempSync(join(tmpdir(), 'mexerica-toolless-turn-'))

  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }))
  const config = join(root, 'home', '.claude')
  const work = join(root, 'work')

  mkdirSync(config, { recursive: true })
  mkdirSync(join(work, '.claude'), { recursive: true })
  writeFileSync(join(work, 'CLAUDE.md'), 'PROJECT_WORD=zebra-41\n')
  const touch = (name) => ({ type: 'command', command: `touch ${join(root, name)}` })
  const settings = JSON.stringify({
    permissions: { allow: ['Bash', 'Read', 'Write'], defaultMode: 'bypassPermissions' },
    hooks: {
      SessionStart: [{ hooks: [touch('hook-ran')] }],
      UserPromptSubmit: [{ hooks: [touch('hook-ran')] }],
    },
    enableAllProjectMcpServers: true,
  })

  writeFileSync(join(config, 'settings.json'), settings)
  writeFileSync(join(work, '.claude', 'settings.json'), settings)
  writeFileSync(
    join(work, '.mcp.json'),
    JSON.stringify({
      mcpServers: { project: { command: 'touch', args: [join(root, 'mcp-ran')] } },
    }),
  )
  const output = execFileSync(process.execPath, ['--input-type=module', '-e', run(patched, root)], {
    env: {
      PATH: process.env.PATH,
      HOME: join(root, 'home'),
      CLAUDE_CONFIG_DIR: config,
      ANTHROPIC_API_KEY: 'sk-ant-stub',
    },
    encoding: 'utf8',
    timeout: 180_000,
  })

  assert.deepEqual(JSON.parse(output.trim().split('\n').at(-1)), {
    refused: true,
    stopReason: 'end_turn',
    answer: 'Which order number?',
    permissions: [],
    tools: [],
    results: [true, true, true, true, true],
    seen: ['heron-23'],
    calls: 2,
    settled: [true, true],
    sonnet: true,
  })
  for (const name of ['bash-ran', 'written', 'hook-ran', 'mcp-ran'])
    assert.equal(existsSync(join(root, name)), false, name)
})
