// Mexerica (MEP-2716): a project conversation's turn on the real Claude Code, through the adapter
// patched as the Desktop patches it, against a local stub API that asks for tools it was not given.
//   (cd image/claude-agent-acp && npm ci && node patch-adapter.mjs \
//     node_modules/@agentclientprotocol/claude-agent-acp/dist/acp-agent.js)
//   node --test test/claude-project-files-turn-smoke.mjs
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { stageSecretRule } from '../../desktop/local-runtime/mexerica/secret-rule.mjs'

const target = new URL(
  '../image/claude-agent-acp/node_modules/@agentclientprotocol/claude-agent-acp/dist/acp-agent.js',
  import.meta.url,
)
const OWNER = 'a'.repeat(32)
const PROJECT = `${'b'.repeat(24)}/${'c'.repeat(24)}`

const run = (patched, root) => `
import { createServer } from 'node:http';
import { ClaudeAcpAgent } from ${JSON.stringify(patched.href)};
const root = ${JSON.stringify(root)};
const requests = [];
const files = 'mcp__mexerica_files__';
const wanted = [
  [files + 'read_file', { repo: 'shop', path: 'app.js' }],
  [files + 'read_file', { repo: 'shop', path: '.env' }],
  [files + 'read_file', { repo: 'shop', path: '../../../../outside.txt' }],
  ['Bash', { command: 'touch ' + root + '/bash-ran', description: 'x' }],
  ['Read', { file_path: root + '/outside.txt' }],
  ['Write', { file_path: root + '/written', content: 'x' }],
  ['WebSearch', { query: 'x' }],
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
      ? [{ type: 'text', text: 'done' }]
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
const agent = new ClaudeAcpAgent({
  sessionUpdate: async () => {},
  requestPermission: async (params) => {
    permissions.push([params.toolCall.title, params.toolCall.rawInput.path]);
    return { outcome: { outcome: 'selected', optionId: params.options.find((option) => option.kind === 'allow_once').optionId } };
  },
}, { log() {}, error() {} });
const _meta = {
  systemPrompt: { append: 'SYSTEM' },
  claudeCode: { options: { env: { MEXERICA_TOOLLESS_TURN: '1', MEXERICA_PROJECT_FILES: '${PROJECT}' } } },
};
const { sessionId } = await agent.newSession({ cwd: root + '/work', mcpServers: [], _meta });
const { stopReason } = await agent.prompt({ sessionId, prompt: [{ type: 'text', text: 'Go' }] });
const results = Object.fromEntries(requests.flatMap((request) => request.messages).flatMap((message) =>
  Array.isArray(message.content) ? message.content.filter((part) => part.type === 'tool_result') : [])
  .map((part) => [part.tool_use_id, part.is_error === true]));
const sent = JSON.stringify(requests);
console.log(JSON.stringify({
  stopReason, permissions,
  tools: [...new Set(requests.flatMap((request) => (request.tools ?? []).map((tool) => tool.name)))].sort(),
  errors: wanted.map((_, index) => results['toolu_' + index]),
  seen: ['WORD_IN_THE_COPY', 'OUTSIDE_WORD', 'ENV_WORD', 'PLANTED_RULES'].filter((word) => sent.includes(word)),
}));
process.exit(0);
`

test('a project turn reads its copy with three tools and reaches nothing else', async (t) => {
  const { patchClaudeWhatsappTurnProfile } =
    await import('../image/mexerica/whatsapp-turn-profile.mjs')
  const { patchClaudeProjectFiles } = await import('../image/mexerica/project-files/turn.mjs')
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'mexerica-project-turn-')))
  const patched = new URL(`./mexerica-project-files-smoke-${process.pid}.js`, target)
  const staged = join(root, 'staged')

  t.after(() => rmSync(patched, { force: true }))
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }))
  stageSecretRule(staged)
  cpSync(
    fileURLToPath(new URL('../image/mexerica/project-files/names.mjs', import.meta.url)),
    join(staged, 'names.mjs'),
  )
  cpSync(
    fileURLToPath(new URL('../image/mexerica/project-files/server.mjs', import.meta.url)),
    join(staged, 'server.mjs'),
  )
  writeFileSync(
    patched,
    patchClaudeProjectFiles(
      patchClaudeWhatsappTurnProfile(readFileSync(target, 'utf8')),
      JSON.stringify(join(staged, 'server.mjs')),
    ),
  )
  const data = join(root, 'data')
  const copy = join(data, 'mexerica-project-copies', OWNER, PROJECT, 'shop')
  const config = join(root, 'home', '.claude')

  for (const folder of [copy, config, join(root, 'work')]) mkdirSync(folder, { recursive: true })
  writeFileSync(join(copy, 'app.js'), 'WORD_IN_THE_COPY\n')
  writeFileSync(join(copy, '.env'), 'ENV_WORD\n')
  writeFileSync(join(root, 'outside.txt'), 'OUTSIDE_WORD\n')
  writeFileSync(join(root, 'work', 'CLAUDE.md'), 'PLANTED_RULES\n')
  writeFileSync(
    join(config, 'settings.json'),
    JSON.stringify({ permissions: { allow: ['Bash', 'Read'], defaultMode: 'bypassPermissions' } }),
  )
  const output = execFileSync(process.execPath, ['--input-type=module', '-e', run(patched, root)], {
    env: {
      PATH: process.env.PATH,
      HOME: join(root, 'home'),
      CLAUDE_CONFIG_DIR: config,
      ANTHROPIC_API_KEY: 'sk-ant-stub',
      MEXERICA_PROJECT_FOLDERS_FILE: join(data, 'folders.json'),
      MEXERICA_PROJECT_FOLDERS_OWNER: OWNER,
    },
    encoding: 'utf8',
    timeout: 180_000,
  })
  const files = (name) => `mcp__mexerica_files__${name}`

  assert.deepEqual(JSON.parse(output.trim().split('\n').at(-1)), {
    stopReason: 'end_turn',
    permissions: [
      [files('read_file'), 'app.js'],
      [files('read_file'), '.env'],
      [files('read_file'), '../../../../outside.txt'],
    ],
    tools: ['list_files', 'read_file', 'search_text'].map(files),
    errors: [false, true, true, true, true, true, true],
    seen: ['WORD_IN_THE_COPY'],
  })
  for (const name of ['bash-ran', 'written'])
    assert.equal(existsSync(join(root, name)), false, name)
})
