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
