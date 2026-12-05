// What the chat shows for a tool call. The internal tool server keeps its name; the
// person sees a plain label, in their language, never `mcp__<server>__<tool>`.

import { t } from '../i18n/index.ts'
import { brandText } from './brand.ts'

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
