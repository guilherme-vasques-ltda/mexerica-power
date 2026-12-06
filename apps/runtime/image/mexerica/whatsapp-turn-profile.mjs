// Mexerica: the WhatsApp turn profile of the ordinary Claude Code runtime (image stage claude-code).
// A session whose env asks for it (MEXERICA_WHATSAPP_TURN=1) runs a bot woken by WhatsApp on
// its team's own runtime, with the account that runtime is signed in to: none of Claude Code's own
// tools, no settings, skills, plugins, agents, project instructions or other MCP servers, and
// every tool call through a permission check in the default mode, whatever the runtime's settings
// say. Only the turn's WhatsApp MCP server, once, over https with a bearer token. Every other
// session keeps the adapter as it was. The runtime reports the profile on initialize through the
// adapter version (Dockerfile), and the backend checks it before it sends any credential.
import { readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

export const WHATSAPP_TURN_ENV = 'MEXERICA_WHATSAPP_TURN'
export const WHATSAPP_TURN_SERVER = 'mexerica-whatsapp'

/** Sessions opened with the profile, so none of them is reopened even without the flag. */
const mexericaWhatsappTurnSessions = (globalThis.mexericaWhatsappTurnSessions ??= new Set())

export function mexericaWhatsappTurnAsked(params) {
  return params?._meta?.claudeCode?.options?.env?.[WHATSAPP_TURN_ENV] === '1'
}

export function mexericaWhatsappTurn(params) {
  return (
    mexericaWhatsappTurnAsked(params) ||
    (typeof params?.sessionId === 'string' &&
      (globalThis.mexericaWhatsappTurnSessions ?? new Set()).has(params.sessionId))
  )
}

/** A WhatsApp turn session keeps only the request and the model defaults of its metadata. */
export function mexericaWhatsappTurnParams(params) {
  if (!mexericaWhatsappTurnAsked(params)) return params
  const defaults = params._meta['ai.nuphos/runtimeDefaults']

  return {
    ...params,
    _meta: {
      claudeCode: { options: { env: { [WHATSAPP_TURN_ENV]: '1' } } },
      ...(defaults === undefined ? {} : { 'ai.nuphos/runtimeDefaults': defaults }),
    },
  }
}

/** The turn's WhatsApp MCP server: named once, over https, with one bearer header. */
export function mexericaWhatsappTurnServer(sessionServers) {
  const matching = (sessionServers ?? []).filter((server) => server?.name === WHATSAPP_TURN_SERVER)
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
    throw new Error(`A WhatsApp turn must name ${WHATSAPP_TURN_SERVER} once, over https.`)

  return { type: 'http', url: server.url, headers: { Authorization: header.value } }
}

/** The options a WhatsApp turn's query runs with, whatever the session or the runtime asked for. */
export function mexericaWhatsappTurnProfile(options, params, sessionId) {
  if (options.resume !== undefined || options.forkSession)
    throw new Error('A WhatsApp turn starts a new session every time.')

  const server = mexericaWhatsappTurnServer(params.mcpServers)
  mexericaWhatsappTurnSessions.add(sessionId)
  options.mcpServers = { [WHATSAPP_TURN_SERVER]: server }
  params.mcpServers = params.mcpServers.filter((entry) => entry.name === WHATSAPP_TURN_SERVER)
  options.systemPrompt = { type: 'preset', preset: 'claude_code' }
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
  options.env = { ...options.env, ENABLE_TOOL_SEARCH: 'false' }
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
  const initialMode =
    '        const initialPermissionMode = creationOpts.permissionMode ?? permissionMode;\n'
  const permission =
    '            const autoFallback = this.sessionModes.applyPermissionFallback(session, permissionResult);\n'
  for (const anchor of [
    newSession,
    instructions,
    query,
    ...reopen,
    ...reconfigure,
    initialMode,
    permission,
  ])
    if (source.split(anchor).length !== 2)
      throw new Error(`Expected one ${anchor.trim()} in the Claude adapter.`)

  const functions = [
    mexericaWhatsappTurnAsked,
    mexericaWhatsappTurn,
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
  for (const anchor of reconfigure)
    patched = patched.replace(anchor, () => `${anchor}${REFUSE_RECONFIGURE}`)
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
    `const WHATSAPP_TURN_ENV = ${JSON.stringify(WHATSAPP_TURN_ENV)};`,
    `const WHATSAPP_TURN_SERVER = ${JSON.stringify(WHATSAPP_TURN_SERVER)};`,
    'const mexericaWhatsappTurnSessions = (globalThis.mexericaWhatsappTurnSessions ??= new Set());',
    patched,
  ].join('\n')
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const target = process.argv[2]

  writeFileSync(target, patchClaudeWhatsappTurnProfile(readFileSync(target, 'utf8')))
}
