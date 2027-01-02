#!/usr/bin/env node
// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The Nuphos layer for agents that ship their own ACP server (Grok Build, Google
// Antigravity, OpenCode, Hermes Agent, DeepSeek Harness, Cursor, CodeBuddy, MiniMax Code, and the custom agent a
// computer's owner names), and for Pi behind the pi-acp adapter. Claude Code and Codex get this layer by patching their Node adapters;
// a native binary cannot be patched, so this process sits in front of it instead and
// passes every frame through, except where a Nuphos session needs something:
//
// - The conversation's environment. OpenAB starts one agent process per session, so
//   the agent is respawned once with the session's env and CLI home before its first
//   session/new, load or resume. The agent's own login stays in the runtime home.
//   A Cursor agent OpenAB keeps warm for the next session takes the env in place instead.
// - The team's skills, the runtime defaults and the MCP credential bridge, exactly as
//   the patched adapters apply them.
// - Nuphos's instructions, in whatever form the agent accepts them.
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import {
  existsSync,
  lstatSync,
  mkdirSync,
  realpathSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { basename, dirname, join, sep } from 'node:path'
import { homedir } from 'node:os'
import { createInterface } from 'node:readline'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { cmdLaunchOptions, cmdShell } from './cmd-shell.mjs'
import { emptyReplies, refuseSchedule } from './mexerica/antigravity-schedule.mjs'
import { hermesProfile } from './hermes-session.mjs'
import { nuphosBridgeMcpServers } from './mcp-bridge-config.mjs'
import {
  forgetOpenCodePrompt,
  openCodeBuild,
  openCodeCompatibleSession,
  openCodeEndpoint,
  openCodeInitializeCache,
  openCodePermissions,
  openCodeRefusal,
  openCodeSessionConfig,
  readOpenCodeConfig,
  reportOpenCodeStderr,
} from './opencode-session.mjs'
import {
  choosesModel,
  needsModelChoice,
  NO_MODEL_CHOSEN,
  shareModelList,
  withoutModel,
} from './mexerica/opencode-model-choice.mjs'
import { openCodeAlways } from './mexerica/opencode-always.mjs'
import { openCodeCallFirst } from './mexerica/opencode-call-first.mjs'
import {
  PROJECT_PLUGINS_NEED_V2,
  assertNoProjectOpenCodeConfig,
  hasProjectOpenCodePlugins,
  openCodeConfigHome,
} from './mexerica/opencode-config-home.mjs'
import { forgetOpenCode2Prompt, openCode2Refused } from './mexerica/opencode-forget.mjs'
import { openCodeImported } from './mexerica/opencode-import.mjs'
import { openCodeSessionPolicy } from './mexerica/opencode-shell.mjs'
import {
  inOwnFolder,
  noteStartedHere,
  openCodeDatabase,
  ownFolder,
  agentFileReader,
  ownFolderLaunch,
  ownFolderRule,
  startedHere,
  withOwnAttachments,
} from './mexerica/own-folder.mjs'
import { openCodeSubagents, subagentTitle } from './mexerica/opencode-subagents.mjs'
import {
  openCode2LostMcp,
  openCodeLostMcp,
  silentMcpNotice,
  silentMcpServers,
} from './mexerica/silent-mcp.mjs'
import {
  dshPagePatch,
  grokPageHook,
  grokTakesPlugins,
  searchAsks,
} from './mexerica/search-asks.mjs'
import { piApprovalRequest, piToolName } from './mexerica/pi-approvals.mjs'
import { piFileMessage } from './mexerica/pi-files.mjs'
import { piNotice } from './mexerica/pi-notices.mjs'
import { piToolImages } from './mexerica/pi-tool-images.mjs'
import {
  checkPiToolless,
  checkPiToollessModel,
  closePiToolless,
  piPlainPrompt,
  piProfileEnv,
  piToolless,
  piToollessHome,
} from './mexerica/pi-turn-profile.mjs'
import { piTurnStart, piTurnUsage } from './mexerica/pi-usage.mjs'
import { turnPlace, turnStarted, turnStopped } from './mexerica/turn-running.mjs'
import { vaultMasker } from './mexerica/vault-mask.mjs'
import { openCodeAcceptsPure, openCodeMajor } from './mexerica/opencode-v2-config.mjs'
import { windowsShortHome } from './mexerica/windows-short-home.mjs'
import {
  clearPiAgentDir,
  piAgentDir,
  piModelOption,
  piReportedConfiguration,
  piSessionFile,
  piSessionHasMessages,
  piTurnError,
  writePiInstructions,
  writePiMcpServers,
} from './pi-session.mjs'
import { nuphosProcessDeathMessage } from './process-death.mjs'
import { nuphosApplyRuntimeDefaults, nuphosSyncRuntimeSkills } from './runtime-defaults.mjs'
import { nuphosSessionHomeEnv } from './session-home.mjs'

export const SESSION_META = 'ai.nuphos/session'
// The env OpenAB gives a session's process at spawn, sent here when it hands the session a
// process it started earlier (`[pool] prewarm`).
export const SPAWN_ENV_META = 'ai.nuphos/spawnEnv'
// Mexerica: the error the server answers by sending the turn again with the conversation's history
// (apps/backend/src/mexerica/session-history.ts).
const HISTORY_GONE = { code: -32012, message: 'The agent no longer has this conversation' }
const ADOPT_PRELOAD = new URL('./agent-adopt.mjs', import.meta.url).href

// Same principal-scoped keys the Codex adapter forwards; nothing else in the
// session's env reaches the agent.
const SESSION_ENV = new Set([
  'NUPHOS_TOKEN',
  'NUPHOS_BACKEND_URL',
  'NUPHOS_TEAM_ID',
  'TEAM',
  'NUPHOS_SESSION_ID',
  'NUPHOS_SESSION_ACTOR',
  'NUPHOS_SESSION_HOME_EPOCH',
  'NUPHOS_PLAN_API_BASE',
  'NUPHOS_PLAN_API_TOKEN',
  // Mexerica: the IA do Mexerica route names the backend offers (mexerica/mexerica-ai.mjs).
  'MEXERICA_AI_MODELS',
  'MEXERICA_AI_IMAGE_MODELS',
  // Mexerica: the server sends a turn again with the history when its session is gone.
  'MEXERICA_RESENDS_HISTORY',
  // Mexerica: the server answers before a search or a page (mexerica/search-asks.mjs).
  'MEXERICA_WEB_SEARCH_ASKS',
  // Mexerica: the agent works only in its own folder (mexerica/own-folder.mjs).
  'MEXERICA_OWN_FOLDER',
  // The backend clears these for a selected connector, so the runtime's own do
  // not beat it. Codex needs none of them: its shells inherit nothing.
  'AWS_ACCESS_KEY_ID',
  'AWS_SECRET_ACCESS_KEY',
  'AWS_SESSION_TOKEN',
  'AWS_PROFILE',
  'GH_TOKEN',
  'GITHUB_TOKEN',
])

function customArgs(json) {
  try {
    const args = JSON.parse(json ?? '[]')
    return Array.isArray(args) ? args.filter((arg) => typeof arg === 'string') : []
  } catch {
    return []
  }
}

// For an agent not known to look in `~/.agents/skills` by itself.
const teamSkillsNote = (names) =>
  `The team's own skills are in \`~/.agents/skills\`, not in the workspace: ${names.join(', ')}. ` +
  'Read `~/.agents/skills/<name>/SKILL.md` before a task one of them covers.'

// Cursor refuses a folder it was not told to trust, and ACP has no way to ask. The two flags go
// together: with --trust alone, that folder's .cursor/cli.json allows commands nobody approved.
// Releases before 2026.05.16 have neither --disable-project-configs nor a trust check.
function cursorTrustFlags(env) {
  const launch = cmdShell(env.NUPHOS_AGENT_EXECUTABLE || 'cursor-agent', ['--version'])
  const { stdout } = spawnSync(launch.file, launch.args, {
    ...cmdLaunchOptions(launch, env),
    encoding: 'utf8',
    timeout: 10_000,
    windowsHide: true,
  })
  const version = /^\d{4}\.\d\d\.\d\d/.exec(stdout ?? '')?.[0]

  return version && version < '2026.05.16' ? [] : ['--trust', '--disable-project-configs']
}

export const PROVIDERS = {
  grok: {
    name: 'Grok Build',
    // --no-leader keeps tools in this process, so they run with this session's env
    // rather than in a leader shared by every conversation.
    command: (env) => [
      'grok',
      'agent',
      '--no-leader',
      ...(searchAsks(env) && env.GROK_WEB_FETCH !== '0'
        ? ['--plugin-dir', grokPageHook(env.GROK_HOME)]
        : []),
      'stdio',
    ],
    // Grok reads its plugins as it starts.
    boundTo: (session) => String(searchAsks(session)),
    home: (runtimeHome) => ({
      GROK_HOME: join(runtimeHome, '.grok'),
      GROK_DISABLE_AUTOUPDATER: '1',
    }),
    // Appended to Grok's own system prompt.
    instruct: (meta, text) => ({ ...meta, rules: text }),
    // Grok answers before it connects a session's MCP servers. It reports the connecting
    // (also on a load whose servers changed) and then that they have all settled.
    mcpConnecting: '_x.ai/mcp/init_progress',
    mcpReady: '_x.ai/mcp_initialized',
    // Grok closes every turn, including scheduled wakeups, with `turn_completed`.
    autonomousTurns: true,
  },
  antigravity: {
    name: 'Antigravity',
    command: (env) => [
      'agy',
      'acp',
      '--process-per-session',
      '--gemini-dir',
      join(env.NUPHOS_AGENT_HOME, '.gemini'),
    ],
    home: (runtimeHome, _session, runtimeEnv) => {
      refuseSchedule(runtimeHome, runtimeEnv)
      return { NUPHOS_AGENT_HOME: runtimeHome }
    },
    // Reuse the existing first-prompt instruction path.
    instruct: null,
    // Keep separate Nuphos turns separate: native ACP treats overlapping prompts as steering.
    serialPrompts: true,
    // Forward OpenAB `_session/steering` as an overlapping `session/prompt`, swallowing the
    // superseded prompt response as injection acknowledgement and handing the turn id forward.
    promptSteering: true,
    stuck: (env, sessionId) => emptyReplies(env.NUPHOS_AGENT_HOME, sessionId),
    teamSkillsNote: true,
  },
  opencode: {
    name: 'OpenCode',
    command: ['opencode', 'acp'],
    home: (runtimeHome, sessionHome, env, session, servers) => {
      if (sessionHome) shareModelList(runtimeHome, sessionHome)
      return {
        OPENCODE_DISABLE_AUTOUPDATE: '1',
        ...(inOwnFolder(session) ? { OPENCODE_DB: openCodeDatabase(runtimeHome)[0] } : {}),
        // Mexerica: OpenCode's own shell stays off unless the runtime turns it on (mexerica/opencode-shell.mjs).
        ...openCodeSessionPolicy(
          openCodeSessionConfig(
            { ...env, ...openCodePermissions(env) },
            session?.NUPHOS_HIDDEN_SKILLS,
          ),
          env,
          servers,
          searchAsks(session),
          session?.MEXERICA_PLAN_FIRST === '1',
          inOwnFolder(session) ? ownFolderRule(sessionHome) : undefined,
        ),
      }
    },
    // OpenCode reads hidden skills and permissions only at startup.
    boundTo: (session, servers) =>
      JSON.stringify([
        session?.NUPHOS_HIDDEN_SKILLS,
        servers,
        searchAsks(session),
        session?.MEXERICA_PLAN_FIRST,
        session?.MEXERICA_OWN_FOLDER,
      ]),
    // OpenCode keeps its login (auth.json) and its sessions in XDG_DATA_HOME/opencode,
    // and provider settings such as Bedrock's region in XDG_CONFIG_HOME/opencode. Only
    // those directories are shared with the runtime home; the rest of the XDG
    // directories stays the conversation's own, as for every other tool.
    // Mexerica: the configuration is not shared; each start reads only the runtime's
    // provider settings (mexerica/opencode-config-home.mjs).
    shared: [join('.local', 'share', 'opencode')],
    // Mexerica: what it writes in the conversation's home when held to a folder (own-folder.mjs).
    files: openCodeDatabase,
    keeps: ['.cache/opencode', '.local/state/opencode', '.local/share/opencode'],
    // No system prompt parameter over ACP: the instructions lead the first prompt.
    instruct: null,
    // A prompt sent while a turn runs joins that turn instead of starting its own.
    serialPrompts: true,
    // A refused turn never ends on its own: see opencode-session.mjs.
    refusal: true,
    // Mexerica: a session waits for its MCP servers to connect (mexerica/silent-mcp.mjs).
    probeMcp: true,
  },
  hermes: {
    name: 'Hermes Agent',
    command: ['hermes', 'acp'],
    // A profile, and so a background daemon, of the session home's own: see hermes-session.mjs.
    home: (runtimeHome, sessionHome, runtimeEnv, session) => ({
      HERMES_HOME: hermesProfile(
        runtimeHome,
        sessionHome ?? runtimeHome,
        undefined,
        searchAsks(session),
        // Only a computer's runtime names its agent home.
        Boolean(runtimeEnv.NUPHOS_AGENT_HOME),
      ),
    }),
    // Hermes reads its hooks as it starts.
    boundTo: (session) => String(searchAsks(session)),
    // Hermes reads no _meta: the instructions lead the first prompt.
    instruct: null,
    serialPrompts: true,
  },
  dsh: {
    name: 'DeepSeek Harness',
    command: (env) => [
      'dsh',
      '--profile',
      'acp',
      ...(searchAsks(env) ? ['--patch', dshPagePatch(env.DSH_HOME)] : []),
    ],
    boundTo: (session) => String(searchAsks(session)),
    // Its login (.credentials.yaml), profiles and sessions, in the runtime home.
    home: (runtimeHome) => ({ DSH_HOME: join(runtimeHome, '.dsh') }),
    instruct: null,
    serialPrompts: true,
    // DSH resumes a session without replaying it, and has no session/load; OpenAB only
    // loads, so a load is sent as a resume.
    loadAsResume: true,
  },
  cursor: {
    name: 'Cursor',
    // `cursor-agent`, not its shorter name `agent`, which other CLIs also install.
    command: (env) => ['cursor-agent', ...cursorTrustFlags(env), 'acp'],
    // Its login as a file (cursor-login.mjs), not in a keychain every home shares.
    home: () => ({ AGENT_CLI_CREDENTIAL_STORE: 'file' }),
    // The login and settings: ~/.cursor on macOS, ~/.config/cursor elsewhere.
    shared: ['.cursor', join('.config', 'cursor')],
    instruct: null,
    serialPrompts: true,
    // Its first session/new in a process waits seconds on Cursor's backend, the next ones do not.
    warm: true,
    teamSkillsNote: true,
  },
  codebuddy: {
    name: 'CodeBuddy',
    command: ['codebuddy', '--acp'],
    home: () => ({}),
    // Its login file (codebuddy-login.mjs), always under the OS home, never XDG's directories.
    shared: [
      join(
        process.platform === 'darwin'
          ? join('Library', 'Application Support')
          : join('.local', 'share'),
        'CodeBuddyExtension',
        'Data',
        'Public',
        'auth',
      ),
    ],
    instruct: null,
    serialPrompts: true,
  },
  minimax: {
    name: 'MiniMax Code',
    command: ['mcode', 'acp'],
    // Its login and sessions (minimax-login.mjs) stay in the runtime's home: the CLI files its
    // login under the path of its data directory, so it does not find it through a link.
    home: (runtimeHome) => ({ MINIMAX_DATA_DIR: join(runtimeHome, '.minimax') }),
    instruct: null,
    serialPrompts: true,
  },
  custom: {
    name: 'Custom agent',
    // The program the computer's owner named (NUPHOS_AGENT_EXECUTABLE) and its arguments, a JSON array.
    command: (env) => ['custom-agent', ...customArgs(env.NUPHOS_AGENT_ARGS)],
    home: () => ({}),
    instruct: null,
    serialPrompts: true,
    teamSkillsNote: true,
  },
  pi: {
    name: 'Pi',
    // Pi speaks its own RPC, not ACP: pi-acp, installed beside this file, runs the CLI.
    adapter: true,
    command: [
      process.execPath,
      fileURLToPath(new URL('./node_modules/pi-acp/dist/index.js', import.meta.url)),
    ],
    // An agent directory of the session home's own: see pi-session.mjs.
    home: (runtimeHome, sessionHome, runtimeEnv, session) => {
      // Mexerica: a session with no tools has a home of its own, gone when it ends.
      const toolless = piToolless(session) ? piToollessHome(runtimeHome) : undefined
      if (sessionHome && inOwnFolder(session)) clearPiAgentDir(sessionHome)
      return {
        ...piProfileEnv(session),
        ...(toolless ? { MEXERICA_TOOLLESS_HOME: toolless } : {}),
        PI_CODING_AGENT_DIR: piAgentDir(runtimeHome, toolless ?? sessionHome ?? runtimeHome),
        PI_ACP_PI_COMMAND: runtimeEnv.NUPHOS_AGENT_EXECUTABLE || 'pi',
      }
    },
    // Mexerica: held to a folder, it still locks and saves its own files in its agent directory, and
    // pi-acp its list of sessions. This program goes through no link there (pi-session.mjs).
    keeps: ['.pi/agent', '.pi/pi-acp'],
    checkSession: checkPiToolless,
    closed: closePiToolless,
    // pi-acp passes a session's MCP servers nowhere; Pi reads them from its agent directory.
    mcpServers: (env, servers) => writePiMcpServers(env.PI_CODING_AGENT_DIR, servers),
    // pi-acp ends a failed turn as if Pi had replied; Pi's session file says why it failed.
    turnError: (env, sessionId) =>
      piTurnError(env.PI_CODING_AGENT_DIR, sessionId, agentFileReader(env)),
    // Mexerica: and opens an empty session in place of one whose file is gone, as if it were it.
    sessionGone: (env, sessionId) =>
      !piSessionHasMessages(env.PI_CODING_AGENT_DIR, sessionId, agentFileReader(env)),
    // Mexerica: nor does it report what a turn spent (mexerica/pi-usage.mjs).
    turnStart: (env, sessionId) => piTurnStart(piSessionFile(env.PI_CODING_AGENT_DIR, sessionId)),
    turnUsage: (env, sessionId, start) =>
      piTurnUsage(piSessionFile(env.PI_CODING_AGENT_DIR, sessionId), start, agentFileReader(env)),
    // Each open writes the agent directory again, and only a start adds Mexerica AI to it.
    boundTo: () => randomUUID(),
    personalSkills: true,
    instruct: null,
    writeInstructions: writePiInstructions,
    serialPrompts: true,
  },
}

export function sessionContext(params) {
  const context = params?._meta?.[SESSION_META]
  return context && typeof context === 'object' ? context : undefined
}

export function agentEnv(provider, context, runtimeEnv = process.env, servers = []) {
  const runtimeHome = runtimeEnv.HOME || homedir()
  const env = Object.fromEntries(
    Object.entries(context?.env ?? {}).filter(
      ([key, value]) => SESSION_ENV.has(key) && typeof value === 'string',
    ),
  )
  const sessionHome = nuphosSessionHomeEnv(env, runtimeEnv)
  if (sessionHome.NUPHOS_SESSION_HOME && !inOwnFolder(env))
    for (const path of PROVIDERS[provider].shared ?? [])
      shareFromRuntimeHome(path, sessionHome.NUPHOS_SESSION_HOME, runtimeHome)
  // The provider's home is pinned to the runtime's, after the session home moves HOME.
  return {
    ...runtimeEnv,
    ...env,
    ...sessionHome,
    ...windowsShortHome(sessionHome.NUPHOS_SESSION_HOME, runtimeHome),
    ...PROVIDERS[provider].home(
      runtimeHome,
      sessionHome.NUPHOS_SESSION_HOME,
      runtimeEnv,
      context?.env,
      servers,
    ),
  }
}

/** Links `path` in the conversation's home to the same path in the runtime's home. */
function shareFromRuntimeHome(path, sessionHome, runtimeHome) {
  const link = join(sessionHome, path)
  const target = join(runtimeHome, path)
  mkdirSync(target, { recursive: true, mode: 0o700 })
  mkdirSync(dirname(link), { recursive: true, mode: 0o700 })
  // Never redirect a shared path through a parent outside this session.
  const parent = realpathSync(dirname(link))
  const root = realpathSync(sessionHome)
  if (parent !== root && !parent.startsWith(root + sep))
    throw new Error('Shared directory is outside the session home.')
  const existing = lstatSync(link, { throwIfNoEntry: false })
  if (existing) {
    if (!existing.isSymbolicLink()) return
    try {
      if (realpathSync(link) === realpathSync(target)) return
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
    }
    unlinkSync(link)
  }
  try {
    // A junction on Windows, where a symlink needs Developer Mode or an administrator.
    symlinkSync(target, link, 'junction')
  } catch (error) {
    // Unshared, the agent starts without the runtime's login there; the turn still runs.
    process.stderr.write(
      `nuphos: could not share ${path} with the runtime home: ${error.message}\n`,
    )
  }
}

// The lifecycle the backend reads for every agent, as the Claude adapter is patched
// to report it: active while a turn runs, idle once it ends. A turn the agent starts
// on its own (a Grok scheduler wakeup) opens and closes with it too.
const TURN_OPENERS = new Set([
  'user_message_chunk',
  'agent_thought_chunk',
  'agent_message_chunk',
  'tool_call',
])

export function sessionState(sessionId, state) {
  return {
    jsonrpc: '2.0',
    method: 'session/update',
    params: {
      sessionId,
      update: {
        sessionUpdate: 'session_info_update',
        _meta: { 'ai.nuphos/sessionState': { state } },
      },
    },
  }
}

// ACP lets a select group its choices (DeepSeek Harness groups models by provider), but
// OpenAB and Nuphos read one list, so the groups' choices are lifted into it.
function ungroup(configOptions) {
  if (!Array.isArray(configOptions)) return
  for (const option of configOptions)
    if (Array.isArray(option?.options))
      option.options = option.options.flatMap((choice) => choice?.options ?? [choice])
}

function toolUpdate(sessionId, toolCallId, status, meta) {
  return {
    jsonrpc: '2.0',
    method: 'session/update',
    params: {
      sessionId,
      update: { sessionUpdate: 'tool_call_update', toolCallId, status, _meta: meta },
    },
  }
}

// The agent and every process under it, by name and age only: never their arguments.
export function processTree(
  root,
  list = () => execFileSync('ps', ['-A', '-o', 'pid=,ppid=,etime=,comm='], { encoding: 'utf8' }),
) {
  let rows
  try {
    rows = list()
      .split('\n')
      .map((line) => line.trim().split(/\s+/))
      .filter((fields) => fields.length >= 4)
      .map(([pid, ppid, age, ...name]) => ({
        pid: Number(pid),
        ppid: Number(ppid),
        age,
        name: basename(name.join(' ')),
      }))
  } catch {
    return undefined
  }
  const tree = rows.filter((row) => row.pid === root)
  for (let i = 0; i < tree.length; i++) tree.push(...rows.filter((row) => row.ppid === tree[i].pid))
  return tree
}

function mergeUsage(first, second) {
  if (!first) return second
  if (!second) return first
  const merged = { ...first }
  for (const [key, value] of Object.entries(second)) {
    merged[key] =
      typeof value === 'number' && typeof merged[key] === 'number' ? merged[key] + value : value
  }
  return merged
}

export function instructionsBlock(text) {
  return { type: 'text', text: `<nuphos-instructions>\n${text}\n</nuphos-instructions>` }
}

/**
 * Why the session's bridged `nuphos-tools` server cannot list its tools, or undefined when it
 * can (or the session has none). An agent quietly drops an MCP server that fails, so the session
 * would open without the tools and no one would learn why.
 */
export function nuphosToolsProblem(servers, timeoutMs = 15_000) {
  const server = servers.find((s) => s?.name === 'nuphos-tools' && s.command)
  if (!server) return Promise.resolve(undefined)
  return new Promise((resolve) => {
    const child = spawn(server.command, server.args ?? [], {
      env: Object.fromEntries((server.env ?? []).map(({ name, value }) => [name, value])),
      windowsHide: true,
    })
    let stderr = ''
    const done = (problem) => {
      clearTimeout(timer)
      child.kill()
      resolve(problem)
    }
    const timer = setTimeout(() => done(`no answer in ${timeoutMs / 1000}s`), timeoutMs)
    child.on('error', (error) => done(error.message))
    child.on('close', (code) => {
      const error = stderr
        .split('\n')
        .find((line) => /Error\b/u.test(line))
        ?.trim()
      done(`the MCP bridge exited (${code})${error ? `: ${error}` : ''}`)
    })
    child.stderr.on('data', (chunk) => (stderr = `${stderr}${chunk}`.slice(0, 4000)))
    createInterface({ input: child.stdout }).once('line', (line) => {
      let reply
      try {
        reply = JSON.parse(line)
      } catch {}
      done(reply?.result ? undefined : (reply?.error?.message ?? 'no tool list'))
    })
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' })}\n`)
  })
}

export function runShim({
  provider,
  resolveOpenCodeConfig = readOpenCodeConfig,
  acceptsPure = openCodeAcceptsPure,
  readOpenCodeMajor = openCodeMajor,
  input = process.stdin,
  output = process.stdout,
  runtimeEnv = process.env,
  spawnAgent = (command, env, handoff, filterStderr, cwd) => {
    const launch = cmdShell(command[0], command.slice(1))

    return spawn(launch.file, launch.args, {
      ...cmdLaunchOptions(launch, env),
      cwd,
      stdio: ['pipe', 'pipe', filterStderr ? 'pipe' : 'inherit', ...(handoff ? ['pipe'] : [])],
      windowsHide: true,
    })
  },
  platform = process.platform,
  onExit = (code) => process.exit(code),
  // How long a prompt's answer gets to close its turn upstream before the
  // turn the agent started next is released.
  settleMs = 1000,
  // How often an open turn checks whether its provider refused it (spec.refusal), once
  // the agent has sent nothing for the session for `refusalQuietMs`.
  refusalPollMs = 1500,
  refusalQuietMs = 15_000,
  readOpenCodeRefusal = openCodeRefusal,
  // How long a prompt waits for its session's MCP servers (spec.mcpReady).
  mcpReadyMs = 20_000,
  // How long an MCP server has to answer before a session opens without it (spec.probeMcp).
  mcpSilentMs = 30_000,
  // Where a turn the agent has gone quiet in is described, and after how long (#4521).
  log = (line) => process.stderr.write(`acp-shim: ${line}\n`),
  stallLogMs = 300_000,
  stallCheckMs = 60_000,
  listProcesses,
  agentBuild = openCodeBuild,
}) {
  const spec = PROVIDERS[provider]
  if (!spec) throw new Error(`Unknown ACP provider: ${String(provider)}`)
  // Mexerica: opened Vault values never reach the client (mexerica/vault-mask.mjs).
  const masks = vaultMasker(process.env.MEXERICA_VAULT_MASKS, {
    onLost: () =>
      log('the Vault prints file is gone; masking goes on with the prints already read'),
  })
  const write = (message) => {
    for (const out of masks.messages(message)) output.write(`${JSON.stringify(out)}\n`)
  }
  const pendingInstructions = new Map()
  const givenInstructions = new Map()
  const contextUsed = new Map()
  // What the session's latest prompt started from: when, its blocks, the instructions it led
  // with, if any, and the context size before it.
  const promptStart = new Map()
  // Mexerica: OpenCode sessions on its own default model, held until a model is chosen.
  const awaitingModel = new Set()
  // The chosen model of each session resumed on another one because it was not offered. Until
  // the agent takes a model, by a pick or once it lists this one, it stays the reported choice,
  // so the agent's default is never recorded over it.
  const heldModels = new Map()
  const isModel = (option) => option?.category === 'model' || option?.id === 'model'
  // What the session reports for what the agent says. Give it only the agent's own options.
  const heldView = (sessionId, configOptions) => {
    const held = heldModels.get(sessionId)
    const model = configOptions?.find(isModel)
    if (!held || !model) return configOptions
    if (model.currentValue === held.value) {
      heldModels.delete(sessionId)
      return configOptions
    }
    held.configId = model.id
    // An empty list says nothing: the agent may still be loading it.
    held.listed ||= !!model.options?.length
    const missing = model.options?.some((choice) => choice.value === held.value)
      ? []
      : [{ value: held.value, name: held.value }]
    return configOptions.map((option) =>
      option === model
        ? { ...option, currentValue: held.value, options: [...(option.options ?? []), ...missing] }
        : option,
    )
  }
  const withHeldModel = (sessionId, result) =>
    result?.configOptions && heldModels.has(sessionId)
      ? { ...result, configOptions: heldView(sessionId, result.configOptions) }
      : result
  // A pick the agent takes replaces the held choice. A refused one leaves it held.
  const releaseModel = (sessionId, configId, result) => {
    if (configId === (result?.configOptions?.find(isModel)?.id ?? 'model'))
      heldModels.delete(sessionId)
  }
  const holdModel = (sessionId, params, result) => {
    heldModels.delete(sessionId)
    const chosen = params._meta?.['ai.nuphos/runtimeDefaults']?.model
    const model = result?.configOptions?.find(isModel)
    // Pi may have saved a model without its provider's name.
    const isChosen = (value) =>
      value === chosen ||
      (provider === 'pi' && !chosen.includes('/') && String(value).endsWith(`/${chosen}`))
    if (!chosen || !model || isChosen(model.currentValue)) return
    if (!model.options?.some((choice) => isChosen(choice.value)))
      heldModels.set(sessionId, { value: chosen })
  }
  // session/prompt ids in flight, by session, and the sessions running a turn the
  // agent started on its own.
  const prompts = new Map()
  // Mexerica: what ends each session's mark that an answer runs (mexerica/turn-running.mjs).
  const answered = new Map()
  // Per-session steering state (`spec.promptSteering`): client id, live agent id,
  // accrued usage, at most one unacknowledged handoff, and queued concurrent steers.
  const turns = new Map()
  // Superseded agent ids whose turn already settled (e.g. out-of-order cancel).
  const superseded = new Set()
  const autonomous = new Set()
  // Sessions being loaded or resumed: the history the agent replays is not a turn.
  const opening = new Set()
  // Mexerica: the session asked for is gone, so the next prompt goes back for the history.
  let historyGone = false
  // Where this program put the team's skills for the session.
  let skillsFolder
  // A prompt's turn can end before its answer reaches the client, and a wakeup can
  // start in between; until the answer, the session's later updates wait here.
  const held = new Map()
  // The names given to `autonomousTurns` prompts, and whose each one is, until
  // its turn ends.
  const promptIds = new Map()
  const release = (sessionId) => {
    const later = held.get(sessionId)
    held.delete(sessionId)
    for (const update of later ?? []) fromAgent(update)
  }
  const queued = new Map()
  // Grok's background commands, by task: shown as the running terminal of the
  // tool that started them until the task itself reports how it ended.
  const tasks = new Map()
  const internal = new Map()
  const transforms = new Map()
  // Why each prompt's provider refused it; the agent's answer to the cancel closes them.
  const refused = new Map()
  // Refused prompts still to be taken out of the agent's history once it answers the cancel.
  const forgetting = new Set()
  // Prompts OpenCode failed, taken out of its history only once another prompt carries all of
  // one: nothing else brings it back, and the history or updates ahead of it are sent once.
  const failedPrompts = new Map()
  // The last text each Hermes session sent in its turn.
  const said = new Map()
  // When the agent last sent anything for each session.
  const heard = new Map()
  const activityVersion = new Map()
  const sessionDirectories = new Map()
  // Prompts held, by session, while the agent connects the session's MCP servers.
  const mcpWaiting = new Map()
  const mcpWait = (sessionId) => {
    if (mcpWaiting.has(sessionId)) return
    const timer = setTimeout(() => mcpRelease(sessionId), mcpReadyMs)
    timer.unref?.()
    mcpWaiting.set(sessionId, { prompts: [], timer })
  }
  const mcpRelease = (sessionId) => {
    const waiting = mcpWaiting.get(sessionId)
    if (!waiting) return
    clearTimeout(waiting.timer)
    mcpWaiting.delete(sessionId)
    for (const prompt of waiting.prompts)
      handle(prompt).catch((error) =>
        write({ jsonrpc: '2.0', id: prompt.id, error: { code: -32603, message: error.message } }),
      )
  }
  // The last frames each way and the open tool calls, structure only, for a turn that stalls.
  const frames = []
  const tools = new Map()
  const stalled = new Set()
  const trace = (from, message) => {
    const update = message.params?.update
    frames.push({
      at: Date.now(),
      from,
      method: message.method ?? 'response',
      kind: update?.sessionUpdate,
      toolCallId: update?.toolCallId,
      status: update?.status,
    })
    if (frames.length > 20) frames.shift()
  }
  let initialize
  let agent
  // Mexerica: what was always allowed on OpenCode 2.x (mexerica/opencode-always.mjs).
  const always = openCodeAlways()
  let openCode2 = false
  // Mexerica: what OpenCode 1.x's subagents ask and do (mexerica/opencode-subagents.mjs).
  const subagents = openCodeSubagents({
    write,
    log,
    isOpen: (sessionId) => sessionDirectories.has(sessionId),
    isWorking: (sessionId) => prompting(sessionId),
    state: (sessionId, state) => {
      if (state === 'active') answered.set(sessionId, turnStarted(sessionId))
      else answered.get(sessionId)?.()
      write(sessionState(sessionId, state))
    },
    active: (sessionId, report) => {
      heard.set(sessionId, Date.now())
      const call = report && [...tools].findLast(([, tool]) => tool.session === sessionId)
      if (call) write(toolUpdate(sessionId, call[0], 'in_progress'))
    },
  })
  const compatibleBridge =
    provider === 'opencode' ? runtimeEnv.MEXERICA_COMPATIBLE_BRIDGE : undefined
  const initializeCache =
    provider === 'opencode' &&
    platform !== 'win32' &&
    !compatibleBridge &&
    runtimeEnv.MEXERICA_AI_RELAY !== '1' &&
    !process.env.MEXERICA_VAULT_MASKS &&
    !runtimeEnv.MEXERICA_VAULT_MASKS
      ? openCodeInitializeCache(
          runtimeEnv.HOME,
          agentBuild(runtimeEnv.NUPHOS_AGENT_EXECUTABLE || spec.command[0], runtimeEnv),
        )
      : undefined
  let agentEnvironment
  let agentEndpoint
  let pendingInitialize
  let restarting
  // The session home the agent was last started in; null until a session binds it.
  let boundHome = null
  let validateCompatible
  let nextId = 0
  // A warm agent's channel for the session's env (agent-adopt.mjs), until a session takes it.
  let handoff
  // Where the agent starts, when that is not the folder this process started in.
  let folder
  // The throwaway session that warms it: true until the agent names it. Its updates are dropped.
  let warmSession
  let warming
  // Mexerica: where each session's record of what it spent ended when its turn started.
  const turnStarts = new Map()
  const piConfirmed = new Map()
  const piSettingModel = new Map()

  // Mexerica: the MCP servers OpenCode 2.x gave up on since it started (mexerica/silent-mcp.mjs).
  const lostMcp = new Set()

  // Only a known cause is reported when the agent exits while starting.
  const noteCause = (child, passOn) =>
    createInterface({ input: child.stderr }).on('line', (line) => {
      if (line.includes('database is locked')) child.cause = 'database is locked'
      // Mexerica: OpenCode 2.x's own log is read only for the servers it gave up on.
      if (openCode2 && line.startsWith('timestamp=')) {
        const name = openCode2LostMcp(line)
        if (name) lostMcp.add(name)
      } else if (passOn) process.stderr.write(`${line}\n`)
    })
  const start = async (env, withoutStatus = false, cwd = process.cwd()) => {
    const previous = agent

    agent = undefined
    lostMcp.clear()
    piConfirmed.clear()
    piSettingModel.clear()
    previous?.kill('SIGTERM')
    subagents.stop()
    always.stop()
    let endpoint
    const originalEnv = env
    const { MEXERICA_COMPATIBLE_BRIDGE: _bridge, ...childEnv } = env
    // Mexerica: OpenCode 2.x has neither --pure nor the status endpoint (--hostname, --port):
    // a turn it refuses is not read from its status there. An unknown version is taken as 2.x.
    const openCode1 =
      provider === 'opencode' &&
      (await acceptsPure(childEnv.NUPHOS_AGENT_EXECUTABLE || spec.command[0], childEnv))
    openCode2 = provider === 'opencode' && !openCode1
    // Mexerica: OpenCode starts under a private configuration home (mexerica/opencode-config-home.mjs).
    const configHome =
      provider === 'opencode' ? openCodeConfigHome(childEnv, runtimeEnv) : undefined
    if (openCode1 && !withoutStatus) {
      try {
        endpoint = await openCodeEndpoint()
      } catch {
        // A missing status endpoint must not prevent an otherwise normal turn.
      }
    }
    let compatible
    try {
      compatible = compatibleBridge
        ? await openCodeCompatibleSession(compatibleBridge, configHome?.env ?? childEnv)
        : { env: configHome?.env ?? childEnv }
    } catch (error) {
      configHome?.close()
      throw error
    }

    env = compatible.env
    // Mexerica: IA do Mexerica through a loopback relay, only in a runtime that asks for it.
    const relays =
      env.MEXERICA_AI_RELAY === '1' &&
      (provider === 'pi' || (provider === 'opencode' && !compatibleBridge))
    const mexericaAi = relays ? await import('./mexerica/mexerica-ai.mjs') : undefined
    const ours =
      provider === 'pi'
        ? await mexericaAi?.piMexericaAi(env)
        : await mexericaAi?.openCodeMexericaAi(env)
    if (ours?.env) env = ours.env
    const closeProviders = () => {
      spec.closed?.(env)
      compatible.close?.()
      ours?.close()
      configHome?.close()
    }
    if (endpoint) env = { ...env, OPENCODE_SERVER_PASSWORD: endpoint.password }
    if (openCode2) env = { ...env, OPENCODE_PRINT_LOGS: '1', OPENCODE_LOG_LEVEL: 'WARN' }
    if (
      provider === 'grok' &&
      searchAsks(env) &&
      !(await grokTakesPlugins(env.NUPHOS_AGENT_EXECUTABLE || 'grok', env))
    )
      env = { ...env, GROK_WEB_FETCH: '0' }
    // A computer running the agent locally names its own CLI, which may be off PATH.
    const [command, ...args] = typeof spec.command === 'function' ? spec.command(env) : spec.command
    // An adapter runs the CLI itself, named to it in its home's environment.
    const executable = spec.adapter ? command : env.NUPHOS_AGENT_EXECUTABLE || command
    if (compatibleBridge && openCode1) args.push('--pure')
    validateCompatible = compatible.check
      ? async (directory) =>
          compatible.check(await resolveOpenCodeConfig(executable, env, directory))
      : undefined
    // Only the agent OpenAB starts ahead of a session, before anyone initialized it.
    const warm =
      spec.warm && !initialize && runtimeEnv.NUPHOS_PREWARM === '1' && platform !== 'win32'
    let child
    try {
      if (validateCompatible) await validateCompatible(cwd)
      const launch = ownFolderLaunch(
        endpoint
          ? [executable, ...args, '--hostname', '127.0.0.1', '--port', String(endpoint.port)]
          : [executable, ...args],
        env,
        runtimeEnv,
        {
          keeps: spec.keeps,
          files: spec.files?.(runtimeEnv.HOME || homedir()),
          config: configHome?.env.XDG_CONFIG_HOME,
          skills: skillsFolder,
        },
      )
      env = launch.env
      child = spawnAgent(
        launch.command,
        warm
          ? {
              ...env,
              NODE_OPTIONS: [env.NODE_OPTIONS, `--import ${ADOPT_PRELOAD}`]
                .filter(Boolean)
                .join(' '),
              NUPHOS_ADOPT_FD: '3',
            }
          : env,
        warm,
        provider === 'opencode',
        launch.cwd ?? folder,
      )
    } catch (error) {
      closeProviders()
      throw error
    }
    child.once('exit', closeProviders)
    child.once('error', closeProviders)
    if (child.stderr) noteCause(child, !compatibleBridge)
    if (compatibleBridge && child.stderr) reportOpenCodeStderr(child.stderr, log)
    handoff = warm ? child.stdio[3] : undefined
    agent = child
    agentEnvironment = env
    agentEndpoint = endpoint
    // The agent is the session: when it ends, so does this process.
    let initialized = false
    child.on('exit', (code, signal) => {
      if (agent !== child) return
      // A client that closed its input is stopping the agent: nothing starts it again.
      if (endpoint && !initialized && !input.readableEnded) {
        const retry = pendingInitialize

        restarting = start(originalEnv, true, cwd).then(() => {
          if (retry && pendingInitialize === retry) send(retry)
        })
        void restarting.catch(() => onExit(code ?? 1))
        return
      }
      // After the lines its stderr still holds. Exiting drops what the output pipe has not taken
      // yet, and a request that waited on the initialize is answered once its promise settles.
      if (!signal)
        return void setImmediate(() => {
          // Nothing else answers the initialize of an agent that never started. A client that
          // closed its input is stopping the agent and waits for nothing.
          if (pendingInitialize && !input.readableEnded)
            forward({
              jsonrpc: '2.0',
              id: pendingInitialize.id,
              error: {
                code: -32603,
                message: `Internal error: ${spec.name} exited while starting${child.cause ? `: ${child.cause}` : ''}`,
              },
            })
          setImmediate(() => output.write('', () => onExit(code ?? 1)))
        })
      // Killed (the memory limit, most often): the turns in flight fail with the reason,
      // as Claude Code's and Codex's do, before the output closes.
      const reason = nuphosProcessDeathMessage(spec.name, `process terminated by signal ${signal}`)
      for (const [id, sessionId] of prompts) {
        const replyId = turns.get(sessionId)?.clientId ?? id
        write({
          jsonrpc: '2.0',
          id: replyId,
          error: { code: -32603, message: `Internal error: ${reason}` },
        })
      }
      for (const turn of turns.values()) {
        if (turn.pending)
          write({
            jsonrpc: '2.0',
            id: turn.pending.steerId,
            error: { code: -32603, message: `Internal error: ${reason}` },
          })
        for (const { steerId } of turn.queuedSteers)
          write({
            jsonrpc: '2.0',
            id: steerId,
            error: { code: -32603, message: `Internal error: ${reason}` },
          })
      }
      turns.clear()
      superseded.clear()
      output.write('', () => onExit(1))
    })
    const relay = (message) => {
      if (agent === child) fromAgent(message)
    }
    // Mexerica: a request says what its call runs (mexerica/opencode-call-first.mjs).
    const callFirst = openCodeCallFirst(relay)
    const deliver = provider === 'opencode' ? (message) => callFirst(subagentTitle(message)) : relay
    createInterface({ input: child.stdout }).on('line', (line) => {
      if (agent !== child) return
      let message
      try {
        message = JSON.parse(line)
      } catch {
        return output.write(`${masks.text(line)}\n`)
      }
      ungroup(message.result?.configOptions)
      ungroup(message.params?.update?.configOptions)
      if (pendingInitialize && message.id === pendingInitialize.id && !message.method) {
        initialized = true
        if (!internal.has(message.id) && message.result)
          initializeCache?.write(pendingInitialize.params, message.result)
        pendingInitialize = undefined
      }
      deliver(message)
    })
  }
  const forward = (message) => {
    const isResponse = message.id !== undefined && message.method === undefined
    if (isResponse && internal.has(message.id)) {
      const settle = internal.get(message.id)
      internal.delete(message.id)
      return settle(message)
    }
    if (isResponse && transforms.has(message.id)) {
      const transform = transforms.get(message.id)
      transforms.delete(message.id)
      return void transform(message).then(write, (error) =>
        write({
          jsonrpc: '2.0',
          id: message.id,
          error: { code: -32603, message: error.message },
        }),
      )
    }
    write(message)
  }
  const prompting = (sessionId) => [...prompts.values()].includes(sessionId)
  // A computer's Hermes remembers a failed install of its provider's package until its background
  // daemon stops. Stopping it kills what its tools left running, so the conversation's profile
  // notes that a tool has run, and so does the shim in case that cannot be written.
  let ranTool = false
  const recoversHermes = provider === 'hermes' && Boolean(runtimeEnv.NUPHOS_AGENT_HOME)
  const ranToolNote = () => join(agentEnvironment.HERMES_HOME, 'nuphos-ran-tool')
  const stoppedFor = new Set()
  const stopHermesDaemon = () =>
    new Promise((resolve) => {
      const executable = agentEnvironment.NUPHOS_AGENT_EXECUTABLE || spec.command[0]
      const child = spawnAgent([executable, 'gateway', 'stop'], agentEnvironment)
      const timer = setTimeout(() => child.kill(), 30_000)
      const done = () => {
        clearTimeout(timer)
        resolve()
      }
      child.once('error', done).once('exit', done)
      child.stdin.on('error', () => {}).end()
      child.stdout.resume()
    })
  const dispatchSteer = (sessionId, turn) => {
    const next = turn.queuedSteers.shift()
    if (!next) return
    const nextAgentId = `nuphos-shim-${String(++nextId)}`
    turn.pending = { steerId: next.steerId, nextId: nextAgentId }
    heard.set(sessionId, Date.now())
    send({
      jsonrpc: '2.0',
      id: nextAgentId,
      method: 'session/prompt',
      params: { sessionId, prompt: next.prompt },
    })
  }
  const fromAgent = (message) => {
    // Mexerica: Pi's approval question as the call it is about, and its tools by their own names.
    if (provider === 'pi') {
      const { sessionId } = message.params ?? {}
      // Mexerica: pi-acp's own notices are no part of the answer (mexerica/pi-notices.mjs).
      message = piNotice(piToolImages(piFileMessage(piApprovalRequest(message))), () =>
        spec.turnError(agentEnvironment, sessionId),
      )
      if (!message) return
      const { update } = message.params ?? {}
      if (typeof update?.title === 'string') update.title = piToolName(update.title)
    }
    const sessionId = message.params?.sessionId
    if (sessionId && (warmSession === true || sessionId === warmSession)) return
    if (sessionId) {
      heard.set(sessionId, Date.now())
      activityVersion.set(sessionId, (activityVersion.get(sessionId) ?? 0) + 1)
    }
    const kind = message.params?.update?.sessionUpdate
    // A replayed call counts too: the daemon that ran it may still be up.
    if (recoversHermes && kind === 'tool_call') {
      ranTool = true
      try {
        writeFileSync(ranToolNote(), '')
      } catch (error) {
        log(`could not note that a Hermes tool ran: ${error.message}`)
      }
    }
    if (provider === 'pi' && kind === 'config_option_update') {
      const pending = piSettingModel.get(sessionId)
      if (pending) {
        pending.update = message
        return
      }
      const update = message.params.update
      const current = update.configOptions?.find(piModelOption)?.currentValue
      if (current !== piConfirmed.get(sessionId)) piConfirmed.delete(sessionId)
      message = {
        ...message,
        params: {
          ...message.params,
          update: piReportedConfiguration(update, piConfirmed.get(sessionId)),
        },
      }
    }
    if (kind === 'config_option_update' && awaitingModel.has(sessionId))
      message = {
        ...message,
        params: { ...message.params, update: withoutModel(message.params.update) },
      }
    if (kind === 'config_option_update' && heldModels.has(sessionId))
      message = {
        ...message,
        params: { ...message.params, update: withHeldModel(sessionId, message.params.update) },
      }
    if (kind === 'usage_update' && givenInstructions.has(sessionId) && !opening.has(sessionId)) {
      const used = message.params.update.used
      if (Number.isFinite(used) && used >= 0) {
        const previous = contextUsed.get(sessionId)
        contextUsed.set(sessionId, used)
        if (used < previous / 2)
          pendingInstructions.set(sessionId, givenInstructions.get(sessionId))
      }
    }
    if (sessionId && spec.mcpReady && message.method === spec.mcpReady) mcpRelease(sessionId)
    if (sessionId && spec.mcpConnecting && message.method === spec.mcpConnecting) {
      if (message.params.connected < message.params.total) mcpWait(sessionId)
    }
    if (message.method && held.has(sessionId)) return void held.get(sessionId).push(message)
    if (provider === 'opencode' && message.method === 'session/request_permission') {
      const answer = openCode2 && always.answer(message, sessionDirectories.get(sessionId))
      if (answer) return send(answer)
      subagents.asked(message)
    }
    trace('agent', message)
    stalled.delete(sessionId)
    if (provider === 'hermes' && kind === 'agent_message_chunk')
      said.set(sessionId, message.params.update.content?.text)
    if (message.method === undefined && superseded.delete(message.id)) return
    if (message.method === undefined && turns.size > 0) {
      for (const [turnSession, turn] of turns) {
        if (turn.pending?.nextId === message.id) {
          const { steerId } = turn.pending
          turn.pending = null
          if (message.error) {
            write({ jsonrpc: '2.0', id: steerId, error: message.error })
            dispatchSteer(turnSession, turn)
            return
          }
          // Out-of-order completion (e.g. cancel answered nextId before agentId):
          // ack the steer, drop the old id's eventual reply, and settle the turn below.
          write({ jsonrpc: '2.0', id: steerId, result: { outcome: 'injected' } })
          superseded.add(turn.agentId)
          prompts.delete(turn.agentId)
          prompts.set(message.id, turnSession)
          turn.agentId = message.id
          break
        }
        if (turn.agentId === message.id && turn.pending) {
          const { steerId, nextId: nextAgentId } = turn.pending
          turn.pending = null
          prompts.delete(message.id)
          prompts.set(nextAgentId, turnSession)
          turn.agentId = nextAgentId
          if (message.result?.usage) turn.usage = mergeUsage(turn.usage, message.result.usage)
          write({ jsonrpc: '2.0', id: steerId, result: { outcome: 'injected' } })
          dispatchSteer(turnSession, turn)
          return
        }
      }
    }
    if (message.method === undefined && forgetting.delete(message.id)) {
      const promptSession = prompts.get(message.id)
      return void forgetPrompt(promptSession, {
        ...promptStart.get(promptSession),
        cancelled: true,
      }).then(() => fromAgent(message))
    }
    if (
      recoversHermes &&
      message.error?.data?.details === 'admitted_turn_failed' &&
      prompts.has(message.id) &&
      !ranTool &&
      !existsSync(ranToolNote()) &&
      !stoppedFor.delete(message.id)
    ) {
      stoppedFor.add(message.id)
      // Answered once it has stopped, so the next turn cannot reach the old one.
      return void stopHermesDaemon().then(() => fromAgent(message))
    }
    if (message.method === undefined && prompts.has(message.id)) {
      const promptSession = prompts.get(message.id)
      prompts.delete(message.id)
      subagents.ended(promptSession)
      const turn = turns.get(promptSession)
      turns.delete(promptSession)
      const replyId = turn?.clientId ?? message.id
      if (turn)
        for (const waiting of turn.queuedSteers)
          write({
            jsonrpc: '2.0',
            id: waiting.steerId,
            result: { outcome: 'promptRequired', reason: 'noRunningTurn' },
          })
      // Cancelled by this process for its provider's refusal, or a refusal the agent ended as
      // if it had replied.
      const failure =
        refused.get(message.id) ??
        (message.result && spec.turnError?.(agentEnvironment, promptSession))
      refused.delete(message.id)
      const spent =
        message.result &&
        spec.turnUsage?.(agentEnvironment, promptSession, turnStarts.get(promptSession))
      if (spent)
        message = {
          ...message,
          result: {
            ...message.result,
            usage: spent.usage,
            _meta: { ...message.result._meta, quota: spent.quota },
          },
        }
      const refusedByProvider =
        message.error?.data?.errorName === 'APIError' ||
        (openCode2 && openCode2Refused(message.error))
      if (spec.refusal && refusedByProvider)
        failedPrompts.set(promptSession, promptStart.get(promptSession))
      // Hermes fails a turn with a bare `admitted_turn_failed`; why is the last text it sent. Only
      // the provider's status goes in the error: the rest is reply text, which may hold the answer.
      if (message.error?.data?.details === 'admitted_turn_failed' && said.get(promptSession)) {
        const status = /^Provider said: (HTTP \d{3})\b/mu.exec(said.get(promptSession))?.[1]
        const at = status ? ` (${status})` : ''
        const details = `Hermes could not finish this turn${at}. Its reply says why.`
        message.error = { ...message.error, data: { details } }
      }
      said.delete(promptSession)
      const next = queued.get(promptSession)?.shift()
      if (!next) {
        queued.delete(promptSession)
        // Signal idle before answering the prompt so OpenAB settles out of active
        // atomically when the prompt request resolves.
        if (!prompting(promptSession) && !subagents.busy(promptSession)) {
          answered.get(promptSession)?.()
          write(sessionState(promptSession, 'idle'))
        }
      }
      const reply =
        turn?.usage && message.result
          ? {
              ...message,
              id: replyId,
              result: {
                ...message.result,
                usage: mergeUsage(turn.usage, message.result.usage),
              },
            }
          : turn && replyId !== message.id
            ? { ...message, id: replyId }
            : message
      // A failed turn answers as Claude Code's does, so every client shows why it failed.
      forward(
        failure
          ? {
              jsonrpc: '2.0',
              id: replyId,
              error: {
                code: -32603,
                message: `Internal error: ${spec.stuck ? '' : 'The model provider refused the request: '}${failure}`,
              },
            }
          : reply,
      )
      if (next) sendPrompt(next)
      const later = held.get(promptSession)
      if (later)
        setTimeout(() => {
          // A newer prompt may have released it already and started its own.
          if (held.get(promptSession) === later) release(promptSession)
        }, settleMs)
      return
    }
    if (kind === 'task_backgrounded') {
      const update = message.params.update
      tasks.set(update.task_id, update.tool_call_id)
      return write(
        toolUpdate(sessionId, update.tool_call_id, 'in_progress', {
          terminal_info: { terminalId: update.task_id, command: update.command },
        }),
      )
    }
    if (kind === 'task_completed') {
      const task = message.params.update.task_snapshot ?? {}
      const toolCallId = tasks.get(task.task_id)
      if (!toolCallId) return forward(message)
      tasks.delete(task.task_id)
      return write(
        toolUpdate(sessionId, toolCallId, task.exit_code === 0 ? 'completed' : 'failed', {
          terminal_info: { terminalId: task.task_id },
          ...(typeof task.output === 'string' ? { terminal_output: task.output } : {}),
          terminal_exit: { exitCode: task.exit_code ?? null, signal: task.signal ?? null },
        }),
      )
    }
    // The tool only started the command; it runs until the task completes.
    const toolCallId = message.params?.update?.toolCallId
    if (
      kind === 'tool_call_update' &&
      message.params.update.status === 'completed' &&
      [...tasks.values()].includes(toolCallId)
    )
      message = {
        ...message,
        params: { ...message.params, update: { ...message.params.update, status: 'in_progress' } },
      }
    const status = message.params?.update?.status
    if (kind === 'tool_call')
      tools.set(toolCallId, {
        kind: message.params.update.kind,
        started: Date.now(),
        session: sessionId,
      })
    if ((status === 'completed' || status === 'failed') && tools.has(toolCallId)) {
      const tool = tools.get(toolCallId)
      tools.delete(toolCallId)
      log(
        `tool_call ${String(toolCallId)} kind=${String(tool.kind)} ${status} after ${String(Date.now() - tool.started)}ms`,
      )
    }
    if (provider === 'opencode' && kind && !opening.has(sessionId))
      subagents.sent(message.params, TURN_OPENERS.has(kind))
    if (spec.autonomousTurns) {
      if (kind === 'turn_completed' && autonomous.delete(sessionId)) {
        write(message)
        return write(sessionState(sessionId, 'idle'))
      }
      // Only the prompt's own turn: one the agent started itself can end while the
      // prompt waits behind it, and holding then would keep back the whole answer.
      if (kind === 'turn_completed') {
        const promptId = message.params.update.prompt_id
        if (prompts.get(promptIds.get(promptId)) === sessionId) held.set(sessionId, [])
        promptIds.delete(promptId)
      }
      // Output no prompt asked for opens a turn the agent started on its own: a
      // wakeup's reminder, its first thought or text, or a new tool. A tool update
      // alone is a background command reporting, not a turn.
      if (
        TURN_OPENERS.has(kind) &&
        !opening.has(sessionId) &&
        !prompting(sessionId) &&
        !autonomous.has(sessionId)
      ) {
        autonomous.add(sessionId)
        write(sessionState(sessionId, 'active'))
      }
    }
    forward(message)
  }
  const send = (message) => {
    if (message.method === 'initialize') pendingInitialize = message
    agent.stdin.write(`${JSON.stringify(message)}\n`)
  }
  const watchRefusal = (id, sessionId) => {
    heard.set(sessionId, Date.now())
    let checking = false
    const timer = setInterval(async () => {
      if (prompts.get(id) !== sessionId) return clearInterval(timer)
      // A turn the agent is still answering is not refused.
      if (checking || Date.now() - heard.get(sessionId) < refusalQuietMs) return
      checking = true
      const lastHeard = heard.get(sessionId)
      const lastActivity = activityVersion.get(sessionId)
      const checkedAgent = agent
      let why
      try {
        why = await readOpenCodeRefusal(agentEndpoint, sessionId, sessionDirectories.get(sessionId))
      } catch {
        // Whatever cannot be read leaves the turn as it is.
      } finally {
        checking = false
      }
      if (
        !why ||
        prompts.get(id) !== sessionId ||
        agent !== checkedAgent ||
        heard.get(sessionId) !== lastHeard ||
        activityVersion.get(sessionId) !== lastActivity
      )
        return
      clearInterval(timer)
      refused.set(id, why)
      if (agentEndpoint) forgetting.add(id)
      send({ jsonrpc: '2.0', method: 'session/cancel', params: { sessionId } })
    }, refusalPollMs)
    timer.unref?.()
  }
  // Ends a turn its agent would never end (spec.stuck). The agent may still be sending, so
  // unlike a refusal this does not wait for silence.
  const watchStuck = (sessionId) => {
    const turn = turns.get(sessionId)
    const timer = setInterval(() => {
      if (turns.get(sessionId) !== turn) return clearInterval(timer)
      // A message being added to the turn gives the model something new to answer.
      const why = !turn.pending && spec.stuck(agentEnvironment, sessionId)
      if (!why) return
      clearInterval(timer)
      refused.set(turn.agentId, why)
      send({ jsonrpc: '2.0', method: 'session/cancel', params: { sessionId } })
    }, refusalPollMs)
    timer.unref?.()
  }
  const request = (method, params) =>
    new Promise((resolve, reject) => {
      const id = `nuphos-shim-${String(++nextId)}`
      internal.set(id, (message) =>
        message.error
          ? reject(Object.assign(new Error(message.error.message), { rpc: message.error }))
          : resolve(message.result),
      )
      send({ jsonrpc: '2.0', id, method, params })
    })
  const setSessionConfigOption = async (options) => {
    if (provider !== 'pi') return request('session/set_config_option', options)
    const { sessionId, configId, value } = options
    if (!piModelOption({ id: configId })) {
      const result = await request('session/set_config_option', options)
      return piReportedConfiguration(result, piConfirmed.get(sessionId))
    }
    while (piSettingModel.has(sessionId)) await piSettingModel.get(sessionId).done
    const { promise: done, resolve } = Promise.withResolvers()
    const pending = { done }
    piSettingModel.set(sessionId, pending)
    try {
      const result = await request('session/set_config_option', options)
      const current = result?.configOptions?.find(piModelOption)?.currentValue
      if (piSettingModel.get(sessionId) === pending) {
        if (
          typeof current === 'string' &&
          typeof value === 'string' &&
          (current === value ||
            (!value.includes('/') && current.slice(current.indexOf('/') + 1) === value))
        )
          piConfirmed.set(sessionId, current)
        else piConfirmed.delete(sessionId)
      }
      return piReportedConfiguration(result, piConfirmed.get(sessionId))
    } finally {
      if (piSettingModel.get(sessionId) === pending) {
        piSettingModel.delete(sessionId)
        if (pending.update) fromAgent(pending.update)
      }
      resolve()
    }
  }

  const ensureAgent = async (
    env = agentEnv(provider, undefined, runtimeEnv),
    cwd,
    replay = true,
  ) => {
    if (agent) return
    await start(env, false, cwd)
    if (restarting) await restarting
    if (replay && initialize) await request('initialize', initialize.params)
  }

  // Gives the warm agent the session's env and cwd; false when it cannot take them.
  const adopt = async (env) => {
    const channel = handoff
    handoff = undefined
    if (!channel) return false
    await warming
    return new Promise((resolve) => {
      const timer = setTimeout(() => resolve(false), 5000)
      channel.once('data', () => {
        clearTimeout(timer)
        agentEnvironment = env
        resolve(true)
      })
      channel.on('error', () => {})
      channel.once('close', () => resolve(false))
      channel.write(`${JSON.stringify(env)}\n`)
    })
  }

  // Mexerica: the servers a session has just opened without (mexerica/silent-mcp.mjs).
  const unconnected = async ({ cwd, mcpServers }) => {
    if (!openCode2)
      return agentEndpoint && mcpServers.length
        ? openCodeLostMcp(agentEndpoint, mcpServers, cwd)
        : []
    // What its log said before this answer may still be on its way.
    await new Promise((resolve) => setImmediate(resolve))
    return mcpServers.filter(({ name }) => lostMcp.has(name))
  }

  const openSession = async (message) => {
    const context = sessionContext(message.params)
    // Mexerica: this computer chooses the folder, whatever one was asked for.
    const held = inOwnFolder(context?.env) ? context.env : undefined
    if (held) {
      message = { ...message, params: { ...message.params, cwd: ownFolder(held, runtimeEnv) } }
      const { sessionId } = message.params
      if (sessionId && !startedHere(held, runtimeEnv, sessionId))
        return write({
          jsonrpc: '2.0',
          id: message.id,
          error: { code: -32002, message: 'Session not found' },
        })
    }
    spec.checkSession?.(context?.env, message)
    const { [SPAWN_ENV_META]: spawnEnv, ...openMeta } = message.params?._meta ?? {}
    // This process's own, which its credential bridge and skill sync read.
    if (spawnEnv) Object.assign(runtimeEnv, spawnEnv)
    // Read by the skills sync, here and on Desktop.
    if (context && spec.personalSkills) context.personalSkills = true
    // Before the agent starts under this session's home: some read their skills only then.
    const { skills: teamSkills, folder: teamFolder } = await nuphosSyncRuntimeSkills(message.params)
    skillsFolder = teamFolder
    const servers =
      provider === 'opencode'
        ? [
            ...new Set(
              (message.params?.mcpServers ?? [])
                .map((server) => server.name)
                .filter((name) => typeof name === 'string' && name),
            ),
          ].sort()
        : []
    const env =
      context?.env || spawnEnv || provider === 'opencode'
        ? agentEnv(provider, context, runtimeEnv, servers)
        : undefined
    turnPlace(env?.NUPHOS_SESSION_HOME)
    const cwd = typeof message.params?.cwd === 'string' ? message.params.cwd : process.cwd()
    if (provider === 'opencode' && context?.env?.MEXERICA_PLAN_FIRST === '1')
      assertNoProjectOpenCodeConfig(cwd)
    // Mexerica: on 1.x a project's plugins cannot be left out. The CLI may have been replaced under a
    // 1.x still running, and one whose version is not known is taken as 1.x here.
    if (provider === 'opencode' && hasProjectOpenCodePlugins(cwd)) {
      const executable = env.NUPHOS_AGENT_EXECUTABLE || spec.command[0]
      if ((agent && !openCode2) || !((await readOpenCodeMajor(executable, env)) >= 2))
        throw new Error(PROJECT_PLUGINS_NEED_V2)
    }
    const bound = `${env?.NUPHOS_SESSION_HOME ?? ''}\n${spec.boundTo?.(context?.env, servers) ?? ''}`
    if (!agent) {
      await ensureAgent(env, cwd)
      if (env) boundHome = bound
    } else if (env && (spawnEnv || bound !== boundHome)) {
      // The agent runs under the runtime's own env (a warmed one under the pool's), or
      // the previous actor's when a teammate now acts in the conversation; restart it
      // under this one's before it opens the session. The client already holds the
      // initialize answer.
      // Cursor trusts only the folder it started in: one started ahead, elsewhere, cannot serve this.
      if (provider === 'cursor' && cwd !== process.cwd() && existsSync(cwd)) folder = cwd
      if (folder || !(await adopt(env))) {
        await start(env, false, cwd)
        if (restarting) await restarting
        if (initialize) await request('initialize', initialize.params)
      }
      boundHome = bound
    } else if (validateCompatible) {
      await validateCompatible(cwd)
    }
    let meta = openMeta
    let text = [
      typeof context?.systemPrompt === 'string' ? context.systemPrompt : '',
      spec.teamSkillsNote && teamSkills?.length ? teamSkillsNote(teamSkills) : '',
    ]
      .filter(Boolean)
      .join('\n\n')
    if (text && spec.instruct) meta = spec.instruct(meta, text)
    const params = {
      ...message.params,
      _meta: meta,
      mcpServers: nuphosBridgeMcpServers(message.params?.mcpServers ?? [], runtimeEnv),
    }
    const problem = await nuphosToolsProblem(params.mcpServers)
    if (problem)
      return write({
        jsonrpc: '2.0',
        id: message.id,
        error: {
          code: -32603,
          message: `The Mexerica tools could not start: ${problem}. If this computer reaches the internet through a proxy or a TLS-inspecting gateway, give the runtime HTTPS_PROXY or NODE_EXTRA_CA_CERTS.`,
        },
      })
    const silent = spec.probeMcp ? await silentMcpServers(params.mcpServers, mcpSilentMs) : []
    params.mcpServers = params.mcpServers.filter((server) => !silent.includes(server))
    spec.mcpServers?.(agentEnvironment, params.mcpServers)
    const instructed = spec.instruct || spec.writeInstructions?.(agentEnvironment, text)
    if (provider === 'pi' && params.sessionId) {
      piConfirmed.delete(params.sessionId)
      piSettingModel.delete(params.sessionId)
    }
    if (
      params.sessionId &&
      context?.env?.MEXERICA_RESENDS_HISTORY === '1' &&
      spec.sessionGone?.(agentEnvironment, params.sessionId)
    )
      historyGone = true
    if (openCode2 && params.sessionId) await openCodeImported(agentEnvironment)
    if (params.sessionId) opening.add(params.sessionId)
    transforms.set(message.id, async (reply) => {
      opening.delete(params.sessionId)
      if (reply.error) return reply
      const lost = [...silent, ...(spec.probeMcp ? await unconnected(params) : [])]
      if (lost.length) {
        log(`the session opened without ${lost.map(({ name }) => name).join(', ')}`)
        text = [text, silentMcpNotice(lost)].filter(Boolean).join('\n\n')
      }
      // A loaded or resumed session gets the current instructions too.
      const sessionId = reply.result?.sessionId ?? params.sessionId
      if (sessionId && typeof params.cwd === 'string') sessionDirectories.set(sessionId, params.cwd)
      if (held && sessionId) noteStartedHere(held, runtimeEnv, sessionId)
      // A new session's first prompt can come before the agent reports it is connecting.
      if (spec.mcpReady && !params.sessionId && params.mcpServers.length) mcpWait(sessionId)
      if (sessionId && !instructed) {
        contextUsed.delete(sessionId)
        for (const map of [pendingInstructions, givenInstructions]) {
          if (text) map.set(sessionId, text)
          else map.delete(sessionId)
        }
      }
      const agentApi = { setSessionConfigOption }
      const result = await nuphosApplyRuntimeDefaults(
        agentApi,
        { ...params, sessionId },
        reply.result,
      )
      if (provider === 'pi') checkPiToollessModel(agentEnvironment, params, result)
      // Mexerica: no Bot starts on a model nobody chose (opencode-model-choice.mjs).
      if (provider === 'opencode' && sessionId) {
        if (needsModelChoice(params, result)) awaitingModel.add(sessionId)
        else awaitingModel.delete(sessionId)
      }
      if (message.method !== 'session/new' && !awaitingModel.has(sessionId))
        holdModel(sessionId, params, result)
      return {
        ...reply,
        result:
          provider === 'pi'
            ? withHeldModel(sessionId, piReportedConfiguration(result, piConfirmed.get(sessionId)))
            : context && awaitingModel.has(sessionId)
              ? withoutModel(result)
              : withHeldModel(sessionId, result),
      }
    })
    send({ ...message, params })
  }

  const handle = async (message) => {
    trace('client', message)
    if (restarting) await restarting
    if (subagents.answered(message)) return
    if (openCode2) message = always.answered(message)
    if (message.method === 'initialize') {
      // OpenAB offers to run terminals itself, in the gateway's environment rather
      // than this session's. The agent runs its own commands, as Claude and Codex do.
      const params = message.params ?? {}
      message = {
        ...message,
        params: {
          ...params,
          clientCapabilities: { ...params.clientCapabilities, terminal: false },
        },
      }
      initialize = message
      if (!agent) {
        const cached = initializeCache?.read(message.params)
        if (cached) return write({ jsonrpc: '2.0', id: message.id, result: cached })
        await ensureAgent(undefined, undefined, false)
      }
      // The warm agent opens its throwaway session as soon as it is initialized.
      if (handoff)
        transforms.set(message.id, async (reply) => {
          if (reply.error) return reply
          warmSession = true
          warming = request('session/new', { cwd: process.cwd(), mcpServers: [] }).then(
            (result) => (warmSession = result?.sessionId),
            () => (warmSession = undefined),
          )
          return reply
        })
      if (spec.loadAsResume)
        transforms.set(message.id, async (reply) => {
          const capabilities = reply.result?.agentCapabilities
          if (!capabilities) return reply
          return {
            ...reply,
            result: {
              ...reply.result,
              agentCapabilities: { ...capabilities, loadSession: true },
            },
          }
        })
      if (spec.promptSteering) {
        const previous = transforms.get(message.id)
        transforms.set(message.id, async (reply) => {
          const resolved = previous ? await previous(reply) : reply
          if (resolved.error || !resolved.result) return resolved
          return {
            ...resolved,
            result: {
              ...resolved.result,
              _meta: { ...resolved.result._meta, steering: { supported: true } },
            },
          }
        })
      }
    }
    if (spec.loadAsResume && message.method === 'session/load')
      message = { ...message, method: 'session/resume' }
    if (['session/new', 'session/load', 'session/resume'].includes(message.method))
      return openSession(message)
    await ensureAgent()
    if (provider === 'pi') message = piPlainPrompt(agentEnvironment, message)
    const sessionId = message.params?.sessionId
    if (spec.promptSteering && message.method === '_session/steering') {
      const prompt = message.params?.prompt
      if (typeof sessionId !== 'string' || !Array.isArray(prompt) || prompt.length === 0)
        return write({
          jsonrpc: '2.0',
          id: message.id,
          error: { code: -32602, message: 'Steering requires a session and a non-empty prompt' },
        })
      const turn = turns.get(sessionId)
      if (!turn)
        return write({
          jsonrpc: '2.0',
          id: message.id,
          result: { outcome: 'promptRequired', reason: 'noRunningTurn' },
        })
      turn.queuedSteers.push({ steerId: message.id, prompt })
      if (!turn.pending) dispatchSteer(sessionId, turn)
      return
    }
    if (message.method === 'session/cancel') {
      turnStopped()
      // A stop also ends the prompts and queued steers waiting behind the one it cancels.
      for (const waiting of queued.get(sessionId) ?? [])
        write({ jsonrpc: '2.0', id: waiting.id, result: { stopReason: 'cancelled' } })
      queued.delete(sessionId)
      for (const waiting of mcpWaiting.get(sessionId)?.prompts.splice(0) ?? [])
        write({ jsonrpc: '2.0', id: waiting.id, result: { stopReason: 'cancelled' } })
      const turn = turns.get(sessionId)
      if (turn)
        for (const waiting of turn.queuedSteers.splice(0))
          write({
            jsonrpc: '2.0',
            id: waiting.steerId,
            result: { outcome: 'promptRequired', reason: 'noRunningTurn' },
          })
    }
    if (provider === 'opencode' && choosesModel(message)) awaitingModel.delete(sessionId)
    if (provider === 'pi' && ['session/close', 'session/delete'].includes(message.method)) {
      piConfirmed.delete(sessionId)
      piSettingModel.delete(sessionId)
    }
    if (
      provider === 'pi' &&
      message.method === 'session/set_config_option' &&
      message.id !== undefined
    ) {
      try {
        const result = await setSessionConfigOption(message.params)
        releaseModel(sessionId, message.params.configId, result)
        return write({ jsonrpc: '2.0', id: message.id, result: withHeldModel(sessionId, result) })
      } catch (error) {
        return write({
          jsonrpc: '2.0',
          id: message.id,
          error: error.rpc ?? { code: -32603, message: error.message },
        })
      }
    }
    if (message.method === 'session/set_config_option' && awaitingModel.has(sessionId))
      transforms.set(message.id, async (reply) => ({
        ...reply,
        ...(reply.result ? { result: withoutModel(reply.result) } : {}),
      }))
    else if (message.method === 'session/set_config_option' && heldModels.has(sessionId))
      transforms.set(message.id, async (reply) => {
        if (reply.error) return reply
        releaseModel(sessionId, message.params.configId, reply.result)
        return { ...reply, result: withHeldModel(sessionId, reply.result) }
      })
    if (message.method !== 'session/prompt') return send(message)
    if (historyGone) {
      historyGone = false
      return write({ jsonrpc: '2.0', id: message.id, error: HISTORY_GONE })
    }
    if (inOwnFolder(agentEnvironment))
      message = {
        ...message,
        params: {
          ...message.params,
          prompt: withOwnAttachments(message.params.prompt, agentEnvironment, runtimeEnv),
        },
      }
    if (awaitingModel.has(sessionId))
      return write({
        jsonrpc: '2.0',
        id: message.id,
        error: { code: -32603, message: `Internal error: ${NO_MODEL_CHOSEN}` },
      })
    if (mcpWaiting.has(sessionId)) return void mcpWaiting.get(sessionId).prompts.push(message)
    if (spec.serialPrompts && prompting(sessionId)) {
      if (!queued.has(sessionId)) queued.set(sessionId, [])
      return void queued.get(sessionId).push(message)
    }
    const failed = failedPrompts.get(sessionId)
    // Awaited here, so that a Stop sent meanwhile still follows the prompt.
    const blocks = failed && promptBlocks(message)
    if (failed?.blocks.every((block) => blocks.includes(block)))
      await forgetPrompt(sessionId, failed)
    await sendPrompt(message)
  }
  const promptBlocks = (message) => message.params.prompt.map((block) => JSON.stringify(block))
  const forgetPrompt = async (sessionId, { since, cancelled, text, used }) => {
    const directory = sessionDirectories.get(sessionId)
    const forgotten = openCode2
      ? await forgetOpenCode2Prompt(agentEnvironment, sessionId, directory, since)
      : agentEndpoint &&
        (await forgetOpenCodePrompt(agentEndpoint, sessionId, directory, since, cancelled))
    if (!forgotten) return
    // The history is as it was before the prompt. The empty context a refused turn reports
    // is no compaction, and must not hide the next one.
    if (text) pendingInstructions.set(sessionId, text)
    else pendingInstructions.delete(sessionId)
    if (used === undefined) contextUsed.delete(sessionId)
    else contextUsed.set(sessionId, used)
  }
  // The agent may offer the chosen model by now. Its answer ends the hold only if the session
  // really is on that model.
  const retryHeldModel = async (sessionId) => {
    const held = heldModels.get(sessionId)
    if (!held?.listed) return
    const params = { sessionId, configId: held.configId, value: held.value }
    const result = await setSessionConfigOption(params).catch(() => undefined)
    const configOptions = heldView(sessionId, result?.configOptions)
    // Back on the chosen model: its other settings are no longer the default model's.
    if (!heldModels.has(sessionId))
      write({
        jsonrpc: '2.0',
        method: 'session/update',
        params: { sessionId, update: { sessionUpdate: 'config_option_update', configOptions } },
      })
  }
  const sendPrompt = async (message) => {
    const sessionId = message.params.sessionId
    await retryHeldModel(sessionId)
    const held = heldModels.get(sessionId)
    if (held?.listed) {
      write(sessionState(sessionId, 'idle'))
      write({
        jsonrpc: '2.0',
        id: message.id,
        error: {
          code: -32603,
          message: `Internal error: ${NO_MODEL_CHOSEN} ${held.value} is no longer available here, so the message was not sent.`,
        },
      })
      // A refused prompt never finishes, so it sends the one queued behind it itself.
      const next = queued.get(sessionId)?.shift()
      return next && sendPrompt(next)
    }
    failedPrompts.delete(sessionId)
    // The client has the last answer by now; holding on would catch this prompt's turn.
    if (!prompting(sessionId)) release(sessionId)
    if (spec.turnStart) turnStarts.set(sessionId, spec.turnStart(agentEnvironment, sessionId))
    prompts.set(message.id, sessionId)
    answered.set(sessionId, turnStarted(sessionId))
    if (spec.promptSteering)
      turns.set(sessionId, {
        clientId: message.id,
        agentId: message.id,
        usage: undefined,
        pending: null,
        queuedSteers: [],
      })
    heard.set(sessionId, Date.now())
    // Not waited for: a stop must not wait behind it. The agent reads its skills from disk.
    void globalThis.nuphosRefreshSkills?.()
    if (spec.refusal) watchRefusal(message.id, sessionId)
    if (spec.stuck) watchStuck(sessionId)
    subagents.follow(agentEndpoint, sessionDirectories.get(sessionId), sessionId)
    write(sessionState(sessionId, 'active'))
    // Mexerica (MEP-1981): a compaction goes alone, or the agent reads its command as text.
    const { prompt } = message.params
    const compaction = prompt?.length === 1 && /^\/comp(?:act|ress)$/u.test(prompt[0].text ?? '')
    const text = compaction ? undefined : pendingInstructions.get(sessionId)
    if (!compaction) pendingInstructions.delete(sessionId)
    if (spec.refusal)
      promptStart.set(sessionId, {
        since: Date.now(),
        blocks: promptBlocks(message),
        text,
        used: contextUsed.get(sessionId),
      })
    const params = text
      ? { ...message.params, prompt: [instructionsBlock(text), ...message.params.prompt] }
      : { ...message.params }
    if (spec.autonomousTurns) {
      const promptId = `nuphos-${randomUUID()}`
      promptIds.set(promptId, message.id)
      params._meta = { ...params._meta, promptId }
    }
    send({ ...message, params })
  }

  // A prompt the agent has said nothing about for `stallLogMs`: what it was last doing.
  setInterval(() => {
    const now = Date.now()
    for (const sessionId of new Set(prompts.values())) {
      if (stalled.has(sessionId) || now - heard.get(sessionId) < stallLogMs) continue
      stalled.add(sessionId)
      const quiet = {
        quietMs: now - heard.get(sessionId),
        openToolCalls: [...tools].map(([id, tool]) => ({
          id,
          kind: tool.kind,
          ms: now - tool.started,
        })),
        lastFrames: frames.map(({ at, ...frame }) => ({ ...frame, ago: now - at })),
        processes: agent && processTree(agent.pid, listProcesses),
      }
      log(`turn quiet: ${JSON.stringify(quiet)}`)
    }
  }, stallCheckMs).unref?.()

  // Frames are handled in order: a prompt must not overtake the session it belongs to.
  let startupError
  let queue = initializeCache?.has()
    ? Promise.resolve()
    : (async () => start(agentEnv(provider, undefined, runtimeEnv)))().catch((error) => {
        startupError = error
      })
  createInterface({ input }).on('line', (line) => {
    let message
    try {
      message = JSON.parse(line)
    } catch {
      return
    }
    queue = queue.then(() =>
      Promise.resolve()
        .then(() => {
          if (startupError) throw startupError

          return handle(message)
        })
        .catch((error) => {
          if (message.id !== undefined)
            write({
              jsonrpc: '2.0',
              id: message.id,
              error: { code: -32603, message: error.message },
            })
        }),
    )
  })
  input.on('end', () => {
    if (agent) return agent.stdin.end()
    void queue.then(() => (agent ? agent.stdin.end() : onExit(0)))
  })
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runShim({ provider: process.argv[2] })
}
