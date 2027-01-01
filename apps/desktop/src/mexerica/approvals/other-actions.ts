// What an approval does when its tool is not Mexerica's: one of a connector, which the card names,
// or one the AI brings with it, whose titles come in English.
import { t } from '../../i18n/index.ts'
import { PLUGINS_BRAND_NAME } from '../brand.ts'
import { plain } from '../tool-labels.ts'

const inputOf = (input: unknown) =>
  (input && typeof input === 'object' ? input : {}) as Record<string, unknown>

const text = (value: unknown) => (typeof value === 'string' && value ? value : undefined)

type Call = { connector?: string; tool: string }

/** The connector and its tool, in the form each AI titles such a call. */
function connectorCall(title: string, input: unknown): Call | undefined {
  const fields = inputOf(input)

  // A tool of the catalog, whose own name is in the input.
  if (title.endsWith('mcp_call'))
    return typeof fields.tool === 'string'
      ? connectorCall(`mcp__${fields.tool}`, undefined)
      : undefined
  const end = title.startsWith('mcp__') ? title.indexOf('__', 6) : -1

  if (end !== -1 && end + 2 < title.length)
    return { connector: title.slice(5, end), tool: title.slice(end + 2) }
  const [, codex, called] = /^mcp\.([\w-]+)\.([\w.-]+)$/u.exec(title) ?? []

  if (codex && called) return { connector: codex, tool: called }
  // Cursor: `server-tool: tool`.
  const colon = title.indexOf(': ')
  const named = title.slice(colon + 2)
  const server = title.slice(0, Math.max(colon, 0))

  if (/^[\w.]+$/u.test(named) && server.endsWith(`-${named}`))
    return { connector: server.slice(0, -named.length - 1), tool: named }
  const bare = /^MCP Tool ([\w.-]+)$/u.exec(title)?.[1]

  if (bare) return { connector: text(fields.ServerName), tool: bare }
  // Grok names no connector, and OpenCode joins it to the tool with no mark between them.
  if (
    fields.variant === 'UseTool' ||
    (!isRuntime(title) && /^[a-z\d-]+(?:_[a-z\d]+)+$/iu.test(title))
  )
    return { tool: title }
}

/** A connector as its card names it. */
export const connectorName = (connector: string) =>
  connector.toLowerCase().includes('composio')
    ? PLUGINS_BRAND_NAME
    : connector
        .replace(/^mexerica-/u, '')
        .split(/[\s_-]+/u)
        .filter(Boolean)
        .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
        .join(' ')

/** The tool as its connector calls it, in words. */
const asWords = (tool: string) =>
  plain(
    tool.replace(/(?<=[a-z\d])(?=[A-Z])/gu, '_').replace(/[A-Z]+/gu, (caps) => caps.toLowerCase()),
  )

/** A call of a connected app, always with the connector's name where the AI gives it. */
export function connectorAction(title: string, input?: unknown): string | null {
  const call = connectorCall(title, input)

  if (!call) return null
  const tool = asWords(call.tool)

  return call.connector
    ? t('Use the {name} connector: {tool}', { name: connectorName(call.connector), tool })
    : t('Use a connected app: {tool}', { tool })
}

const RUNTIME: Record<string, () => string> = {
  read: () => t('Read a file'),
  write: () => t('Write a file'),
  edit: () => t('Edit a file'),
  multiedit: () => t('Edit a file'),
  notebookedit: () => t('Edit a file'),
  apply_patch: () => t('Edit a file'),
  glob: () => t('Search the files'),
  grep: () => t('Search the files'),
  list: () => t('Search the files'),
  ls: () => t('Search the files'),
  bash: () => t('Run a command'),
  powershell: () => t('Run a command'),
  shell: () => t('Run a command'),
  terminal: () => t('Run a command'),
  execute: () => t('Run a command'),
  exec: () => t('Run a command'),
  webfetch: () => t('Open a web page'),
  fetch: () => t('Open a web page'),
  websearch: () => t('Search the web'),
  task: () => t('Hand part of the work to a helper'),
  agent: () => t('Hand part of the work to a helper'),
  todowrite: () => t('Update its to-do list'),
  skill: () => t('Use a skill'),
  exitplanmode: () => t('Start the plan'),
  external_directory: () => t('Use a folder outside this one'),
  doom_loop: () => t('Repeat the same step'),
}

const isRuntime = (title: string) => Object.hasOwn(RUNTIME, title.toLowerCase())

const VERBS: Record<string, (name: string) => string> = {
  Read: (name) => t('Read {name}', { name }),
  Write: (name) => t('Write {name}', { name }),
  Edit: (name) => t('Edit {name}', { name }),
  Delete: (name) => t('Delete {name}', { name }),
  Fetch: (name) => t('Open {name}', { name }),
}

/** Whether the input holds `name`: a title the Agent wrote itself is left as it wrote it. */
const holds = (input: unknown, name: string) =>
  Object.values(inputOf(input)).some((value) => typeof value === 'string' && value.endsWith(name))

/** OpenCode titles a call with just the page or the file it is about. */
function bareTarget(title: string, input: unknown): string | null {
  const { url, filepath, diff } = inputOf(input)

  if (url === title) return t('Open {name}', { name: title })

  return filepath === title && typeof diff === 'string' ? t('Edit {name}', { name: title }) : null
}

/** A tool the AI brings with it, or a title it gives one, such as `Write notes.txt`. */
export function runtimeAction(title: string, input?: unknown): string | null {
  const lower = title.toLowerCase()

  if (Object.hasOwn(RUNTIME, lower)) return RUNTIME[lower]!()
  const [, verb = '', quoted, name = quoted] =
    /^([A-Z][a-z]+) (?:`([^`]+)`|(\S.*))$/u.exec(title) ?? []

  return name && Object.hasOwn(VERBS, verb) && (quoted || holds(input, name))
    ? VERBS[verb]!(name)
    : bareTarget(title, input)
}
