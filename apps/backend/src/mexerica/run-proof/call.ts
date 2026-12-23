// What one call of a turn was, told by the tool's own name and its input, never by its title: a
// title can be the Bot's words.
import { nuphosToolName } from '@/lib/claude-code-preview/preview-agent-update'
import { titledByItsText } from '@/mexerica/dispatched-tool/title-words'
import { fileToolMode } from '@/mexerica/file-touch/activity'

import type { ProofKind } from './part'
import type { PreviewAgentUpdate } from '@/lib/claude-code-preview/preview-agent-update'

export type ToolUpdate = Extract<PreviewAgentUpdate, { kind: 'tool' }>
type Fields = Record<string, unknown>

export type CallRole = {
  /** `quiet`: the Bot's own bookkeeping. `ask`: a question to the person. */
  kind: ProofKind | 'quiet' | 'ask'
  /** It only looked: with no result there is nothing to tell. */
  reads?: true
  /** Its result has its own card or line in the chat, so only a failure is told here. */
  shown?: true
  tool?: string
}

export const fieldsOf = (value: unknown): Fields =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Fields) : {}

const PAGES = new Set(['webfetch', 'web_fetch', 'research_read_page'])
const SEARCHES = new Set(['websearch', 'web_search', 'social_search', 'research_search'])
const HELPERS = new Set(['task', 'agent'])
const QUIET = new Set([
  ...['grep', 'glob', 'ls', 'toolsearch', 'todowrite', 'bashoutput', 'killshell', 'killbash'],
  ...['enterplanmode', 'exitplanmode', 'skill', 'plan', 'plan_get', 'plan_update', 'todos'],
  ...['report_task', 'update_session_checkpoint', 'workflow_stage_report', 'loop_report'],
  ...['update_user_decision', 'withdraw_user_decision', 'message_react', 'team_directory'],
  ...['plugin_destinations', 'plugin_result', 'plugin_project_overview', 'plugin_project_thread'],
  ...['mexerica_docs', 'mexerica_settings_read', 'slack_members', 'skyberga_show'],
])
const LOOKS = /^(?:list|get|read|search|find)_|_(?:list|get|read|search|find|status|destinations)$/u
const SENDS = new Set([
  ...['slack_post', 'lark_post', 'channel_post', 'send_message_to_thread', 'meeting_chat'],
])
const SHOWN =
  /^(?:render_(?:chart|ui|artifact)|image_create|send_sticker|rename_conversation|mexerica_settings_propose|personal_(?:person|note|task)_(?:create|update))$/u

function ownRole(tool: string, input: Fields, chats: readonly string[]): CallRole {
  if (tool === 'request_user_decision') return { kind: 'ask' }
  if (QUIET.has(tool) || LOOKS.test(tool)) return { kind: 'quiet' }
  if (SENDS.has(tool)) {
    // In a chat, posting there is how the Bot answers: the person is reading it already.
    const answer = typeof input.channelId === 'string' && chats.includes(input.channelId)

    return { kind: 'message', ...(answer ? { shown: true as const } : {}) }
  }

  return { kind: 'action', tool, ...(SHOWN.test(tool) ? { shown: true as const } : {}) }
}

/**
 * The update without a title the agent wrote, or a tool's name read from it. The input is the
 * call's latest one: an update can bring the title alone.
 */
function named(update: ToolUpdate, input: unknown): ToolUpdate {
  const { mcpToolId, acpCall, ...rest } = update

  if (acpCall?.stated) return update
  if (!titledByItsText({ title: mcpToolId ?? update.title, rawInput: input })) return update
  const { tool, ...call } = acpCall ?? { started: false }
  const stated = tool === mcpToolId ? undefined : tool

  return { ...rest, title: '', acpCall: { ...call, ...(stated ? { tool: stated } : {}) } }
}

/** What the update says its call is, or null while it does not say. */
export function callRole(
  sent: ToolUpdate,
  input: unknown,
  chats: readonly string[],
): CallRole | null {
  const fields = fieldsOf(input)
  const update = named(sent, input)
  const runs = typeof fields.command === 'string' || Array.isArray(fields.command)

  // With no tool stated, a command line says more than a title: a shell's is often its command.
  if (runs && !update.mcpToolId && !update.acpCall?.tool && !update.acpCall?.fileKind)
    return { kind: 'command' }
  const own = nuphosToolName(update.mcpToolId ?? update.acpCall?.tool)
  const name = (own ?? update.acpCall?.tool ?? update.title).toLowerCase()

  if (PAGES.has(name)) return { kind: 'page', reads: true }
  if (SEARCHES.has(name)) return { kind: 'search', reads: true }
  if (own === 'local_exec') return { kind: 'command' }
  if (own) return ownRole(own, fields, chats)
  if (update.mcpToolId ?? update.acpCall?.tool?.startsWith('mcp__')) return { kind: 'action' }
  const mode = fileToolMode(update)

  if (mode) return mode === 'read' ? { kind: 'file', reads: true } : { kind: 'file' }
  if (name === 'bash' || runs) return { kind: 'command' }
  if (QUIET.has(name)) return { kind: 'quiet' }
  if (HELPERS.has(name)) return { kind: 'helper' }

  return null
}

const MAX_NAME = 80
/** Control, invisible and direction characters: a name never draws outside its own place. */
const UNSEEN = /[\p{C}\p{Zl}\p{Zp}]/gu

function shortName(value: string): string | undefined {
  const text = value.replace(UNSEEN, '').trim()
  const letters = Array.from(text)

  return letters.length > MAX_NAME
    ? `${letters.slice(0, MAX_NAME - 1).join('')}…`
    : text || undefined
}

/** What the call was about: a key to tell it from another, and the only name that is shown. */
export type Subject = { key: string; name?: string }

/** The last part of a path. An address gives no more than that: not its sign-in, query or fragment. */
function fileName(path: string): string {
  const address = /^[a-z][a-z\d+.-]+:\/\//iu.test(path)
  const url = address ? URL.parse(path) : null

  return (
    (address ? (url?.pathname ?? '') : path).split(/[\\/]/u).findLast(Boolean) ??
    url?.hostname ??
    ''
  )
}

function filePaths(update: ToolUpdate, input: Fields): string[] {
  const direct = input.file_path ?? input.filePath ?? input.path

  return [
    ...new Set([
      ...(update.acpCall?.fileLocations ?? []),
      ...(typeof direct === 'string' ? [direct] : []),
    ]),
  ]
}

export function subjectsOf(update: ToolUpdate, input: unknown, { kind }: CallRole): Subject[] {
  const fields = fieldsOf(input)

  if (kind === 'file')
    return filePaths(update, fields).map((path) => ({
      key: path,
      name: shortName(fileName(path)),
    }))
  if (kind === 'page' && typeof fields.url === 'string') {
    const url = URL.parse(fields.url)

    if (url && /^https?:$/u.test(url.protocol))
      return [{ key: url.href, name: shortName(url.hostname.replace(/^www\./u, '')) }]
  }
  if (kind === 'command' && fields.command !== undefined)
    return [{ key: JSON.stringify(fields.command) }]

  return []
}
