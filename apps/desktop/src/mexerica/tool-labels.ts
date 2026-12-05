// What the chat shows for a tool call. The internal tool server keeps its name; the
// person sees a plain label, in their language, never `mcp__<server>__<tool>`.

import { t } from '../i18n/index.ts'
import { brandText } from './brand.ts'
import { chatSettingsToolLabel } from './chat-settings/tool-labels.ts'

// `mcp__<server>__<tool>`, or `<server>: <tool>` as the server titles a call of its own server.
const MCP_TOOL = /^(?:select:)?(?:mcp__.+?__|nuphos-[\w-]+: )(.+)$/u
const INTERNAL = /^(?:select:)?(?:mcp__nuphos-|nuphos-[\w-]+: )/u

function known(tool: string): string | null {
  switch (tool) {
    case 'rename_conversation':
      return t('Rename conversation')
    case 'list_recent_conversations':
      return t('List recent conversations')
    case 'read_conversation':
      return t('Read conversation')
    case 'update_self':
      return t('Update this Bot')
    case 'create_bot':
      return t('Create a Bot')
    default:
      return null
  }
}

function plain(tool: string): string {
  const words = tool
    .replace(/nuphos/giu, '')
    .replace(/[_-]+/gu, ' ')
    .trim()

  return words.charAt(0).toUpperCase() + words.slice(1)
}

/** A tool name as people read it. Anything that is not an internal tool name is returned as is. */
export function toolDisplayName(name: string): string {
  const parts = name
    .replace(/^select:/u, '')
    .split(',')
    .map((part) => part.trim())
  const tools = parts.map((part) => MCP_TOOL.exec(part)?.[1] ?? null)

  if (tools.every((tool) => tool === null)) return name

  return parts
    .map((part, i) => {
      const tool = tools[i]
      return tool === null ? part : (known(tool) ?? plain(tool))
    })
    .join(', ')
}

/** Step titles the agent writes in English for its own tools, shown in the person's language. */
export function stepTitle(title: string): string {
  switch (title) {
    case 'Naming this task':
      return t('Naming this task')
    default:
      return brandText(title)
  }
}

/** The error a call shows: the tool's own text, or for an internal tool its label and "failed". */
export function toolErrorText(toolName: string, errorText: string, label: string): string {
  return INTERNAL.test(toolName) ? t('{label} failed', { label }) : brandText(errorText)
}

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

  if (INTERNAL.test(toolName)) return toolDisplayName(toolName)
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
const WORD_CHAR = /\w/u

function containsWord(text: string, word: string): boolean {
  for (let at = text.indexOf(word); at !== -1; at = text.indexOf(word, at + 1)) {
    const before = text.charAt(at - 1)
    const after = text.charAt(at + word.length)

    if (!WORD_CHAR.test(before) && !WORD_CHAR.test(after)) return true
  }

  return false
}

/**
 * A label the call brought with it, unless it shows an identifier (the tool's own name, an
 * `mcp__` name, a word joined by underscores, or the tool's name as a whole word in a sentence):
 * then the app's own label for the tool.
 */
export function shownToolLabel(label: string, toolName: string): string
export function shownToolLabel(label: string | null | undefined, toolName: unknown): string | null
export function shownToolLabel(label: string | null | undefined, toolName: unknown): string | null {
  if (label == null) return null
  const text = label.trim()
  const lower = text.toLowerCase()
  const name = typeof toolName === 'string' ? toolName.toLowerCase() : ''
  const identifier =
    text === toolName ||
    lower.includes('mcp__') ||
    (IDENTIFIER.test(text) && text.includes('_')) ||
    (name !== '' && containsWord(lower, name))

  return identifier ? mexericaToolLabel(typeof toolName === 'string' ? toolName : '') : label
}
