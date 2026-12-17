import {
  isToolSearchTitle,
  nuphosToolName,
  parseToolUpdate,
} from '@/lib/claude-code-preview/preview-agent-update'
import { DISPATCH_TOOL } from '@/lib/claude-code-preview/preview-tools/antigravity-dispatcher'
import { classifyTool } from '@/mexerica/composio-action-parts'

import {
  fingerprintToolInput,
  isIndeterminateConnectorOutput,
  summarizeRedactedArgs,
} from './write-doubt-redact'
import { NON_VERIFICATION_TOOLS, canReadVerifyDoubt } from './write-doubt-scope'
import { MAX_DISPLAY_NAME_CHARS } from './write-doubt-types'

import type { OpenAbPermissionRequest } from '@/lib/claude-code-preview/openab-acp-session'
import type { PreviewAgentUpdate } from '@/lib/claude-code-preview/preview-agent-update'
import type { KnownTool } from '@/lib/claude-code-preview/unattended-permission'

export {
  canReadVerifyDoubt,
  fingerprintToolInput,
  isIndeterminateConnectorOutput,
  summarizeRedactedArgs,
}

const READ_ONLY_NATIVE_TOOLS = new Set([
  'Read',
  'Glob',
  'Grep',
  'LS',
  'TodoRead',
  'WebSearch',
  'ToolSearch',
  'ask_user',
  'ask_human',
  'request_user_input',
  'request_user_decision',
])

const READ_ONLY_NUPHOS_TOOLS = new Set([
  'plugin_destinations',
  'plugin_status',
  'plugin_result',
  'plugin_project_overview',
  'plugin_project_thread',
  'channel_read',
  'team_directory',
  'memory_get',
  'skill_list',
  'list_tasks',
  'list_recent_conversations',
  'read_conversation',
  'list_session_resources',
  'list_agent_runtimes',
  'list_boxes',
  'list_user_decisions',
  'port_forward_list',
  'wiki_search',
  'wiki_read',
  'bot_documents_list',
  'bot_documents_read',
  'berga_overview',
  'berga_directory',
  'list_credentials',
])

const KNOWN_MUTATOR_TOOLS = new Set([
  'Bash',
  'Edit',
  'Write',
  'MultiEdit',
  'NotebookEdit',
  'TodoWrite',
  'WebFetch',
  'local_exec',
  'local_terminal',
  'local_cua',
  'local_browser',
  'local_upload',
  'local_download',
  'channel_post',
  'message_react',
  'plugin_propose',
  'plugin_local_finish',
  'meeting_join',
  'vault_get',
])

const READ_ONLY_ACP_KINDS = new Set(['read', 'search', 'think'])
const CONTROL_CHARS = /\p{Cc}+/gu

export type ClassifiedToolCall = {
  canonicalTool: string
  displayName: string
  toolKind?: string
  isReadOnly: boolean
  isVerificationRead: boolean
  inputHash: string
  argSummary: string
}

function readClaudeCodeToolName(toolCall: OpenAbPermissionRequest['toolCall']): string | undefined {
  if (typeof toolCall.metaToolName === 'string' && toolCall.metaToolName.trim()) {
    return toolCall.metaToolName.trim()
  }
  const metaName = toolCall._meta?.claudeCode?.toolName

  return typeof metaName === 'string' && metaName.trim() ? metaName.trim() : undefined
}

export function sanitizeDisplayName(raw: string): string {
  const cleaned = raw.replace(CONTROL_CHARS, ' ').replace(/\s+/gu, ' ').trim()
  const base = cleaned || 'tool'

  return base.length > MAX_DISPLAY_NAME_CHARS
    ? `${base.slice(0, MAX_DISPLAY_NAME_CHARS - 1)}…`
    : base
}

export function canonicalToolKey(input: {
  title?: string
  mcpToolId?: string
  acpTool?: string
  name?: string
  knownMcpToolName?: string
}): string {
  if (input.knownMcpToolName) return sanitizeDisplayName(input.knownMcpToolName)
  if (input.acpTool === 'Bash') return 'Bash'
  const nuphos = nuphosToolName(input.mcpToolId)

  if (nuphos) return sanitizeDisplayName(nuphos)
  if (input.mcpToolId) return sanitizeDisplayName(input.mcpToolId)
  if (input.acpTool) return sanitizeDisplayName(input.acpTool)
  if (input.name?.trim()) return sanitizeDisplayName(input.name)
  const title = (input.title ?? '').trim()
  const withoutSelect = title.startsWith('select:') ? title.slice('select:'.length) : title
  const fromTitle = nuphosToolName(withoutSelect)

  if (fromTitle) return sanitizeDisplayName(fromTitle)

  return sanitizeDisplayName(withoutSelect || 'tool')
}

function isDispatcherSchemaCheck(canonicalTool: string, rawInput: unknown): boolean {
  if (canonicalTool !== DISPATCH_TOOL) return false
  if (!rawInput || typeof rawInput !== 'object' || Array.isArray(rawInput)) return true

  return !Object.hasOwn(rawInput, 'arguments')
}

export function isReadOnlyTool(input: {
  canonicalTool: string
  title?: string
  toolKind?: string
  rawInput?: unknown
  tags?: readonly string[]
}): boolean {
  const { canonicalTool, title, toolKind, rawInput, tags } = input

  if (title && isToolSearchTitle(title)) return true
  if (isDispatcherSchemaCheck(canonicalTool, rawInput)) return true
  if (KNOWN_MUTATOR_TOOLS.has(canonicalTool)) return false
  if (READ_ONLY_NATIVE_TOOLS.has(canonicalTool)) return true
  if (READ_ONLY_NUPHOS_TOOLS.has(canonicalTool)) return true
  if (toolKind && READ_ONLY_ACP_KINDS.has(toolKind)) return true
  if (tags) {
    const effects = classifyTool(tags)

    if (effects && effects.length === 1 && effects[0] === 'read') return true
  }

  return false
}

export function classifyToolUpdate(
  update: Pick<
    Extract<PreviewAgentUpdate, { kind: 'tool' }>,
    'title' | 'mcpToolId' | 'acpCall' | 'rawInput' | 'toolKind'
  >,
  known?: KnownTool,
): ClassifiedToolCall {
  const rawInput = update.rawInput ?? known?.input
  const canonicalTool = canonicalToolKey({
    title: update.title,
    mcpToolId: update.mcpToolId,
    acpTool: update.acpCall?.tool ?? known?.acpToolName,
    knownMcpToolName: known?.mcpToolName,
  })
  const readOnly = isReadOnlyTool({
    canonicalTool,
    title: update.title,
    toolKind: update.toolKind,
    rawInput,
  })
  const verificationRead =
    readOnly &&
    !NON_VERIFICATION_TOOLS.has(canonicalTool) &&
    !isToolSearchTitle(update.title) &&
    !isDispatcherSchemaCheck(canonicalTool, rawInput)

  return {
    canonicalTool,
    displayName: sanitizeDisplayName(update.title || canonicalTool),
    ...(update.toolKind ? { toolKind: update.toolKind } : {}),
    isReadOnly: readOnly,
    isVerificationRead: verificationRead,
    inputHash: fingerprintToolInput(rawInput),
    argSummary: summarizeRedactedArgs(rawInput),
  }
}

export function classifyPermissionTool(
  toolCall: OpenAbPermissionRequest['toolCall'],
  known?: KnownTool,
): ClassifiedToolCall {
  const parsed = parseToolUpdate(toolCall.toolCallId, { ...toolCall })
  const rawInput =
    (parsed.kind === 'tool' ? parsed.rawInput : undefined) ?? toolCall.rawInput ?? known?.input
  const metaName = readClaudeCodeToolName(toolCall) ?? known?.acpToolName
  const parsedMcpId = parsed.kind === 'tool' ? parsed.mcpToolId : undefined
  const mcpToolId = metaName === 'Bash' ? undefined : parsedMcpId
  const parsedAcpTool = parsed.kind === 'tool' ? parsed.acpCall?.tool : undefined
  const canonicalTool = canonicalToolKey({
    title: toolCall.title,
    mcpToolId,
    acpTool: parsedAcpTool ?? metaName,
    name: toolCall.name,
    knownMcpToolName: known?.mcpToolName,
  })
  const readOnly = isReadOnlyTool({
    canonicalTool,
    title: toolCall.title,
    toolKind: toolCall.toolKind,
    rawInput,
  })
  const verificationRead =
    readOnly &&
    !NON_VERIFICATION_TOOLS.has(canonicalTool) &&
    !isToolSearchTitle(toolCall.title) &&
    !isDispatcherSchemaCheck(canonicalTool, rawInput)

  return {
    canonicalTool,
    displayName: sanitizeDisplayName(
      toolCall.name ??
        metaName ??
        (parsed.kind === 'tool' ? parsed.title : toolCall.title) ??
        canonicalTool,
    ),
    ...(toolCall.toolKind ? { toolKind: toolCall.toolKind } : {}),
    isReadOnly: readOnly,
    isVerificationRead: verificationRead,
    inputHash: fingerprintToolInput(rawInput),
    argSummary: summarizeRedactedArgs(rawInput),
  }
}
