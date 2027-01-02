// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { fileNames, rawToolName, record } from './history-parts'

import type { AgentMessage } from '@/lib/agent/db/shared'

/**
 * Runtime tools that stay in the task's workspace: project files, commands and tests, planning.
 * `Bash` and `BashOutput` count only when their command reaches no network (`bashReadsOutside`).
 * `Task` and `Agent` are not here: a sub-agent's own calls are not in the parent's parts.
 */
export const WORKSPACE_TOOLS: ReadonlySet<string> = new Set([
  ...['Read', 'Write', 'Edit', 'MultiEdit', 'NotebookRead', 'NotebookEdit', 'Glob', 'Grep', 'LS'],
  ...['Bash', 'BashOutput', 'KillShell', 'KillBash', 'TodoWrite', 'ExitPlanMode'],
])

const NETWORK_PROGRAMS = new Set([
  ...['curl', 'wget', 'nc', 'ncat', 'netcat', 'ssh', 'scp', 'sftp', 'rsync', 'ftp', 'telnet'],
  ...['gh', 'npx', 'pnpx', 'bunx', 'uvx'],
])
const GIT_REMOTE = new Set(['clone', 'fetch', 'pull', 'ls-remote', 'submodule'])
const PACKAGE_MANAGERS = new Set([
  ...['npm', 'pnpm', 'yarn', 'bun', 'pip', 'pip3', 'uv', 'poetry', 'cargo', 'go', 'gem'],
  ...['brew', 'apt', 'apt-get', 'dnf', 'yum', 'apk', 'composer'],
])
const PACKAGE_VERBS = new Set([
  'install',
  'i',
  'ci',
  'add',
  'update',
  'upgrade',
  'get',
  'sync',
  'dlx',
  'x',
])
const GO_MOD_REMOTE = new Set(['download', 'tidy', 'vendor'])
const DOCKER_REMOTE = new Set(['pull', 'run'])

/**
 * Whether a shell command reaches the network: a network program, git talking to a remote, a
 * package install, docker pull/run or a URL. A heuristic for the honest agent that fetched
 * something; content already in the workspace stays trusted.
 */
export function commandReadsOutside(command: string): boolean {
  if (/https?:\/\//iu.test(command)) return true
  const words = command
    .toLowerCase()
    .split(/[\s;&|()`$<>"']+/u)
    .filter(Boolean)
    .map((word) => word.slice(word.lastIndexOf('/') + 1))

  return words.some((word, i) => {
    const next = words[i + 1] ?? ''
    const following = words.slice(i + 1, i + 4)

    return (
      NETWORK_PROGRAMS.has(word) ||
      (word === 'git' && following.some((arg) => GIT_REMOTE.has(arg))) ||
      (PACKAGE_MANAGERS.has(word) && PACKAGE_VERBS.has(next)) ||
      (word === 'yarn' && (next === '' || next.startsWith('-'))) ||
      (word === 'go' && next === 'mod' && GO_MOD_REMOTE.has(words[i + 2] ?? '')) ||
      ((word === 'docker' || word === 'docker-compose') &&
        following.some((arg) => DOCKER_REMOTE.has(arg)))
    )
  })
}

/** Mexerica tools that touch only the task itself: its plan, a chart, its report and its title. */
export const TASK_ONLY_TOOLS: ReadonlySet<string> = new Set([
  'todos',
  'render_chart',
  'report_task',
  'rename_conversation',
  'update_session_checkpoint',
])

/**
 * Every other Mexerica tool, reviewed: each reads what others wrote (chats, threads, memory, files,
 * Slack, Lark), reaches a computer, a browser or another service, or acts beyond the task.
 */
export const OUTSIDE_TOOLS: ReadonlySet<string> = new Set([
  'sandbox_targets',
  'sandbox_run',
  'confirm_destination',
  ...['plugin_destinations', 'plugin_status', 'plugin_result', 'plugin_project_overview'],
  ...['loop_schedule', 'loop_list', 'loop_report', 'loop_resolve'],
  ...['one_time_check_propose', 'read_automation_agenda'],
  ...['workflow_stage_report', 'workflow_start', 'workflow_list', 'workflow_save_draft'],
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
  ...['use_saved_answer'],
  ...['port_forward_start', 'port_forward_stop', 'get_kubeconfig', 'slack_list_destinations'],
  ...['slack_post', 'slack_read', 'slack_members', 'lark_list_destinations', 'lark_post'],
  ...['skyberga_show', 'skyberga_act', 'skyberga_browser', 'skyberga_ink', 'skyberga_steps'],
  ...['personal_tasks_list', 'personal_task_create', 'personal_task_update'],
  ...['personal_people_find'],
  ...['personal_person_create', 'personal_notes_find', 'personal_note_create'],
  ...['personal_person_update', 'personal_note_update', 'local_data'],
  ...[
    'local_cua',
    'local_browser',
    'chrome_extension',
    'send_sticker',
    'save_memory',
    'skill_create',
    'skill_upsert',
  ],
  ...['skill_delete', 'update_self', 'create_bot', 'render_artifact', 'local_exec'],
  ...['meeting_join', 'meeting_chat', 'meeting_leave', 'bot_files_save', 'bot_files_list'],
  ...['notebook_save', 'notebook_search', 'bot_documents_create', 'bot_documents_patch'],
  ...['web_search', 'web_fetch', 'social_search', 'research_search', 'research_read_page'],
  ...['image_create', 'fal_key_use', 'device_app'],
  ...['mexerica_settings_read', 'mexerica_settings_propose'],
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

const textOf = (value: unknown): string =>
  typeof value === 'string' ? value : JSON.stringify(value ?? '')

/** The id a background `Bash` reports, so a later `BashOutput` can be traced to its command. */
function backgroundId(output: unknown): string | null {
  const text = textOf(output)
  const at = text.indexOf('ID: ')

  return at < 0 ? null : (text.slice(at + 4).split(/\s/u)[0] ?? null)
}

/**
 * What the agent took in from outside in the span given (everything since the owner's last
 * message), from the parts the transcript stored: a file the person attached, a call that reads
 * outside, a `Bash` that reaches the network, or the `BashOutput` of a process not started here
 * by a workspace-only command. Null when the span stayed in the workspace.
 */
export function outsideReadSince(span: AgentMessage[]): 'attachment' | 'outside_tool' | null {
  const localShells = new Set<string>()

  for (const message of span) {
    for (const part of message.parts ?? []) {
      if (fileNames(part).length) return 'attachment'
      const value = record(part)
      const name = value ? rawToolName(value) : null

      if (!value || !name) continue
      const input = record(value.input)

      if (name === 'Bash') {
        if (commandReadsOutside(textOf(input?.command))) return 'outside_tool'
        const id = backgroundId(value.output)

        if (id) localShells.add(id)
      } else if (name === 'BashOutput') {
        if (!localShells.has(textOf(input?.bash_id ?? input?.shell_id))) return 'outside_tool'
      } else if (readsOutside(name)) return 'outside_tool'
    }
  }

  return null
}
