// A request whose plan waits for the person's approval runs on a session that can only read. Claude
// Code's own plan mode still runs commands, so the tools that act are left out of the session
// instead, and so are the MCP servers the session did not name and the commands the person's own
// settings hook to a session, which would run before the approval.
export const PLAN_FIRST_TOOLS = ['Read', 'Glob', 'Grep', 'ToolSearch', 'AskUserQuestion']

export function mexericaPlanFirst(options, params) {
  if (params?._meta?.claudeCode?.options?.env?.MEXERICA_PLAN_FIRST !== '1') return
  const named = new Set((params.mcpServers ?? []).map((server) => server?.name))
  options.mcpServers = Object.fromEntries(
    Object.entries(options.mcpServers ?? {}).filter(([name]) => named.has(name)),
  )
  options.strictMcpConfig = true
  options.tools = [...PLAN_FIRST_TOOLS]
  options.allowedTools = []
  options.permissionMode = 'default'
  options.agents = {}
  options.plugins = []
  options.additionalDirectories = []
  options.settings = { ...Object(options.settings), disableAllHooks: true }
  options.env = { ...options.env, ENABLE_CLAUDEAI_MCP_SERVERS: 'false' }
}

export function patchClaudePlanFirst(source) {
  const query = '        let q, nuphosMcp;\n'
  if (source.split(query).length !== 2) throw new Error('Expected one Claude query handoff.')

  return [
    `const PLAN_FIRST_TOOLS = ${JSON.stringify(PLAN_FIRST_TOOLS)};`,
    String(mexericaPlanFirst),
    source.replace(query, () => `        mexericaPlanFirst(options, params);\n${query}`),
  ].join('\n')
}
