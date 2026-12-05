// Mexerica: the Claude Code of the WhatsApp runtime variant (image stage claude-code-whatsapp).
// A bot woken by a WhatsApp message runs with none of Claude Code's own tools, no settings,
// skills, plugins, agents or other MCP servers, and never past a permission check: only the
// bot's WhatsApp MCP server. Applied in that stage only, after patch-adapter.mjs; the
// chat runtimes keep the adapter as it was.
import { readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

export const WHATSAPP_MCP_SERVER = 'mexerica-whatsapp'

/** The options every query of this variant runs with, whatever the session asked for. */
export function mexericaWhatsappProfile(options) {
  if (options.resume !== undefined || options.forkSession)
    throw new Error('The WhatsApp runtime starts a new session for every turn.')
  const server = options.mcpServers?.[WHATSAPP_MCP_SERVER]

  options.tools = []
  options.allowedTools = []
  options.disallowedTools = [
    ...(options.disallowedTools ?? []),
    ...['Agent', 'Bash', 'Edit', 'Glob', 'Grep', 'NotebookEdit', 'Read', 'Skill', 'Task'],
    ...['TodoWrite', 'WebFetch', 'WebSearch', 'Write'],
  ]
  options.settingSources = []
  options.strictMcpConfig = true
  options.mcpServers = server ? { [WHATSAPP_MCP_SERVER]: server } : {}
  options.agents = {}
  options.plugins = []
  options.skills = []
  options.additionalDirectories = []
  options.permissionMode = 'default'
  options.allowDangerouslySkipPermissions = false
  options.extraArgs = { 'replay-user-messages': '' }
  options.env = { ...options.env, ENABLE_TOOL_SEARCH: 'false' }
  delete options.settings

  return options
}

export function patchClaudeWhatsappProfile(source) {
  const anchor = '        const q = query({\n            prompt: input,\n            options,\n'
  if (source.split(anchor).length !== 2) throw new Error('Expected one Claude SDK query.')

  return `${mexericaWhatsappProfile.toString()}\nconst WHATSAPP_MCP_SERVER = ${JSON.stringify(
    WHATSAPP_MCP_SERVER,
  )};\n${source.replace(anchor, () => `        mexericaWhatsappProfile(options);\n${anchor}`)}`
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const target = process.argv[2]

  writeFileSync(target, patchClaudeWhatsappProfile(readFileSync(target, 'utf8')))
}
