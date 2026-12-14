// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { fileNames, rawToolName, record } from './history-parts'

import type { AgentMessage } from '@/lib/agent/db/shared'

/** Runtime tools that stay in the task's workspace: project files, commands and tests, planning. */
export const WORKSPACE_TOOLS: ReadonlySet<string> = new Set([
  ...['Read', 'Write', 'Edit', 'MultiEdit', 'NotebookRead', 'NotebookEdit', 'Glob', 'Grep', 'LS'],
  ...['Bash', 'BashOutput', 'KillShell', 'KillBash', 'TodoWrite', 'Task', 'Agent', 'ExitPlanMode'],
])

/** Mexerica tools that touch only the task itself: its plan, a chart, its report and its title. */
export const TASK_ONLY_TOOLS: ReadonlySet<string> = new Set([
  'todos',
  'render_chart',
  'report_task',
  'rename_conversation',
])

/**
 * Every other Mexerica tool, reviewed: each reads what others wrote (chats, threads, memory, files,
 * Slack, Lark), reaches a computer, a browser or another service, or acts beyond the task.
 */
export const OUTSIDE_TOOLS: ReadonlySet<string> = new Set([
  ...['plugin_destinations', 'plugin_status', 'plugin_result', 'plugin_project_overview'],
  ...['plugin_project_thread', 'plugin_propose', 'plugin_local_finish', 'channel_read'],
  ...['channel_post', 'team_directory', 'memory_get', 'skill_list', 'list_tasks'],
  ...['list_recent_conversations', 'read_conversation', 'list_session_resources'],
  ...['list_agent_runtimes', 'list_boxes', 'list_user_decisions', 'port_forward_list'],
  ...['wiki_search', 'wiki_read', 'bot_documents_list', 'bot_documents_read'],
  ...[
    'bind_session_resource',
    'unlink_session_resource',
    'create_thread',
    'send_message_to_thread',
  ],
  ...['archive_thread', 'stop_thread', 'update_task', 'update_thread', 'set_thread_parent'],
  ...['channel_create', 'message_react', 'channel_invite', 'create_connector', 'create_box'],
  ...['update_box', 'request_user_decision', 'update_user_decision', 'withdraw_user_decision'],
  ...['port_forward_start', 'port_forward_stop', 'get_kubeconfig', 'slack_list_destinations'],
  ...['slack_post', 'slack_read', 'slack_members', 'lark_list_destinations', 'lark_post'],
  ...['local_cua', 'local_browser', 'send_sticker', 'save_memory', 'skill_create', 'skill_upsert'],
  ...['skill_delete', 'update_self', 'create_bot', 'render_artifact', 'local_exec'],
  ...['meeting_join', 'meeting_chat', 'meeting_leave', 'bot_files_save', 'bot_files_list'],
  ...['notebook_save', 'notebook_search', 'bot_documents_create', 'bot_documents_patch'],
])

const MEXERICA_SERVER = 'nuphos-tools'

/** An MCP call's server and tool, in the forms runtimes report: `mcp__server__x`, `mcp.server.x`. */
function mcpParts(name: string): { server: string; tool: string } | null {
  for (const separator of ['__', '.']) {
    const prefix = `mcp${separator}`

    if (!name.startsWith(prefix)) continue
    const rest = name.slice(prefix.length)
    const at = rest.indexOf(separator, 1)

    return at > 0
      ? { server: rest.slice(0, at), tool: rest.slice(at + separator.length) }
      : { server: rest, tool: '' }
  }

  return null
}

/**
 * Whether a call may have brought outside content into the turn. An MCP server other than
 * Mexerica's, the web, a browser, a plugin, any reviewed Mexerica tool above and any tool not
 * known here count; only workspace and task-only tools do not.
 */
export function readsOutside(toolName: string): boolean {
  const mcp = mcpParts(toolName)

  if (mcp) return !(mcp.server === MEXERICA_SERVER && TASK_ONLY_TOOLS.has(mcp.tool))

  return !WORKSPACE_TOOLS.has(toolName) && !TASK_ONLY_TOOLS.has(toolName)
}

/**
 * What the agent's last turn took in from outside, from the parts the transcript stored: a file
 * the person attached, or a call that reads outside. Null when the turn stayed in the workspace.
 */
export function turnOutsideRead(messages: AgentMessage[]): 'attachment' | 'outside_tool' | null {
  const start = messages.findLastIndex((message) => message.role !== 'assistant')

  for (const message of messages.slice(Math.max(start, 0))) {
    for (const part of message.parts ?? []) {
      if (fileNames(part).length) return 'attachment'
      const value = record(part)
      const name = value ? rawToolName(value) : null

      if (name && readsOutside(name)) return 'outside_tool'
    }
  }

  return null
}
