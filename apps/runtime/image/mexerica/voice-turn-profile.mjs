// Mexerica: the voice turn profile of the ordinary Claude Code runtime (image stage claude-code).
// A session whose env asks for it (MEXERICA_VOICE_TURN=1) runs a turn started from a live call.
// Nobody proved who spoke, so the turn keeps the Bot's tools and MCP servers but nothing of what
// would let it act unasked: no tool is allowed beforehand, the runtime's and the project's
// settings are not read (their allow rules, modes, hooks and servers), nothing the session sends
// as options is taken but the request for the profile itself, the query runs with the options
// the adapter builds and no other (VOICE_TURN_OPTIONS), it runs in a new empty folder of its own
// that is removed when it ends, never in the folder the session names, its process gets a short
// list of environment variables and no other (VOICE_TURN_ENVIRONMENT), no shell is offered, the
// mode is the default
// one and cannot be changed, an answer to a permission request stands for that call only, and the
// session is new every time, never resumed, loaded or forked. Every other session keeps the
// adapter as it was. Applied after whatsapp-turn-profile.mjs; the runtime reports it on
// initialize through the adapter version (Dockerfile).
import {
  mkdtempSync as mexericaVoiceMkdtemp,
  lstatSync as mexericaVoiceLstat,
  readdirSync as mexericaVoiceReaddir,
  readFileSync,
  rmSync as mexericaVoiceRm,
  writeFileSync,
} from 'node:fs'
import { tmpdir as mexericaVoiceTmpdir } from 'node:os'
import { join as mexericaVoiceJoin } from 'node:path'
import { pathToFileURL } from 'node:url'

export const VOICE_TURN_ENV = 'MEXERICA_VOICE_TURN'

/** Sessions opened with the profile, so none is reopened or reconfigured even without the flag. */
const mexericaVoiceTurnSessions = (globalThis.mexericaVoiceTurnSessions ??= new Set())

/** The folders made for voice sessions: by path while they open, by session once they run. */
const mexericaVoiceTurnPlaces = (globalThis.mexericaVoiceTurnPlaces ??= new Map())

export function mexericaVoiceSweep(root) {
  if (typeof process.getuid !== 'function') return
  for (const name of mexericaVoiceReaddir(root)) {
    const match = /^mexerica-voice-turn-(\d+)-[a-zA-Z0-9]{6}$/u.exec(name)
    if (!match) continue
    const pid = Number(match[1])
    if (!Number.isSafeInteger(pid) || pid <= 1) continue
    try {
      process.kill(pid, 0)
      continue
    } catch (error) {
      if (error.code !== 'ESRCH') continue
    }
    const path = mexericaVoiceJoin(root, name)
    try {
      const entry = mexericaVoiceLstat(path)
      if (entry.isDirectory() && entry.uid === process.getuid() && (entry.mode & 0o777) === 0o700)
        mexericaVoiceRm(path, { recursive: true, force: true })
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
    }
  }
}

/**
 * Where a voice session runs: a new folder, empty and its own, whatever folder the session named.
 * Who spoke was not proven, so nothing of the Bot's own folder is there to be read. A folder that
 * cannot be made empty opens no session.
 */
export function mexericaVoiceTurnPlace(params) {
  const cwd = mexericaVoiceMkdtemp(
    mexericaVoiceJoin(mexericaVoiceTmpdir(), `mexerica-voice-turn-${process.pid}-`),
  )

  if (mexericaVoiceReaddir(cwd).length > 0) throw new Error('A voice turn runs in an empty folder.')
  mexericaVoiceTurnPlaces.set(cwd, cwd)
  if (!globalThis.mexericaVoiceTurnSwept) {
    globalThis.mexericaVoiceTurnSwept = true
    process.on('exit', () => {
      for (const place of mexericaVoiceTurnPlaces.values())
        mexericaVoiceRm(place, { recursive: true, force: true })
    })
  }
  const { additionalDirectories, ...kept } = params
  const { additionalRoots, ...meta } = kept._meta ?? {}

  return { ...kept, cwd, _meta: meta }
}

/** Removes the folder of a voice session that ended. */
export function mexericaVoiceTurnLeave(sessionId) {
  const place = mexericaVoiceTurnPlaces.get(sessionId)

  if (!place) return
  mexericaVoiceTurnPlaces.delete(sessionId)
  mexericaVoiceTurnPlaces.delete(place)
  mexericaVoiceRm(place, { recursive: true, force: true })
}

export function mexericaVoiceLeaveOpening(cwd) {
  for (const [key, place] of mexericaVoiceTurnPlaces) {
    if (place === cwd) mexericaVoiceTurnLeave(key)
  }
}

/**
 * Every environment variable the process of a voice turn gets: what it needs to start, to reach
 * the model as the runtime is signed in or routed, and the profile's own flag. One that is not
 * here is not passed, whatever the runtime's own process holds.
 */
export const VOICE_TURN_ENVIRONMENT = [
  'PATH',
  'HOME',
  'USER',
  'LOGNAME',
  'LANG',
  'LC_ALL',
  'TZ',
  'TMPDIR',
  'HTTPS_PROXY',
  'HTTP_PROXY',
  'NO_PROXY',
  'NODE_EXTRA_CA_CERTS',
  'SSL_CERT_FILE',
  'CLAUDE_CONFIG_DIR',
  'CLAUDE_CODE_OAUTH_TOKEN',
  'ANTHROPIC_API_KEY',
  'ANTHROPIC_AUTH_TOKEN',
  'ANTHROPIC_BASE_URL',
  'ANTHROPIC_CUSTOM_HEADERS',
  'ANTHROPIC_BEDROCK_BASE_URL',
  'ANTHROPIC_VERTEX_BASE_URL',
  'ANTHROPIC_VERTEX_PROJECT_ID',
  'AWS_BEARER_TOKEN_BEDROCK',
  'AWS_REGION',
  'CLOUD_ML_REGION',
  'CLAUDE_CODE_USE_BEDROCK',
  'CLAUDE_CODE_USE_VERTEX',
  'CLAUDE_CODE_EMIT_SESSION_STATE_EVENTS',
  'CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC',
  'ENABLE_CLAUDEAI_MCP_SERVERS',
  VOICE_TURN_ENV,
]

/** Only these native tools are available; shell, subagents and unknown tools are absent. */
export const VOICE_TURN_TOOLS = ['Read', 'Glob', 'Grep', 'Write', 'Edit', 'ToolSearch']

export function mexericaVoiceTurnAsked(params) {
  return params?._meta?.claudeCode?.options?.env?.[VOICE_TURN_ENV] === '1'
}

export function mexericaVoiceTurn(params) {
  return (
    mexericaVoiceTurnAsked(params) ||
    (typeof params?.sessionId === 'string' &&
      (globalThis.mexericaVoiceTurnSessions ?? new Set()).has(params.sessionId))
  )
}

/**
 * What the adapter takes of the options a session sends: for a voice turn, the request for the
 * profile and nothing else. No option of the session's and none of its environment.
 */
export function mexericaVoiceTurnOwnOptions(options) {
  return options?.env?.[VOICE_TURN_ENV] === '1' ? { env: { [VOICE_TURN_ENV]: '1' } } : options
}

/**
 * Every option a voice turn's query may run with: the ones the adapter builds for any session and
 * the ones the profile sets. One that is not here is dropped, an option added later included.
 */
export const VOICE_TURN_OPTIONS = [
  'systemPrompt',
  'thinking',
  'promptSuggestions',
  'includePartialMessages',
  'forwardSubagentText',
  'env',
  'cwd',
  'sessionId',
  'abortController',
  'pathToClaudeCodeExecutable',
  'mcpServersDelivery',
  'canUseTool',
  'onElicitation',
  'onUserDialog',
  'supportedDialogKinds',
  'hooks',
  'tools',
  'disallowedTools',
  'mcpServers',
  'strictMcpConfig',
  'allowedTools',
  'settingSources',
  'settings',
  'extraArgs',
  'permissionMode',
  'allowDangerouslySkipPermissions',
  'agents',
  'plugins',
  'additionalDirectories',
  'persistSession',
]

/** The options a voice turn's query runs with, whatever the session or the runtime asked for. */
export function mexericaVoiceTurnProfile(options, params, sessionId) {
  if (options.resume !== undefined || options.forkSession)
    throw new Error('A voice turn starts a new session every time.')
  if (!mexericaVoiceTurnSessions.has(sessionId) && !mexericaVoiceTurnAsked(params))
    throw new Error('A turn names its profile when its session opens.')
  // Only in a folder made here for a voice session, and one session in each.
  if (mexericaVoiceTurnPlaces.get(sessionId) !== options.cwd) {
    if (mexericaVoiceTurnPlaces.get(options.cwd) !== options.cwd)
      throw new Error('A voice turn runs in an empty folder.')
    mexericaVoiceTurnPlaces.delete(options.cwd)
  }
  mexericaVoiceTurnPlaces.set(sessionId, options.cwd)
  mexericaVoiceTurnSessions.add(sessionId)
  for (const name of Object.keys(options))
    if (!VOICE_TURN_OPTIONS.includes(name)) delete options[name]
  // Only the servers the session itself names: none from its options, the settings or the project.
  const named = new Set((params.mcpServers ?? []).map((server) => server?.name))
  options.mcpServers = Object.fromEntries(
    Object.entries(options.mcpServers ?? {}).filter(([name]) => named.has(name)),
  )
  options.strictMcpConfig = true
  options.allowedTools = []
  options.settingSources = []
  options.permissionMode = 'default'
  options.allowDangerouslySkipPermissions = false
  options.agents = {}
  options.plugins = []
  options.additionalDirectories = []
  options.persistSession = false
  options.env = Object.fromEntries(
    VOICE_TURN_ENVIRONMENT.filter((name) => typeof options.env?.[name] === 'string').map((name) => [
      name,
      options.env[name],
    ]),
  )
  options.env.CLAUDE_CODE_DISABLE_AUTO_MEMORY = '1'
  options.tools = [...VOICE_TURN_TOOLS]
  // Flags and settings are another way to allow beforehand: the flag the adapter itself needs,
  // and of the settings only what names the models.
  options.extraArgs = { 'replay-user-messages': '' }
  const { modelOverrides, availableModels } =
    options.settings && typeof options.settings === 'object' ? options.settings : {}
  options.settings = {
    ...(modelOverrides && { modelOverrides }),
    ...(availableModels && { availableModels }),
  }

  return options
}

/** A voice turn's permission answers are for this call only: no rule saved, no mode changed. */
export function mexericaVoiceTurnPermission(result) {
  if (result.behavior !== 'allow') return result
  const { updatedPermissions, ...once } = result

  return { ...once, decisionClassification: 'user_temporary' }
}

const REFUSE_REOPEN =
  "    if (mexericaVoiceTurn(params)) throw new Error('A voice turn starts a new session every time.');\n"

const REFUSE_RECONFIGURE =
  "    if (mexericaVoiceTurn(params)) throw new Error('A voice turn keeps its default mode and settings.');\n"

export function patchClaudeVoiceTurnProfile(source) {
  const newSession = '    async newSession(params) {\n'
  const query = '        const q = query({\n            prompt: input,\n            options,\n'
  const reopen = [
    '    async loadSession(params) {\n',
    '    async resumeSession(params) {\n',
    '    async unstable_forkSession(params) {\n',
  ]
  const reconfigure = [
    '    async steer(params) {\n',
    '    async setSessionMode(params) {\n',
    '    async setSessionConfigOption(params) {\n',
  ]
  // As whatsapp-turn-profile.mjs left it: this patch goes on top of that one.
  const own = '        const userProvidedOptions = sessionMeta?.claudeCode?.options;\n'
  const teardown = '    async teardownSession(sessionId) {\n'
  const prompt = '    async prompt(params) {\n'
  const project =
    '        systemPrompt = mexericaWhatsappTurn(params) ? systemPrompt : await nuphosWithProjectInstructions(systemPrompt, params.cwd);\n'
  const vault = 'process.env, Date.now(), await nuphosVaultToken());'
  const initialMode = '        const initialPermissionMode = mexericaWhatsappTurn(params) ?'
  const permission =
    '            const autoFallback = this.sessionModes.applyPermissionFallback(session, permissionResult);\n'
  for (const anchor of [
    newSession,
    query,
    own,
    teardown,
    prompt,
    project,
    vault,
    ...reopen,
    ...reconfigure,
    initialMode,
    permission,
  ])
    if (source.split(anchor).length !== 2)
      throw new Error(`Expected one ${anchor.trim()} in the Claude adapter.`)
  if (source.includes('mexericaVoiceTurnProfile'))
    throw new Error('Expected one voice turn profile in the Claude adapter.')

  let patched = source
    .replace(
      own,
      () =>
        '        const userProvidedOptions = mexericaVoiceTurnOwnOptions(sessionMeta?.claudeCode?.options);\n',
    )
    .replace(
      newSession,
      () =>
        `${newSession}    if (mexericaVoiceTurnAsked(params) && mexericaWhatsappTurnAsked(params)) throw new Error('A session asks for one turn profile at most.');\n    if (mexericaVoiceTurnAsked(params)) {\n        const scoped = mexericaVoiceTurnPlace({ ...params, _meta: { systemPrompt: params._meta?.systemPrompt, claudeCode: { options: mexericaVoiceTurnOwnOptions(params._meta.claudeCode.options) } } });\n        try { return await this.nuphos_newSession(scoped); }\n        catch (error) { mexericaVoiceLeaveOpening(scoped.cwd); throw error; }\n    }\n`,
    )
    .replace(
      project,
      project.replace(
        'mexericaWhatsappTurn(params)',
        'mexericaVoiceTurnAsked(params) || mexericaWhatsappTurn(params)',
      ),
    )
    .replace(
      vault,
      'process.env, Date.now(), mexericaVoiceTurnAsked(params) ? null : await nuphosVaultToken());',
    )
    .replace(
      teardown,
      () =>
        `${teardown}        try { return await this.mexericaTeardownSession(sessionId); }\n        finally { mexericaVoiceTurnLeave(sessionId); }\n    }\n    async mexericaTeardownSession(sessionId) {\n`,
    )
    .replace(
      prompt,
      () =>
        `${prompt}        if (!mexericaVoiceTurn(params)) return this.mexericaUnrestrictedPrompt(params);\n        if (mexericaVoicePrompted.has(params.sessionId)) throw new Error('A voice session accepts one prompt.');\n        mexericaVoicePrompted.add(params.sessionId);\n        try { return await this.mexericaUnrestrictedPrompt(params); }\n        finally { await this.teardownSession(params.sessionId); }\n    }\n    async mexericaUnrestrictedPrompt(params) {\n`,
    )
    .replace(
      query,
      () =>
        `        if (mexericaVoiceTurn(params)) mexericaVoiceTurnProfile(options, params, sessionId);\n${query}`,
    )
  for (const anchor of reopen) patched = patched.replace(anchor, () => `${anchor}${REFUSE_REOPEN}`)
  for (const anchor of reconfigure)
    patched = patched.replace(anchor, () => `${anchor}${REFUSE_RECONFIGURE}`)
  patched = patched.replace(
    initialMode,
    () =>
      `        const initialPermissionMode = mexericaVoiceTurn(params) ? 'default' : mexericaWhatsappTurn(params) ?`,
  )
  patched = patched.replace(
    permission,
    () =>
      `            if (mexericaVoiceTurn({ sessionId })) permissionResult = mexericaVoiceTurnPermission(permissionResult);\n${permission}`,
  )

  return [
    ...[
      mexericaVoiceTurnAsked,
      mexericaVoiceTurn,
      mexericaVoiceSweep,
      mexericaVoiceTurnPlace,
      mexericaVoiceTurnLeave,
      mexericaVoiceLeaveOpening,
      mexericaVoiceTurnOwnOptions,
      mexericaVoiceTurnProfile,
      mexericaVoiceTurnPermission,
    ].map(String),
    `const VOICE_TURN_ENV = ${JSON.stringify(VOICE_TURN_ENV)};`,
    `const VOICE_TURN_OPTIONS = ${JSON.stringify(VOICE_TURN_OPTIONS)};`,
    `const VOICE_TURN_ENVIRONMENT = ${JSON.stringify(VOICE_TURN_ENVIRONMENT)};`,
    `const VOICE_TURN_TOOLS = ${JSON.stringify(VOICE_TURN_TOOLS)};`,
    "import { mkdtempSync as mexericaVoiceMkdtemp, lstatSync as mexericaVoiceLstat, readdirSync as mexericaVoiceReaddir, rmSync as mexericaVoiceRm } from 'node:fs';",
    "import { tmpdir as mexericaVoiceTmpdir } from 'node:os';",
    "import { join as mexericaVoiceJoin } from 'node:path';",
    'const mexericaVoiceTurnPlaces = (globalThis.mexericaVoiceTurnPlaces ??= new Map());',
    'const mexericaVoiceTurnSessions = (globalThis.mexericaVoiceTurnSessions ??= new Set());',
    'const mexericaVoicePrompted = (globalThis.mexericaVoicePrompted ??= new Set());',
    'mexericaVoiceSweep(mexericaVoiceTmpdir());',
    patched,
  ].join('\n')
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const target = process.argv[2]

  writeFileSync(target, patchClaudeVoiceTurnProfile(readFileSync(target, 'utf8')))
}
