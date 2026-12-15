// Mexerica: the voice turn profile of the ordinary Claude Code runtime (image stage claude-code).
// A session whose env asks for it (MEXERICA_VOICE_TURN=1) runs a turn started from a live call.
// Nobody proved who spoke, so the turn keeps the Bot's tools and MCP servers but nothing of what
// would let it act unasked: no tool is allowed beforehand, the runtime's and the project's
// settings are not read (their allow rules, modes, hooks and servers), nothing the session sends
// as options is taken but the request for the profile itself, the query runs with the options
// the adapter builds and no other (VOICE_TURN_OPTIONS), the mode is the default
// one and cannot be changed, an answer to a permission request stands for that call only, and the
// session is new every time, never resumed, loaded or forked. Every other session keeps the
// adapter as it was. Applied after whatsapp-turn-profile.mjs; the runtime reports it on
// initialize through the adapter version (Dockerfile).
import { readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

export const VOICE_TURN_ENV = 'MEXERICA_VOICE_TURN'

/** Sessions opened with the profile, so none is reopened or reconfigured even without the flag. */
const mexericaVoiceTurnSessions = (globalThis.mexericaVoiceTurnSessions ??= new Set())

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
    '    async setSessionMode(params) {\n',
    '    async setSessionConfigOption(params) {\n',
  ]
  // As whatsapp-turn-profile.mjs left it: this patch goes on top of that one.
  const own = '        const userProvidedOptions = sessionMeta?.claudeCode?.options;\n'
  const initialMode = '        const initialPermissionMode = mexericaWhatsappTurn(params) ?'
  const permission =
    '            const autoFallback = this.sessionModes.applyPermissionFallback(session, permissionResult);\n'
  for (const anchor of [newSession, query, own, ...reopen, ...reconfigure, initialMode, permission])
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
        `${newSession}    if (mexericaVoiceTurnAsked(params) && mexericaWhatsappTurnAsked(params)) throw new Error('A session asks for one turn profile at most.');\n`,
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
      mexericaVoiceTurnOwnOptions,
      mexericaVoiceTurnProfile,
      mexericaVoiceTurnPermission,
    ].map(String),
    `const VOICE_TURN_ENV = ${JSON.stringify(VOICE_TURN_ENV)};`,
    `const VOICE_TURN_OPTIONS = ${JSON.stringify(VOICE_TURN_OPTIONS)};`,
    'const mexericaVoiceTurnSessions = (globalThis.mexericaVoiceTurnSessions ??= new Set());',
    patched,
  ].join('\n')
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const target = process.argv[2]

  writeFileSync(target, patchClaudeVoiceTurnProfile(readFileSync(target, 'utf8')))
}
