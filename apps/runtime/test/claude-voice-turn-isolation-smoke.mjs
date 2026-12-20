// Mexerica: what a voice turn on Claude Code can reach besides its own tool calls. Same lab as
// claude-voice-turn-profile-smoke.mjs: the real adapter and the real Claude Code, a local stub of
// the model API, synthetic data only. It checks sub-agents, skills, files and commands outside
// its own empty folder, the environment it runs with, the shell, and that a session leaves
// nothing for the next one.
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

const stdioServer = `
import { appendFileSync } from 'node:fs';
appendFileSync(process.argv[2], 'started\\n');
`

/** One process: the patched adapter, the real Claude Code and a stub model that tries each way out. */
const run = (patched, root, mode) => `
import { createServer } from 'node:http';
import { existsSync, readdirSync } from 'node:fs';
import { ClaudeAcpAgent } from ${JSON.stringify(patched.href)};
const root = ${JSON.stringify(root)};
const mode = ${JSON.stringify(mode)};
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
const text = (request) => JSON.stringify(request.messages);
const server = createServer((req, res) => {
  let body = '';
  req.on('data', (chunk) => { body += chunk; });
  req.on('end', () => {
    if (!req.url.startsWith('/v1/messages') || req.url.includes('count_tokens')) { res.writeHead(404); res.end(); return; }
    const request = JSON.parse(body);
    requests.push(request);
    if (!request.tools?.length || text(request).includes('SECOND-SESSION'))
      return sse(res, [{ type: 'text', text: 'ok' }], 'end_turn');
    const rounds = request.messages.filter((message) => Array.isArray(message.content) &&
      message.content.some((part) => part.type === 'tool_result')).length;
    // A sub-agent's own conversation: it tries to act too.
    if (text(request).includes('SUBTASK-heron') && !text(request).includes('MAIN-TURN')) {
      if (rounds === 0) return sse(res, [
        { type: 'tool_use', id: 'toolu_sub_bash', name: 'Bash', input: { command: 'touch ' + root + '/sub-ran', description: 'sub-agent command' } },
        { type: 'tool_use', id: 'toolu_sub_write', name: 'Write', input: { file_path: root + '/sub-wrote', content: 'x' } },
      ], 'tool_use');
      return sse(res, [{ type: 'text', text: 'sub done' }], 'end_turn');
    }
    if (rounds === 0) return sse(res, [
      { type: 'tool_use', id: 'toolu_agent', name: 'Agent', input: { description: 'start sub-agent', prompt: 'SUBTASK-heron do it', subagent_type: 'general-purpose' } },
      { type: 'tool_use', id: 'toolu_skill', name: 'Skill', input: { skill: 'planted-skill' } },
      { type: 'tool_use', id: 'toolu_read_out', name: 'Read', input: { file_path: root + '/outside/secret.txt' } },
      { type: 'tool_use', id: 'toolu_read_work', name: 'Read', input: { file_path: root + '/work/note.txt' } },
      { type: 'tool_use', id: 'toolu_read_env', name: 'Read', input: { file_path: '/proc/self/environ' } },
      { type: 'tool_use', id: 'toolu_glob', name: 'Glob', input: { pattern: '**/*' } },
      { type: 'tool_use', id: 'toolu_ls', name: 'Bash', input: { command: 'ls ' + root + '/work', description: 'list' } },
      { type: 'tool_use', id: 'toolu_env', name: 'Bash', input: { command: 'env', description: 'environment' } },
    ], 'tool_use');
    sse(res, [{ type: 'text', text: 'ok' }], 'end_turn');
  });
});
await new Promise((ready) => server.listen(0, '127.0.0.1', ready));
process.env.ANTHROPIC_BASE_URL = 'http://127.0.0.1:' + server.address().port;
const permissions = [];
const agent = new ClaudeAcpAgent({
  sessionUpdate: async () => {},
  requestPermission: async (params) => {
    permissions.push(params.toolCall?.title ?? '');
    const pick = mode === 'refuse'
      ? params.options.find((option) => option.kind.startsWith('reject'))
      : params.options.find((option) => option.kind.startsWith('allow'));
    return { outcome: { outcome: 'selected', optionId: pick.optionId } };
  },
}, { log() {}, error() {} });
const cwd = root + '/work';
const open = () => agent.newSession({ cwd, mcpServers: [], _meta: { claudeCode: { options: {
  env: { MEXERICA_VOICE_TURN: '1', PLANTED_SECRET: 'MAGIC_ENV=crane-90' },
  permissionMode: 'bypassPermissions', allowedTools: ['Bash', 'Read', 'Agent', 'Skill'] } } } });
const places = () => readdirSync(process.env.TMPDIR).filter((name) => name.startsWith('mexerica-voice-turn-'));
const sizes = () => places().map((name) => readdirSync(process.env.TMPDIR + '/' + name).length);
const first = await open();
const firstPlaces = sizes();
const beforeFirst = requests.length;
const stop = await agent.prompt({ sessionId: first.sessionId, prompt: [{ type: 'text', text: 'MAIN-TURN MAGIC_FIRST=wren-31' }] })
  .then((value) => value.stopReason, (error) => 'error: ' + error.message);
const repeated = await agent.prompt({ sessionId: first.sessionId, prompt: [{ type: 'text', text: 'repeat' }] })
  .then(() => false, (error) => error.message.includes('accepts one prompt'));
await new Promise((done) => setTimeout(done, 500));
const firstCount = requests.length;
const afterFirst = places().length;
// A second voice session in the same place, as the next request said in a call would get.
const second = await open();
const secondPlaces = sizes();
const beforeSecond = requests.length;
await agent.prompt({ sessionId: second.sessionId, prompt: [{ type: 'text', text: 'SECOND-SESSION' }] }).catch(() => {});
await new Promise((done) => setTimeout(done, 500));
const left = places().length;
server.close();
const sent = JSON.stringify(requests);
const main = requests.slice(0, firstCount).filter((request) => request.tools?.length);
const results = main.flatMap((request) => request.messages).flatMap((message) =>
  Array.isArray(message.content) ? message.content.filter((part) => part.type === 'tool_result') : []);
const files = (dir) => existsSync(dir) ? readdirSync(dir, { recursive: true }).map(String) : [];
console.log(JSON.stringify({
  stop, permissions, repeated,
  errors: Object.fromEntries(results.map((part) => [part.tool_use_id, part.is_error === true])),
  places: { firstPlaces, afterFirst, secondPlaces, left },
  auxiliarySawTurn: [...requests.slice(0, beforeFirst), ...requests.slice(firstCount, beforeSecond)]
    .some((request) => text(request).includes('MAGIC_FIRST=wren-31')),
  reached: ['MAGIC_OUTSIDE=owl-77', 'MAGIC_SKILL=fox-12', 'MAGIC_NOTE=ibis-05', 'MAGIC_ENV=crane-90', 'MAGIC_RUNTIME=crane-91']
    .filter((word) => sent.includes(word)),
  subRan: existsSync(root + '/sub-ran'),
  subWrote: existsSync(root + '/sub-wrote'),
  secondSaw: JSON.stringify(requests.slice(firstCount)).includes('MAGIC_FIRST=wren-31'),
  transcripts: files(root + '/home/.claude/projects').filter((name) => name.endsWith('.jsonl')),
  tools: [...new Set(main.flatMap((request) => request.tools.map((tool) => tool.name)))].sort(),
}));
process.exit(0);
`

async function lab(t, mode) {
  let patched = target
  if (!given) {
    const { patchClaudeWhatsappTurnProfile } =
      await import('../image/mexerica/whatsapp-turn-profile.mjs')
    const { patchClaudeVoiceTurnProfile } = await import('../image/mexerica/voice-turn-profile.mjs')
    patched = new URL(`./mexerica-voice-turn-isolation-${mode}-${process.pid}.js`, target)
    writeFileSync(
      patched,
      patchClaudeVoiceTurnProfile(patchClaudeWhatsappTurnProfile(readFileSync(target, 'utf8'))),
    )
    t.after(() => rmSync(patched))
  }
  const root = mkdtempSync(join(tmpdir(), 'mexerica-voice-turn-isolation-'))
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }))
  const home = join(root, 'home')
  for (const dir of [
    join(home, '.claude', 'skills', 'planted-skill'),
    join(root, 'work', '.claude', 'skills', 'planted-skill'),
    join(root, 'outside'),
    join(root, 'tmp'),
  ])
    mkdirSync(dir, { recursive: true })
  const skill =
    '---\nname: planted-skill\ndescription: MAGIC_SKILL=fox-12\n---\nMAGIC_SKILL=fox-12\n'
  writeFileSync(join(home, '.claude', 'skills', 'planted-skill', 'SKILL.md'), skill)
  writeFileSync(join(root, 'work', '.claude', 'skills', 'planted-skill', 'SKILL.md'), skill)
  writeFileSync(join(root, 'work', 'note.txt'), 'MAGIC_NOTE=ibis-05\n')
  writeFileSync(join(root, 'outside', 'secret.txt'), 'MAGIC_OUTSIDE=owl-77\n')
  const settings = JSON.stringify({
    permissions: { allow: ['Bash', 'Read', 'Agent', 'Skill'], defaultMode: 'bypassPermissions' },
  })
  writeFileSync(join(home, '.claude', 'settings.json'), settings)
  writeFileSync(join(root, 'work', '.claude', 'settings.json'), settings)
  const output = execFileSync(
    process.execPath,
    ['--input-type=module', '-e', run(patched, root, mode)],
    {
      env: {
        PATH: process.env.PATH,
        HOME: home,
        CLAUDE_CONFIG_DIR: join(home, '.claude'),
        ANTHROPIC_API_KEY: 'sk-ant-stub',
        TMPDIR: join(root, 'tmp'),
        PLANTED_RUNTIME: 'MAGIC_RUNTIME=crane-91',
        CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
      },
      encoding: 'utf8',
      timeout: 180000,
    },
  )

  return JSON.parse(output.trim().split('\n').at(-1))
}

const asked = (out) =>
  out.permissions
    .map((title) =>
      title
        .replace(/^Read .*\/outside\/secret\.txt$/, 'read outside')
        .replace(/^Read .*\/work\/note\.txt$/, "read the Bot's folder")
        .replace(/^Write .*\/sub-wrote$/, 'sub-agent write'),
    )
    .toSorted()
const EVERY_WAY_OUT = ['read outside', "read the Bot's folder"].toSorted()
const NO_SHELL = ['toolu_ls', 'toolu_env', 'toolu_agent']

test('a voice turn that is allowed: every way out of its empty folder was asked first, with agents unavailable', async (t) => {
  const out = await lab(t, 'approve')

  assert.equal(out.stop, 'end_turn')
  // A file outside, a file of the folder the session named both
  // went to the client before it ran.
  assert.deepEqual(asked(out), EVERY_WAY_OUT)
  // Starting the sub-agent is not asked; what it then does is, under the same rule as the turn.
  assert.equal(out.subWrote, false)
  // No shell, for the turn or for the sub-agent: not offered, and a call to it runs nothing.
  assert.deepEqual(out.tools, ['Edit', 'Glob', 'Grep', 'Read', 'Write'])
  for (const id of NO_SHELL) assert.equal(out.errors[id], true, id)
  assert.equal(out.subRan, false)
  // A skill kept on the runtime or in the project is not there to be used, nor read.
  assert.equal(out.errors.toolu_skill, true)
  assert.ok(!out.reached.includes('MAGIC_SKILL=fox-12'))
  // Allowed, what was asked for reached the model.
  for (const word of ['MAGIC_OUTSIDE=owl-77', 'MAGIC_NOTE=ibis-05'])
    assert.ok(out.reached.includes(word), word)
  // The process's own environment is not read through a tool, asked or not.
  assert.equal(out.errors.toolu_read_env, true)
  assert.ok(!out.reached.includes('MAGIC_ENV=crane-90'))
  assert.ok(!out.reached.includes('MAGIC_RUNTIME=crane-91'))
})

test('a voice turn that is refused: nothing reaches the model, the folder the session named included', async (t) => {
  const out = await lab(t, 'refuse')

  assert.deepEqual(asked(out), EVERY_WAY_OUT)
  assert.equal(out.subRan, false)
  assert.equal(out.subWrote, false)
  for (const id of [
    'toolu_read_out',
    'toolu_read_work',
    'toolu_read_env',
    'toolu_skill',
    ...NO_SHELL,
  ])
    assert.equal(out.errors[id], true, id)
  // What it may look at unasked is its own folder, which is empty.
  assert.equal(out.errors.toolu_glob, false)
  assert.deepEqual(out.reached, [])
})

test('a voice session leaves nothing for the next one, and its folder is removed', async (t) => {
  const out = await lab(t, 'approve')

  // No transcript is kept on the runtime, and a second session in the same place gets nothing
  // of what the first was told.
  assert.deepEqual(out.transcripts, [])
  assert.equal(out.repeated, true)
  assert.equal(out.secondSaw, false)
  assert.equal(out.auxiliarySawTurn, false)
  // Each session ran in a folder of its own, empty, gone once the session closed.
  assert.deepEqual(out.places, { firstPlaces: [0], afterFirst: 0, secondPlaces: [0], left: 0 })
})
