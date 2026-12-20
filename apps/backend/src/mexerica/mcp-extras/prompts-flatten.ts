import { McpListError } from '@/lib/mcp/remote-declaration'

import type { McpPromptArgument, McpPromptDescriptor } from './types'

export const MAX_PROMPT_TEXT = 20_000

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function cleanPromptText(raw: unknown, max: number): string | undefined {
  if (typeof raw !== 'string') return undefined
  let out = ''

  for (const ch of raw) {
    const code = ch.codePointAt(0) ?? 0

    if (code === 127 || (code < 32 && code !== 9 && code !== 10 && code !== 13)) continue
    out += ch
  }
  const trimmed = out.trim()

  return trimmed ? Array.from(trimmed).slice(0, max).join('') : undefined
}

export function parsePromptArguments(rawArgs: unknown): McpPromptArgument[] {
  if (!Array.isArray(rawArgs)) return []
  const args: McpPromptArgument[] = []

  for (const item of rawArgs.slice(0, 30)) {
    if (!isRecord(item)) continue
    const name = cleanPromptText(item.name, 128)

    if (!name) continue
    const title = cleanPromptText(item.title, 200)
    const description = cleanPromptText(item.description, 500)

    args.push({
      name,
      ...(title ? { title } : {}),
      ...(description ? { description } : {}),
      required: item.required === true,
    })
  }

  return args
}

export function parsePromptsPage(
  result: Record<string, unknown>,
  serverId: string,
  serverName: string,
): McpPromptDescriptor[] {
  if (!Array.isArray(result.prompts)) return []
  const list: McpPromptDescriptor[] = []

  for (const item of result.prompts) {
    if (!isRecord(item)) continue
    const name = cleanPromptText(item.name, 128)

    if (!name) continue
    const title = cleanPromptText(item.title, 200)
    const description = cleanPromptText(item.description, 500)

    list.push({
      serverId,
      serverName,
      name,
      ...(title ? { title } : {}),
      ...(description ? { description } : {}),
      arguments: parsePromptArguments(item.arguments),
    })
  }

  return list
}

export function flattenPromptMessages(
  messages: unknown,
  maxChars = MAX_PROMPT_TEXT,
): { text: string; omitted: number; truncated: boolean } {
  if (!Array.isArray(messages)) throw new McpListError('Prompt response contained no messages')
  const parts: string[] = []
  let omitted = 0

  for (const msg of messages) {
    if (!isRecord(msg)) continue
    const blocks = Array.isArray(msg.content) ? msg.content : msg.content ? [msg.content] : []

    for (const block of blocks) {
      if (!isRecord(block)) continue
      if (block.type === 'text' && typeof block.text === 'string') {
        if (block.text.length > 0) parts.push(block.text)
      } else if (block.type === 'resource' && isRecord(block.resource)) {
        if (typeof block.resource.text === 'string' && block.resource.text.length > 0) {
          parts.push(block.resource.text)
        } else {
          omitted++
        }
      } else {
        omitted++
      }
    }
  }
  const joined = parts.join('\n\n')

  if (!joined.trim() && omitted === 0) {
    throw new McpListError('Prompt returned empty content')
  }
  const chars = Array.from(joined)

  if (chars.length > maxChars) {
    return { text: chars.slice(0, maxChars).join(''), omitted, truncated: true }
  }

  return { text: joined, omitted, truncated: false }
}
