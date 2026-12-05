import { t } from '../i18n/index.ts'

import { chatSettingsToolLabel } from './chat-settings/tool-labels.ts'

const READ = new Set(['read', 'read_file', 'view', 'notebookread'])
const EDIT = new Set([
  'edit',
  'multiedit',
  'write',
  'write_file',
  'str_replace_editor',
  'apply_patch',
  'notebookedit',
])
const RUN = new Set([
  'bash',
  'shell',
  'local_exec',
  'exec',
  'run_command',
  'bashoutput',
  'killshell',
])
const FIND = new Set(['grep', 'glob', 'ls', 'find', 'list_files', 'search_files'])
const FETCH = new Set(['webfetch', 'web_fetch', 'fetch'])
const SEARCH = new Set(['websearch', 'web_search'])
const SUBTASK = new Set(['task', 'agent'])
const TODOS = new Set(['todowrite', 'todos'])

/**
 * What the chat and the audit timeline call a tool when its call carries no description of its
 * own, in the app's language: never the raw tool name nor the `mcp__` prefix a runtime gives it.
 */
export function mexericaToolLabel(toolName: string): string {
  const settings = chatSettingsToolLabel(toolName)

  if (settings) return settings
  const lower = toolName.toLowerCase()

  if (lower.startsWith('mcp__'))
    return lower.includes('composio')
      ? t('Using Mexerica Plugins|tool')
      : t('Using a connected app|tool')
  if (READ.has(lower)) return t('Reading a file|tool')
  if (EDIT.has(lower)) return t('Editing a file|tool')
  if (RUN.has(lower)) return t('Running a command|tool')
  if (FIND.has(lower)) return t('Searching files|tool')
  if (FETCH.has(lower)) return t('Opening a web page|tool')
  if (SEARCH.has(lower)) return t('Searching the web|tool')
  if (SUBTASK.has(lower)) return t('Running a subtask|tool')
  if (TODOS.has(lower)) return t('Updating the to-do list|tool')

  return t('Using a tool|tool')
}

/** The same tool named as a thing, for sentences such as "{toolName} call" in the audit timeline. */
export function mexericaToolNoun(toolName: string): string {
  const lower = toolName.toLowerCase()
  const name = lower.includes('__') ? lower.slice(lower.lastIndexOf('__') + 2) : lower

  if (name === 'mexerica_settings_read' || name === 'mexerica_settings_propose')
    return t('Mexerica settings|noun')
  if (lower.startsWith('mcp__'))
    return lower.includes('composio') ? t('Mexerica Plugins|noun') : t('Connected app|noun')
  if (READ.has(lower)) return t('File read|noun')
  if (EDIT.has(lower)) return t('File edit|noun')
  if (RUN.has(lower)) return t('Command|noun')
  if (FIND.has(lower)) return t('File search|noun')
  if (FETCH.has(lower)) return t('Web page|noun')
  if (SEARCH.has(lower)) return t('Web search|noun')
  if (SUBTASK.has(lower)) return t('Subtask|noun')
  if (TODOS.has(lower)) return t('To-do list|noun')

  return t('Tool|noun')
}

const IDENTIFIER = /^[\w.-]+$/u

/**
 * A label the call brought with it, unless it is only an identifier (the tool's own name, an
 * `mcp__` name or any word joined by underscores): then the app's own label for the tool.
 */
export function shownToolLabel(label: string, toolName: string): string
export function shownToolLabel(label: string | null | undefined, toolName: unknown): string | null
export function shownToolLabel(label: string | null | undefined, toolName: unknown): string | null {
  if (label == null) return null
  const text = label.trim()
  const identifier =
    text === toolName ||
    text.toLowerCase().startsWith('mcp__') ||
    (IDENTIFIER.test(text) && text.includes('_'))

  return identifier ? mexericaToolLabel(typeof toolName === 'string' ? toolName : '') : label
}
