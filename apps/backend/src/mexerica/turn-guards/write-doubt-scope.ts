export const NON_VERIFICATION_TOOLS = new Set([
  'ask_user',
  'ask_human',
  'request_user_input',
  'request_user_decision',
  'ToolSearch',
  'TodoRead',
])

const TOOL_DOMAINS: Readonly<Record<string, string>> = {
  Read: 'workspace_files',
  Glob: 'workspace_files',
  Grep: 'workspace_files',
  LS: 'workspace_files',
  Bash: 'workspace_files',
  Edit: 'workspace_files',
  Write: 'workspace_files',
  MultiEdit: 'workspace_files',
  NotebookEdit: 'workspace_files',
  TodoWrite: 'workspace_files',
  local_exec: 'workspace_files',
  local_terminal: 'workspace_files',
  local_upload: 'workspace_files',
  local_download: 'workspace_files',
  local_cua: 'workspace_files',
  local_browser: 'workspace_files',
  WebSearch: 'web',
  WebFetch: 'web',
  channel_read: 'channels',
  channel_post: 'channels',
  message_react: 'channels',
  memory_get: 'memory',
  wiki_search: 'wiki',
  wiki_read: 'wiki',
  bot_documents_list: 'docs',
  bot_documents_read: 'docs',
  berga_overview: 'berga',
  berga_directory: 'berga',
  plugin_destinations: 'plugins',
  plugin_status: 'plugins',
  plugin_result: 'plugins',
  plugin_project_overview: 'plugins',
  plugin_project_thread: 'plugins',
  plugin_propose: 'plugins',
  plugin_local_finish: 'plugins',
  list_tasks: 'sessions',
  list_recent_conversations: 'sessions',
  read_conversation: 'sessions',
  list_session_resources: 'sessions',
  list_agent_runtimes: 'sessions',
  list_boxes: 'sessions',
  list_user_decisions: 'sessions',
  port_forward_list: 'sessions',
  meeting_join: 'sessions',
}

function toolDomainScope(toolName: string): string | null {
  const mapped = TOOL_DOMAINS[toolName]

  if (mapped) return mapped
  if (toolName.startsWith('mcp__')) {
    const rest = toolName.slice('mcp__'.length)
    const split = rest.indexOf('__')

    if (split > 0) return `mcp:${rest.slice(0, split)}`
  }
  const underscore = toolName.indexOf('_')

  return underscore > 0 ? `prefix:${toolName.slice(0, underscore)}` : null
}

export function canReadVerifyDoubt(readTool: string, doubtTool: string): boolean {
  if (NON_VERIFICATION_TOOLS.has(readTool) || readTool.startsWith('select:')) return false
  if (readTool === doubtTool) return true
  const readDomain = toolDomainScope(readTool)
  const doubtDomain = toolDomainScope(doubtTool)

  if (!readDomain || !doubtDomain) return false
  if (readDomain === doubtDomain) return true

  return readDomain === 'plugins' && doubtDomain.startsWith('mcp:')
}
