// Mexerica: the Claude Code of the WhatsApp runtime variant (image stage claude-code-whatsapp).
// A bot woken by a WhatsApp message runs with none of Claude Code's own tools, no settings,
// skills, plugins, agents, project instructions or other MCP servers, and never past a
// permission check: only the bot's WhatsApp MCP server, at the address the runtime's own
// environment names (MEXERICA_WHATSAPP_MCP_URL). The session supplies only that server's
// short-lived bearer token. Applied in that stage only, after patch-adapter.mjs; the chat
// runtimes keep the adapter as it was.
import { readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

export const WHATSAPP_MCP_SERVER = 'mexerica-whatsapp'

/** The WhatsApp MCP server, rebuilt from the runtime's address and the session's token. */
export function mexericaWhatsappServer(sessionServers, runtimeEnv = process.env) {
  const url = runtimeEnv.MEXERICA_WHATSAPP_MCP_URL
  if (!url) throw new Error('MEXERICA_WHATSAPP_MCP_URL is not set.')
  const matching = (sessionServers ?? []).filter((server) => server?.name === WHATSAPP_MCP_SERVER)
  const [server] = matching
  const [header] = server?.headers ?? []
  if (
    matching.length !== 1 ||
    server.type !== 'http' ||
    server.url !== url ||
    server.headers.length !== 1 ||
    header.name.toLowerCase() !== 'authorization' ||
    !/^Bearer [\w.~+/-]+=*$/.test(header.value)
  )
    throw new Error(`The session must name ${WHATSAPP_MCP_SERVER} once, at the runtime's address.`)

  return { type: 'http', url, headers: { Authorization: header.value } }
}

/**
 * What the adapter sees of a new session: its working directory, MCP servers and model
 * defaults. The rest of the session metadata (Claude options, env, instructions) is dropped
 * before anything reads it, so nothing derived from it runs or touches the disk.
 */
export function mexericaWhatsappSessionParams(params) {
  const defaults = params?._meta?.['ai.nuphos/runtimeDefaults']

  return {
    ...params,
    _meta: defaults === undefined ? {} : { 'ai.nuphos/runtimeDefaults': defaults },
  }
}

/** The options every query of this variant runs with, whatever the session asked for. */
export function mexericaWhatsappProfile(options, params, resolvedProvider) {
  if (options.resume !== undefined || options.forkSession)
    throw new Error('The WhatsApp runtime starts a new session for every turn.')
  if (resolvedProvider) throw new Error('The WhatsApp runtime uses no provider route.')

  const server = mexericaWhatsappServer(params.mcpServers)
  options.mcpServers = { [WHATSAPP_MCP_SERVER]: server }
  // What the adapter does with the session's servers after the query starts (MCP sign-in).
  params.mcpServers = params.mcpServers.filter((entry) => entry.name === WHATSAPP_MCP_SERVER)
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
  delete options.settings
  delete options.onElicitation
  delete options.onUserDialog
  delete options.supportedDialogKinds

  return options
}

export function patchClaudeWhatsappProfile(source) {
  // Nothing the session passes as Claude options (env, executable, hooks, settings,
  // tools, MCP servers) reaches the query: the adapter builds them from the runtime alone.
  const sessionOptions = source.includes('const userProvidedOptions = mexericaVoiceTurnOwnOptions(')
    ? '        const userProvidedOptions = mexericaVoiceTurnOwnOptions(sessionMeta?.claudeCode?.options);\n'
    : '        const userProvidedOptions = sessionMeta?.claudeCode?.options;\n'
  const query = '        let q, nuphosMcp;\n'
  // The shared session wrapper syncs skills and installs reply-image uploads.
  // This variant only applies the selected model defaults to a fresh session.
  const start =
    "        return nuphosRunSession(this, params, 'newSession', nuphosSessionSkills);\n"
  // The directory's CLAUDE.md is never read: the prompt is fixed below anyway.
  const instructions = 'export async function nuphosWithProjectInstructions(systemPrompt, cwd) {\n'
  const newSession = '    async newSession(params) {\n'
  // Every turn is a new session: nothing is reopened, resumed or forked.
  const reopen = [
    '    async loadSession(params) {\n',
    '    async resumeSession(params) {\n',
    '    async unstable_forkSession(params) {\n',
  ]
  for (const anchor of [sessionOptions, query, start, instructions, newSession, ...reopen])
    if (source.split(anchor).length !== 2)
      throw new Error(`Expected one ${anchor.trim()} in the Claude adapter.`)

  const functions = [mexericaWhatsappSessionParams, mexericaWhatsappServer, mexericaWhatsappProfile]
  let patched = source
    .replace(sessionOptions, () => '        const userProvidedOptions = undefined;\n')
    .replace(
      start,
      () =>
        '        const response = await this.nuphos_newSession(params);\n' +
        '        return nuphosApplyRuntimeDefaults(this, params, response);\n',
    )
    .replace(instructions, () => `${instructions}  return systemPrompt\n`)
    .replace(newSession, () => `${newSession}    params = mexericaWhatsappSessionParams(params);\n`)
  for (const anchor of reopen)
    patched = patched.replace(
      anchor,
      () =>
        `${anchor}    throw new Error('The WhatsApp runtime starts a new session for every turn.');\n`,
    )

  return `import { nuphosApplyRuntimeDefaults } from "./nuphos-session/runtime-defaults.mjs";\n${functions.join('\n')}\nconst WHATSAPP_MCP_SERVER = ${JSON.stringify(
    WHATSAPP_MCP_SERVER,
  )};\n${patched.replace(
    query,
    () => `        mexericaWhatsappProfile(options, params, resolvedProvider);\n${query}`,
  )}`
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const target = process.argv[2]

  writeFileSync(target, patchClaudeWhatsappProfile(readFileSync(target, 'utf8')))
}
