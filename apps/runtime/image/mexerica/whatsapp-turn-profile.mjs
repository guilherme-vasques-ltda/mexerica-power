// Mexerica: the WhatsApp turn profile of the ordinary Claude Code runtime (image stage claude-code).
// A session whose env asks for it (MEXERICA_WHATSAPP_TURN=1) runs a bot woken by WhatsApp on
// its team's own runtime, with the account that runtime is signed in to: none of Claude Code's own
// tools, no settings, skills, plugins, agents, project instructions, memory, git state or other MCP
// servers, and every tool call through a permission check in the default mode, whatever the
// runtime's settings say. Only the turn's WhatsApp MCP server, once, over https with a bearer token. Every other
// session keeps the adapter as it was. The runtime reports the profile on initialize through the
// adapter version (Dockerfile), and the backend checks it before it sends any credential.
// The same profile runs a public Bot's turn in a teammate's chat, as a guest
// (MEXERICA_GUEST_TURN=1), with only that turn's mexerica-guest MCP server.
import { readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

export const WHATSAPP_TURN_ENV = 'MEXERICA_WHATSAPP_TURN'
export const WHATSAPP_TURN_SERVER = 'mexerica-whatsapp'
export const GUEST_TURN_ENV = 'MEXERICA_GUEST_TURN'
export const GUEST_TURN_SERVER = 'mexerica-guest'
export const TOOLLESS_TURN_ENV = 'MEXERICA_TOOLLESS_TURN'

/** Each turn the profile runs, by the session env that asks for it, with its one MCP server (or null for none). */
const TURN_SERVERS = {
  [WHATSAPP_TURN_ENV]: WHATSAPP_TURN_SERVER,
  [GUEST_TURN_ENV]: GUEST_TURN_SERVER,
  [TOOLLESS_TURN_ENV]: null,
}

/** Sessions opened with the profile, by the env that asked, so none is reopened even without the flag. */
const mexericaWhatsappTurnSessions = (globalThis.mexericaWhatsappTurnSessions ??= new Map())

/** The model, effort and speed each of those sessions was opened to run with. */
const mexericaWhatsappTurnDefaults = (globalThis.mexericaWhatsappTurnDefaults ??= new Map())

/** The env a session asks for the profile with, if any; asking for two at once is refused. */
export function mexericaWhatsappTurnAsked(params) {
  const env = params?._meta?.claudeCode?.options?.env ?? {}
  const asked = Object.keys(TURN_SERVERS).filter((name) => env[name] === '1')
  if (asked.length > 1) throw new Error('A session asks for one turn profile at most.')

  return asked[0]
}

export function mexericaWhatsappTurn(params) {
  return (
    mexericaWhatsappTurnAsked(params) ||
    (typeof params?.sessionId === 'string' &&
      (globalThis.mexericaWhatsappTurnSessions ?? new Map()).has(params.sessionId))
  )
}

/** Whether a setting is one the turn was opened to run with, which the runtime applies once it is open. */
export function mexericaWhatsappTurnDefault({ sessionId, configId, value }) {
  return (
    ['model', 'effort', 'fast'].includes(configId) &&
    value !== undefined &&
    mexericaWhatsappTurnDefaults.get(sessionId)?.[configId] === value
  )
}

/** A restricted turn session keeps only the request, model defaults, and (for toolless turns) its system prompt. */
export function mexericaWhatsappTurnParams(params) {
  const asked = mexericaWhatsappTurnAsked(params)
  if (!asked) return params
  const defaults = params._meta['ai.nuphos/runtimeDefaults']
  const append =
    TURN_SERVERS[asked] === null && typeof params._meta?.systemPrompt?.append === 'string'
      ? params._meta.systemPrompt.append
      : undefined

  // Which project a toolless turn may read, and the request it may prepare changes for; only a
  // Desktop with the lock does anything with them.
  const env = TURN_SERVERS[asked] === null ? params._meta.claudeCode.options.env : {}
  const project = ['MEXERICA_PROJECT_FILES', 'MEXERICA_PROJECT_STAGE'].filter((name) => env[name])

  return {
    ...params,
    _meta: {
      claudeCode: {
        options: {
          env: { [asked]: '1', ...Object.fromEntries(project.map((name) => [name, env[name]])) },
        },
      },
      ...(defaults === undefined ? {} : { 'ai.nuphos/runtimeDefaults': defaults }),
      ...(append === undefined ? {} : { systemPrompt: { append } }),
    },
  }
}

/** The turn's own MCP server: named once, over https, with one bearer header. */
export function mexericaWhatsappTurnServer(sessionServers, name) {
  const matching = (sessionServers ?? []).filter((server) => server?.name === name)
  const [server] = matching
  const [header] = server?.headers ?? []
  let url
  try {
    url = new URL(server?.url)
  } catch {
    url = undefined
  }
  if (
    matching.length !== 1 ||
    server.type !== 'http' ||
    url?.protocol !== 'https:' ||
    url.username !== '' ||
    url.password !== '' ||
    url.hash !== '' ||
    server.headers.length !== 1 ||
    header.name.toLowerCase() !== 'authorization' ||
    !/^Bearer [\w.~+/-]+=*$/.test(header.value)
  )
    throw new Error(`A turn must name ${name} once, over https.`)

  return { type: 'http', url: server.url, headers: { Authorization: header.value } }
}

/** The options a WhatsApp turn's query runs with, whatever the session or the runtime asked for. */
export function mexericaWhatsappTurnProfile(options, params, sessionId) {
  if (options.resume !== undefined || options.forkSession)
    throw new Error('A WhatsApp turn starts a new session every time.')

  const opened = mexericaWhatsappTurnSessions.get(sessionId)
  const flag = mexericaWhatsappTurnAsked(params)
  if (opened && flag && flag !== opened)
    throw new Error('A turn session keeps the profile it opened with.')
  const asked = opened ?? flag
  if (!asked) throw new Error('A turn names its profile when its session opens.')
  const name = TURN_SERVERS[asked]
  if (name === null) {
    if ((params.mcpServers ?? []).length > 0)
      throw new Error('A toolless turn accepts no MCP servers.')
    mexericaWhatsappTurnSessions.set(sessionId, asked)
    options.mcpServers = {}
    params.mcpServers = []
    const append = params._meta?.systemPrompt?.append
    options.systemPrompt = typeof append === 'string' ? append : ''
  } else {
    const server = mexericaWhatsappTurnServer(params.mcpServers, name)
    mexericaWhatsappTurnSessions.set(sessionId, asked)
    options.mcpServers = { [name]: server }
    params.mcpServers = params.mcpServers.filter((entry) => entry.name === name)
    options.systemPrompt = { type: 'preset', preset: 'claude_code' }
  }
  const defaults = params._meta?.['ai.nuphos/runtimeDefaults']
  if (defaults) mexericaWhatsappTurnDefaults.set(sessionId, defaults)
  options.tools = []
  options.allowedTools = []
  options.disallowedTools = [
    ...['Agent', 'Bash', 'Edit', 'Glob', 'Grep', 'NotebookEdit', 'Read', 'Skill', 'Task'],
    ...['TodoWrite', 'WebFetch', 'WebSearch', 'Write'],
  ]
  options.settingSources = []
  options.strictMcpConfig = true
  options.agents = {}
  options.plugins = []
  options.skills = []
  options.additionalDirectories = []
  options.permissionMode = 'default'
  options.allowDangerouslySkipPermissions = false
  options.forwardSubagentText = false
  options.extraArgs = { 'replay-user-messages': '' }
  options.persistSession = false
  options.promptSuggestions = false
  options.env = {
    ...options.env,
    ENABLE_TOOL_SEARCH: 'false',
    CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1',
    CLAUDE_CODE_DISABLE_GIT_INSTRUCTIONS: '1',
  }
  delete options.onElicitation
  delete options.onUserDialog
  delete options.supportedDialogKinds

  return options
}

/** A turn's permission answers are for this call only: no rule saved, no mode changed. */
export function mexericaWhatsappTurnPermission(result) {
  if (result.behavior !== 'allow') return result
  const { updatedPermissions, ...once } = result

  return { ...once, decisionClassification: 'user_temporary' }
}

const REFUSE_REOPEN =
  "    if (mexericaWhatsappTurn(params)) throw new Error('A WhatsApp turn starts a new session every time.');\n"

const REFUSE_RECONFIGURE =
  "    if (mexericaWhatsappTurn(params)) throw new Error('A WhatsApp turn keeps its default mode and settings.');\n"

export function patchClaudeWhatsappTurnProfile(source) {
  const newSession = '    async newSession(params) {\n'
  const instructions =
    '        systemPrompt = await nuphosWithProjectInstructions(systemPrompt, params.cwd);\n'
  const query = '        let q, nuphosMcp;\n'
  const reopen = [
    '    async loadSession(params) {\n',
    '    async resumeSession(params) {\n',
    '    async unstable_forkSession(params) {\n',
  ]
  const setMode = '    async setSessionMode(params) {\n'
  const setOption = '    async setSessionConfigOption(params) {\n'
  const initialMode =
    '        const initialPermissionMode = creationOpts.permissionMode ?? permissionMode;\n'
  const permission =
    '            const autoFallback = this.sessionModes.applyPermissionFallback(session, permissionResult);\n'
  for (const anchor of [
    newSession,
    instructions,
    query,
    ...reopen,
    setMode,
    setOption,
    initialMode,
    permission,
  ])
    if (source.split(anchor).length !== 2)
      throw new Error(`Expected one ${anchor.trim()} in the Claude adapter.`)

  const functions = [
    mexericaWhatsappTurnAsked,
    mexericaWhatsappTurn,
    mexericaWhatsappTurnDefault,
    mexericaWhatsappTurnParams,
    mexericaWhatsappTurnServer,
    mexericaWhatsappTurnProfile,
    mexericaWhatsappTurnPermission,
  ]
  let patched = source
    .replace(newSession, () => `${newSession}    params = mexericaWhatsappTurnParams(params);\n`)
    .replace(
      instructions,
      () =>
        '        systemPrompt = mexericaWhatsappTurn(params) ? systemPrompt : await nuphosWithProjectInstructions(systemPrompt, params.cwd);\n',
    )
    .replace(
      query,
      () =>
        `        if (mexericaWhatsappTurn(params)) mexericaWhatsappTurnProfile(options, params, sessionId);\n${query}`,
    )
  for (const anchor of reopen) patched = patched.replace(anchor, () => `${anchor}${REFUSE_REOPEN}`)
  patched = patched
    .replace(setMode, () => `${setMode}${REFUSE_RECONFIGURE}`)
    .replace(
      setOption,
      () =>
        `${setOption}    if (!mexericaWhatsappTurnDefault(params)) {\n${REFUSE_RECONFIGURE}    }\n`,
    )
  patched = patched.replace(
    initialMode,
    () =>
      "        const initialPermissionMode = mexericaWhatsappTurn(params) ? 'default' : (creationOpts.permissionMode ?? permissionMode);\n",
  )
  patched = patched.replace(
    permission,
    () =>
      `            if (mexericaWhatsappTurn({ sessionId })) permissionResult = mexericaWhatsappTurnPermission(permissionResult);\n${permission}`,
  )

  return [
    ...functions.map(String),
    `const TURN_SERVERS = ${JSON.stringify(TURN_SERVERS)};`,
    'const mexericaWhatsappTurnSessions = (globalThis.mexericaWhatsappTurnSessions ??= new Map());',
    'const mexericaWhatsappTurnDefaults = (globalThis.mexericaWhatsappTurnDefaults ??= new Map());',
    patched,
  ].join('\n')
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const target = process.argv[2]

  writeFileSync(target, patchClaudeWhatsappTurnProfile(readFileSync(target, 'utf8')))
}
