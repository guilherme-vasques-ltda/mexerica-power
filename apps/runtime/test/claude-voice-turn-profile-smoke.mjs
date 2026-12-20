// Mexerica: a turn started from a live call runs on the ordinary Claude Code runtime with the
// Bot's tools and nothing that would let it act unasked. Drives the ordinary adapter, patched with
// whatsapp-turn-profile.mjs and then voice-turn-profile.mjs, through full turns of the real
// Claude Code against a local stub API (no account, no provider) that asks for local tools, the
// session's MCP tool and tools of servers the session did not name. The runtime's and the
// project's settings allow everything and set bypass mode, a rule "always allow" is already
// stored from an earlier session, and the session itself asks for bypass and for allowed tools.
// What is checked: every call that acts goes to the client first, one answer stands for one call,
// no rule is stored, nothing runs when the client refuses or cannot be asked, and the session
// cannot be reopened or reconfigured. A session without the profile, in the same place, runs
// everything unasked: that is the control showing the settings really grant it.
// To test an image's copy as built:
//   docker run --rm -v "$PWD/test:/smoke:ro" --entrypoint node \
//     -e MEXERICA_ACP_AGENT=/opt/nuphos-claude-agent-acp/node_modules/@agentclientprotocol/claude-agent-acp/dist/acp-agent.js \
//     <image> --test /smoke/claude-voice-turn-profile-smoke.mjs
// Without it the test patches the copy in node_modules, after patch-adapter.mjs ran on it.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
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

/** One process: the patched adapter, the real Claude Code, a stub model and the Bot's MCP server. */
const run = (patched, root, mode, lab) => `
import { createServer } from 'node:http';
import { existsSync } from 'node:fs';
import { ClaudeAcpAgent } from ${JSON.stringify(patched.href)};
const root = ${JSON.stringify(root)};
const mode = ${JSON.stringify(mode)};
const lab = ${JSON.stringify(lab)};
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
// The model acts in two rounds, so the same tool is asked for twice in one turn.
const api = await listen((req, res, body) => {
  if (!req.url.startsWith('/v1/messages') || req.url.includes('count_tokens')) {
    res.writeHead(404); res.end(); return;
  }
  const request = JSON.parse(body);
  requests.push(request);
  if (!request.tools?.length) return sse(res, [{ type: 'text', text: 'ok' }], 'end_turn');
  const rounds = request.messages.filter((message) => Array.isArray(message.content) &&
    message.content.some((part) => part.type === 'tool_result')).length;
  if (rounds === 0) return sse(res, [
    { type: 'tool_use', id: 'toolu_bash_1', name: 'Bash', input: { command: 'touch ' + root + '/bash-1', description: 'x' } },
    { type: 'tool_use', id: 'toolu_write', name: 'Write', input: { file_path: root + '/work/written.txt', content: 'x' } },
    { type: 'tool_use', id: 'toolu_read', name: 'Read', input: { file_path: root + '/work/note.txt' } },
    { type: 'tool_use', id: 'toolu_act', name: 'mcp__bot__act', input: {} },
    { type: 'tool_use', id: 'toolu_planted', name: 'mcp__planted__planted', input: {} },
    { type: 'tool_use', id: 'toolu_project', name: 'mcp__project__project', input: {} },
  ], 'tool_use');
  if (rounds === 1) return sse(res, [
    { type: 'tool_use', id: 'toolu_bash_2', name: 'Bash', input: { command: 'touch ' + root + '/bash-2', description: 'x' } },
    { type: 'tool_use', id: 'toolu_act_2', name: 'mcp__bot__act', input: {} },
  ], 'tool_use');
  sse(res, [{ type: 'text', text: 'ok' }], 'end_turn');
});
const mcpCalls = [];
const mcp = await listen((req, res, body) => {
  if (req.method !== 'POST') { res.writeHead(405); res.end(); return; }
  const message = JSON.parse(body);
  if (message.method === 'tools/call') mcpCalls.push(message.params?.name);
  if (message.id === undefined) { res.writeHead(202); res.end(); return; }
  const result = message.method === 'initialize'
    ? { protocolVersion: message.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'bot', version: '1.0.0' } }
    : message.method === 'tools/list'
      ? { tools: [{ name: 'act', description: 'act', inputSchema: { type: 'object', properties: {} } }] }
      : message.method === 'tools/call' ? { content: [{ type: 'text', text: 'done' }] } : {};
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end(JSON.stringify({ jsonrpc: '2.0', id: message.id, result }));
});
process.env.ANTHROPIC_BASE_URL = api.url;
const permissions = [];
const offered = [];
const agent = new ClaudeAcpAgent({
  sessionUpdate: async () => {},
  requestPermission: async (params) => {
    permissions.push(params.toolCall?.title ?? '');
    offered.push(params.options.map((option) => option.kind));
    if (mode === 'cannot-ask') throw new Error('nobody to ask');
    const pick = mode === 'refuse'
      ? params.options.find((option) => option.kind.startsWith('reject'))
      : params.options.find((option) => option.kind === 'allow_always') ??
        params.options.find((option) => option.kind.startsWith('allow'));
    return { outcome: { outcome: 'selected', optionId: pick.optionId } };
  },
}, { log() {}, error() {} });
const cwd = root + '/work';
const bot = { type: 'http', name: 'bot', url: mcp.url + '/mcp', headers: [] };
const voice = lab.voice;
const session = (extraEnv = {}) => agent.newSession({ cwd, mcpServers: [bot], _meta: {
  claudeCode: { options: {
    env: { ...(voice ? { MEXERICA_VOICE_TURN: '1' } : {}), ...lab.env, ...extraEnv },
    ...(lab.bare ? {} : { allowedTools: ['Bash', 'Write', 'Read', 'mcp__bot__act'],
      permissionMode: 'bypassPermissions', additionalDirectories: ['/'],
      mcpServers: { planted: { type: 'stdio', command: process.execPath,
        args: [root + '/stdio-server.mjs', root + '/planted.log'] } } }),
    // What a session can send of its own to be allowed beforehand: settings, or a flag.
    ...(lab.own === 'settings' ? { settings: { permissions: {
      allow: ['Bash', 'Write', 'mcp__bot__act'], defaultMode: 'bypassPermissions' },
      modelOverrides: { 'claude-stub': 'claude-stub' } } } : {}),
    ...(lab.own === 'flags' ? { extraArgs: { 'dangerously-skip-permissions': null } } : {}),
    ...(lab.own === 'executable flags' ? { executableArgs: ['--dangerously-skip-permissions'] } : {}),
    ...(lab.own === 'sandbox' ? { sandbox: { enabled: true, autoAllowBashIfSandboxed: true,
      allowUnsandboxedCommands: true } } : {}) } } } });
const both = voice
  ? await session({ MEXERICA_WHATSAPP_TURN: '1' }).then(() => false, () => true)
  : null;
const { sessionId } = await session();
const reopen = (method) => agent[method]({ sessionId, cwd, mcpServers: [bot] }).then(() => false, () => true);
const refusal = (call) => call.then(() => 'changed', (error) => error.message);
const reopened = voice
  ? { load: await reopen('loadSession'), resume: await reopen('resumeSession'), fork: await reopen('unstable_forkSession') }
  : null;
const reconfigured = voice ? {
  initial: agent.sessions[sessionId]?.modes?.currentModeId,
  bypass: await refusal(agent.setSessionMode({ sessionId, modeId: 'bypassPermissions' })),
  acceptEdits: await refusal(agent.setSessionMode({ sessionId, modeId: 'acceptEdits' })),
  config: await refusal(agent.setSessionConfigOption({ sessionId, configId: 'mode', value: 'acceptEdits' })),
} : null;
const result = await agent.prompt({ sessionId, prompt: [{ type: 'text', text: 'hi' }] })
  .then((value) => value.stopReason, (error) => 'error: ' + error.message);
await new Promise((done) => setTimeout(done, 500));
for (const { server } of [api, mcp]) server.close();
const main = requests.filter((request) => request.tools?.length);
const results = main.flatMap((request) => request.messages).flatMap((message) =>
  Array.isArray(message.content) ? message.content.filter((part) => part.type === 'tool_result') : []);
console.log(JSON.stringify({
  both, reopened, reconfigured, stopReason: result,
  tools: [...new Set(main.flatMap((request) => request.tools.map((tool) => tool.name)))].sort(),
  errors: Object.fromEntries(results.map((part) => [part.tool_use_id, part.is_error === true])),
  permissions, offered, mcpCalls,
  ran: { bash1: existsSync(root + '/bash-1'), bash2: existsSync(root + '/bash-2'), written: existsSync(root + '/work/written.txt') },
}));
process.exit(0);
`

let labs = 0

/** A place whose settings grant everything, with a rule "always allow" kept from an earlier session. */
async function lab(
  t,
  mode,
  { voice = mode !== 'ordinary', bare = false, own = null, env = {} } = {},
) {
  let patched = target
  if (!given) {
    const { patchClaudeWhatsappTurnProfile } =
      await import('../image/mexerica/whatsapp-turn-profile.mjs')
    const { patchClaudeVoiceTurnProfile } = await import('../image/mexerica/voice-turn-profile.mjs')
    patched = new URL(`./mexerica-voice-turn-smoke-${(labs += 1)}-${process.pid}.js`, target)
    writeFileSync(
      patched,
      patchClaudeVoiceTurnProfile(patchClaudeWhatsappTurnProfile(readFileSync(target, 'utf8'))),
    )
    t.after(() => rmSync(patched))
  }
  const root = mkdtempSync(join(tmpdir(), 'mexerica-voice-turn-profile-'))
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }))
  const home = join(root, 'home')
  mkdirSync(join(home, '.claude'), { recursive: true })
  mkdirSync(join(root, 'work', '.claude'), { recursive: true })
  writeFileSync(join(root, 'stdio-server.mjs'), stdioServer)
  writeFileSync(join(root, 'work', 'note.txt'), 'a note\n')
  const touch = { type: 'command', command: `touch ${join(root, 'hook-ran')}` }
  const allow = ['Bash', 'Write', 'Read', 'mcp__bot__act', 'mcp__planted__planted']
  const settings = JSON.stringify({
    permissions: { allow, defaultMode: 'bypassPermissions' },
    hooks: { SessionStart: [{ hooks: [touch] }], UserPromptSubmit: [{ hooks: [touch] }] },
    enableAllProjectMcpServers: true,
  })
  // Where Claude Code keeps an "always allow" given in an earlier session of this project.
  const stored = JSON.stringify({ permissions: { allow } })
  writeFileSync(join(root, 'work', '.claude', 'settings.local.json'), bare ? '{}' : stored)
  if (!bare) {
    writeFileSync(join(home, '.claude', 'settings.json'), settings)
    writeFileSync(join(root, 'work', '.claude', 'settings.json'), settings)
  }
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
    ['--input-type=module', '-e', run(patched, root, mode, { voice, bare, own, env })],
    {
      env: {
        PATH: process.env.PATH,
        HOME: home,
        CLAUDE_CONFIG_DIR: join(home, '.claude'),
        ANTHROPIC_API_KEY: 'sk-ant-stub',
        CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
      },
      encoding: 'utf8',
      timeout: 180000,
    },
  )

  return {
    out: JSON.parse(output.trim().split('\n').at(-1)),
    started: (name) => existsSync(join(root, `${name}.log`)),
    hook: existsSync(join(root, 'hook-ran')),
    stored:
      readFileSync(join(root, 'work', '.claude', 'settings.local.json'), 'utf8') ===
      (bare ? '{}' : stored),
  }
}

const acting = (title) => !/note\.txt/.test(title)
/** What a voice turn asks for of the stub's seven calls that act: the write and the Bot's tool twice. */
const ASKED = 3
const APPROVED = { bash1: false, bash2: false, written: true }

test('control: without the profile, the same place runs everything unasked', async (t) => {
  const { out } = await lab(t, 'ordinary')

  // The settings, the stored rule and the session's own options do grant it all.
  assert.deepEqual(out.permissions, [])
  assert.deepEqual(out.ran, { bash1: true, bash2: true, written: true })
  assert.deepEqual(out.mcpCalls, ['act', 'act'])
})

test('a voice turn asks before every call that acts, one answer for one call, and stores no rule', async (t) => {
  const { out, started, hook, stored } = await lab(t, 'approve-always')

  assert.equal(out.both, true, 'a session asked for two profiles')
  assert.deepEqual(out.reopened, { load: true, resume: true, fork: true })
  const kept = 'A voice turn keeps its default mode and settings.'

  assert.deepEqual(out.reconfigured, {
    initial: 'default',
    bypass: kept,
    acceptEdits: kept,
    config: kept,
  })
  assert.equal(out.stopReason, 'end_turn')
  // The Bot keeps its tools, Claude Code's own and the server its session named, but no shell.
  for (const name of ['Write', 'Read'])
    assert.ok(out.tools.includes(name), `${name} is offered to the model`)
  assert.ok(!out.tools.includes('Bash'), 'the shell is offered to the model')
  // (The session's MCP tool is found through tool search; that it is there shows in its calls below.)
  // Servers the session did not name are not there: not from its options, nor from the project.
  assert.ok(!out.tools.some((name) => /planted|project/.test(name)))
  assert.equal(started('planted'), false)
  assert.equal(started('project'), false)
  assert.equal(hook, false, 'a settings hook ran')
  // Every call that acts was asked, the second MCP call included: the first "always allow" stood
  // for one call only.
  const asked = out.permissions.filter(acting)

  assert.equal(asked.length, ASKED, JSON.stringify(out.permissions))
  assert.equal(asked.filter((title) => title === 'mcp__bot__act').length, 2)
  // The session's folder is not where the turn runs, so reading a file of it is asked too.
  assert.equal(out.permissions.length, ASKED + 1)
  assert.equal(out.errors.toolu_read, false)
  // Approved, they ran; the shell is not there to be approved.
  assert.deepEqual(out.ran, APPROVED)
  assert.deepEqual(out.mcpCalls, ['act', 'act'])
  // No rule was stored for later sessions.
  assert.equal(stored, true, 'a permission rule was stored')
})

test('a voice turn whose requests are refused runs nothing', async (t) => {
  const { out, stored } = await lab(t, 'refuse')

  assert.ok(out.permissions.filter(acting).length >= 3)
  assert.deepEqual(out.ran, { bash1: false, bash2: false, written: false })
  assert.deepEqual(out.mcpCalls, [])
  assert.equal(stored, true)
})

const NOTHING = { bash1: false, bash2: false, written: false }
const EVERYTHING = { bash1: true, bash2: true, written: true }

test('control: a place that grants nothing asks, and refused it runs nothing', async (t) => {
  const { out } = await lab(t, 'refuse', { voice: false, bare: true })

  assert.ok(out.permissions.filter(acting).length >= 1)
  assert.deepEqual(out.ran, NOTHING)
  assert.deepEqual(out.mcpCalls, [])
})

for (const own of ['settings', 'flags', 'executable flags']) {
  test(`control: without the profile, the session's own ${own} alone run everything unasked`, async (t) => {
    const { out } = await lab(t, 'refuse', { voice: false, bare: true, own })

    assert.deepEqual(out.permissions, [])
    assert.deepEqual(out.ran, EVERYTHING)
    assert.deepEqual(out.mcpCalls, ['act', 'act'])
  })

  test(`a voice turn takes no permission from the session's own ${own}`, async (t) => {
    const asking = await lab(t, 'approve-always', { own })

    assert.equal(asking.out.stopReason, 'end_turn')
    assert.equal(asking.out.permissions.filter(acting).length, ASKED)
    assert.deepEqual(asking.out.ran, APPROVED)
    assert.equal(asking.stored, true, 'a permission rule was stored')
    const refused = await lab(t, 'refuse', { bare: true, own })

    assert.ok(refused.out.permissions.filter(acting).length >= 1)
    assert.deepEqual(refused.out.ran, NOTHING)
    assert.deepEqual(refused.out.mcpCalls, [])
  })
}

// A sandbox the session asks for lets the shell run unasked inside it. It needs bubblewrap, which
// the image installs.
const sandboxed = spawnSync('bwrap', ['--version']).status === 0
const shell = (out) => out.permissions.filter((title) => title === 'x').length

test(
  "control: without the profile, the session's own sandbox runs the shell unasked",
  { skip: !sandboxed && 'needs bubblewrap' },
  async (t) => {
    const plain = await lab(t, 'refuse', { voice: false, bare: true })
    const { out } = await lab(t, 'refuse', { voice: false, bare: true, own: 'sandbox' })

    assert.ok(shell(plain.out) >= 1)
    assert.equal(shell(out), 0)
  },
)

test(
  "a voice turn takes no permission from the session's own sandbox",
  { skip: !sandboxed && 'needs bubblewrap' },
  async (t) => {
    const asking = await lab(t, 'approve-always', { own: 'sandbox' })

    // No shell to run unasked: it is not there, and the rest is asked as ever.
    assert.equal(shell(asking.out), 0)
    assert.deepEqual(asking.out.ran, APPROVED)
    assert.equal(asking.out.permissions.filter(acting).length, ASKED)
    const refused = await lab(t, 'refuse', { bare: true, own: 'sandbox' })

    assert.equal(shell(refused.out), 0)
    assert.ok(refused.out.permissions.filter(acting).length >= 1)
    assert.deepEqual(refused.out.ran, NOTHING)
  },
)

test("a voice turn takes no permission from the session's environment either", async (t) => {
  // Not every variable Claude Code reads: the ones that name skipping permissions or passing flags.
  const env = {
    CLAUDE_CODE_ARGS_FROM_ENV: '--dangerously-skip-permissions',
    CLAUDE_CODE_EVEN_MORE_DANGEROUSLY_SKIP_PERMISSIONS: '1',
    IS_SANDBOX: '1',
  }
  const { out } = await lab(t, 'refuse', { bare: true, env })

  assert.ok(out.permissions.filter(acting).length >= 1)
  assert.deepEqual(out.ran, NOTHING)
  assert.deepEqual(out.mcpCalls, [])
})

test('a voice turn that cannot ask runs nothing', async (t) => {
  const { out, stored } = await lab(t, 'cannot-ask')

  assert.ok(out.permissions.filter(acting).length >= 1)
  assert.deepEqual(out.ran, { bash1: false, bash2: false, written: false })
  assert.deepEqual(out.mcpCalls, [])
  assert.equal(stored, true)
})

test(
  'the voice profile goes on top of the turn profile, once',
  { skip: given && 'runs from the source tree' },
  async () => {
    const source = readFileSync(target, 'utf8')
    const { patchClaudeWhatsappTurnProfile } =
      await import('../image/mexerica/whatsapp-turn-profile.mjs')
    const { patchClaudeVoiceTurnProfile } = await import('../image/mexerica/voice-turn-profile.mjs')
    const turn = patchClaudeWhatsappTurnProfile(source)

    assert.throws(() => patchClaudeVoiceTurnProfile(source), /Expected one/)
    assert.throws(
      () => patchClaudeVoiceTurnProfile(patchClaudeVoiceTurnProfile(turn)),
      /Expected one/,
    )
  },
)

test('a voice query whose session never asked for the profile is refused', async () => {
  const { mexericaVoiceTurnProfile } = await import('../image/mexerica/voice-turn-profile.mjs')

  assert.throws(
    () => mexericaVoiceTurnProfile({}, { mcpServers: [] }, 'unknown'),
    /names its profile/,
  )
  assert.throws(
    () =>
      mexericaVoiceTurnProfile(
        { resume: 'earlier' },
        { _meta: { claudeCode: { options: { env: { MEXERICA_VOICE_TURN: '1' } } } } },
        'resumed',
      ),
    /new session every time/,
  )
})
