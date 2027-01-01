/* eslint-disable max-lines -- every tool label is listed in one place */
// What the chat shows for a tool call. The internal tool server keeps its name; the
// person sees a plain label, in their language, never `mcp__<server>__<tool>`.

import { t } from '../i18n/index.ts'

import { ownAction } from './approvals/own-actions.ts'
import { brandText } from './brand.ts'
import { chatSettingsToolLabel } from './chat-settings/tool-labels.ts'
import { integrationToolLabel } from './integration-tool-labels.ts'

const SERVER = /^[\w-]+$/u

/**
 * The tool in `mcp__<server>__<tool>`, or in `nuphos-<server>: <tool>` as the server titles a call
 * of its own server; null for any other name. Read by position, so no input makes it backtrack.
 */
function mcpTool(name: string): string | null {
  const part = name.startsWith('select:') ? name.slice('select:'.length) : name

  if (part.startsWith('mcp__')) {
    const end = part.indexOf('__', 'mcp__'.length + 1)
    const tool = end === -1 ? '' : part.slice(end + 2)

    return tool === '' || tool.includes('\n') ? null : tool
  }
  const colon = part.indexOf(': ')

  if (!part.startsWith('nuphos-') || colon === -1) return null
  const tool = part.slice(colon + 2)

  return SERVER.test(part.slice('nuphos-'.length, colon)) && tool !== '' && !tool.includes('\n')
    ? tool
    : null
}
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
    case 'local_data':
      return t('Local databases')
    case 'device_app':
      return t('Use an app on your device')
    case 'send_attachments':
      return t('Send attachments')
    case 'transcribe_media':
      return t('Transcribe audio or video')
    case 'translate_text':
      return t('Translate text')
    case 'method_propose':
      return t('Suggest a way of working')
    case 'read_bot_package':
      return t('Read its own instructions')
    case 'render_ui':
      return t('Show a visual block')
    default:
      return integrationToolLabel(tool)
  }
}

/**
 * What tools of any connected app are often called, in the person's language. A name that says
 * nothing without its input, such as `read` or `write`, stays out: approvals know it by that name.
 */
function common(tool: string): string | null {
  switch (tool.toLowerCase().replaceAll('-', '_')) {
    case 'share':
      return t('Share')
    case 'search':
      return t('Search')
    case 'send':
      return t('Send')
    case 'create':
      return t('Create')
    case 'delete':
      return t('Delete')
    case 'send_message':
      return t('Send message')
    case 'send_email':
      return t('Send email')
    case 'create_task':
      return t('Create task')
    case 'delete_task':
      return t('Delete task')
    case 'update_page':
      return t('Update page')
    case 'delete_page':
      return t('Delete page')
    case 'add_comment':
      return t('Add comment')
    default:
      return null
  }
}

/** The tool's bare name, out of what Mexerica's own servers and each AI put before it. */
function bareName(title: string): string {
  if (/^mcp__(?:nuphos|mexerica)-/u.test(title)) return title.slice(title.indexOf('__', 5) + 2)
  if (!title.startsWith('nuphos-')) return title
  const colon = title.indexOf(': ')

  return colon === -1 ? title.slice(title.indexOf('_') + 1) : title.slice(colon + 2)
}

/**
 * What a call of one of Mexerica's own tools does, by its bare name or as its own servers title it;
 * null for any other, also when another server gives its tool the same name.
 */
export function ownToolAction(title: string): string | null {
  const tool = bareName(title)

  return known(tool) ?? ownAction(tool)
}

/** A tool's own name as words: `plugin_status` reads "Plugin status". */
export function plain(tool: string): string {
  const known = common(tool)

  if (known) return known
  const words = tool
    .replace(/nuphos/giu, '')
    .replace(/[_-]+/gu, ' ')
    .trim()

  return words.charAt(0).toUpperCase() + words.slice(1)
}

/** The tools a name stands for: `select:a,b` lists several, any other name is one. */
function toolList(name: string): string[] {
  if (!name.startsWith('select:')) return [name]

  return name
    .slice('select:'.length)
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
}

/** A tool name as people read it. Anything that is not an internal tool name is returned as is. */
export function toolDisplayName(name: string): string {
  const parts = name
    .replace(/^select:/u, '')
    .split(',')
    .map((part) => part.trim())
  const tools = parts.map(mcpTool)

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
  return title === 'Naming this task' ? t('Naming this task') : brandText(title)
}

const NAME_CHAR = /[\w-]/u

/**
 * A tool's own text with every `mcp__` name, and the failing tool's own name as a whole word,
 * named as the app names that tool; the rest of the text, its cause and codes, stays.
 */
export function toolOwnText(toolName: string, text: string): string {
  let out = ''
  let at = 0

  for (let start = text.indexOf('mcp__'); start !== -1; start = text.indexOf('mcp__', at)) {
    let end = start

    while (end < text.length && NAME_CHAR.test(text.charAt(end))) end += 1
    out += text.slice(at, start) + mexericaToolNoun(text.slice(start, end))
    at = end
  }
  out += text.slice(at)

  if (toolName === '') return brandText(out)
  const noun = mexericaToolNoun(toolName)
  const short = shortToolName(toolName)
  const named = replaceWord(out, toolName, noun)

  return brandText(
    short !== toolName && /[_A-Z-]/u.test(short) ? replaceWord(named, short, noun) : named,
  )
}

/** A tool's own name without its server, in either `mcp__server__tool` or `server: tool` form. */
export function shortToolName(toolName: string): string {
  const cut = Math.max(toolName.lastIndexOf('__'), toolName.lastIndexOf(': '))

  return cut === -1 ? toolName : toolName.slice(cut + 2).trim()
}

/** The error a call shows: the tool's own text, or for an internal tool its label and "failed". */
export function toolErrorText(toolName: string, errorText: string, label: string): string {
  return INTERNAL.test(toolName) ? t('{label} failed', { label }) : toolOwnText(toolName, errorText)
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
  const names = toolList(toolName)

  if (names.length > 1) return [...new Set(names.map(mexericaToolLabel))].join(', ')
  const name = names[0] ?? ''
  const settings = chatSettingsToolLabel(name)

  if (settings) return settings
  const lower = name.toLowerCase()
  const internal = INTERNAL.test(name) ? mcpTool(name) : null

  if (internal) {
    const label = known(internal) ?? groupLabel(internal.toLowerCase())

    return label ?? t('Using a tool|tool')
  }
  if (lower.startsWith('mcp__'))
    return lower.includes('composio')
      ? t('Using Mexerica Plugins|tool')
      : t('Using a connected app|tool')

  return groupLabel(lower) ?? t('Using a tool|tool')
}

/** The label of one of Mexerica's own tools, from its bare name; generic for any other. */
export function nativeToolLabel(toolName: string): string {
  return ownToolAction(toolName) ?? t('Using a tool|tool')
}

/** What a runtime's own tool does, by its lowercased name; null for any other. */
function groupLabel(lower: string): string | null {
  if (READ.has(lower)) return t('Reading a file|tool')
  if (EDIT.has(lower)) return t('Editing a file|tool')
  if (RUN.has(lower)) return t('Running a command|tool')
  if (FIND.has(lower)) return t('Searching files|tool')
  if (FETCH.has(lower)) return t('Opening a web page|tool')
  if (SEARCH.has(lower)) return t('Searching the web|tool')
  if (SUBTASK.has(lower)) return t('Running a subtask|tool')
  if (TODOS.has(lower)) return t('Updating the to-do list|tool')

  return null
}

/** Whether a label only says that some tool is in use, as `mexericaToolLabel` words it. */
export function isProgressLabel(label: string): boolean {
  const progress = new Set([
    t('Using a tool|tool'),
    t('Using a connected app|tool'),
    t('Using Mexerica Plugins|tool'),
    t('Reading a file|tool'),
    t('Editing a file|tool'),
    t('Running a command|tool'),
    t('Searching files|tool'),
    t('Opening a web page|tool'),
    t('Searching the web|tool'),
    t('Running a subtask|tool'),
    t('Updating the to-do list|tool'),
  ])

  return label.split(', ').every((part) => progress.has(part))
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

function replaceWord(text: string, word: string, by: string): string {
  let out = ''
  let at = 0

  for (let found = text.indexOf(word); found !== -1; found = text.indexOf(word, found + 1)) {
    const whole =
      found >= at &&
      !WORD_CHAR.test(text.charAt(found - 1)) &&
      !WORD_CHAR.test(text.charAt(found + word.length))

    if (whole) {
      out += text.slice(at, found) + by
      at = found + word.length
    }
  }

  return out + text.slice(at)
}

const containsWord = (text: string, word: string) => replaceWord(text, word, '') !== text

/**
 * A label the call brought with it, unless it shows an identifier (the tool's own name, an
 * `mcp__` name, a word joined by underscores, or the tool's name as a whole word in a sentence):
 * then the app's own label for the tool. Any other label is shown as a step title.
 */
export function shownToolLabel(label: string, toolName: string): string
export function shownToolLabel(label: string | null | undefined, toolName: unknown): string | null
export function shownToolLabel(label: string | null | undefined, toolName: unknown): string | null {
  if (label == null) return null
  const text = label.trim()
  const lower = text.toLowerCase()
  const tool = typeof toolName === 'string' ? toolName : ''
  const name = tool.toLowerCase()
  const isName =
    text === tool ||
    text.startsWith('select:') ||
    mcpTool(text) !== null ||
    (IDENTIFIER.test(text) && text.includes('_'))

  if (isName) return mexericaToolLabel(text)
  const short = shortToolName(name)

  if (
    lower.includes('mcp__') ||
    (name !== '' && containsWord(lower, name)) ||
    (short !== '' && containsWord(lower, short))
  )
    return mexericaToolLabel(tool)

  return stepTitle(label)
}
