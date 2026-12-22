import { isOutsideOutputBlock } from '@/mexerica/outside-content'

import { detectOutsideSignals, readOutsideSignals } from './detect'

import type { OutsideSignal, OutsideSignalsField } from './detect'

type Fields = Record<string, unknown>

const OWN_SEARCH_TOOLS = new Set(['web_search', 'web_fetch', 'social_search'])
const CLAUDE_WEB_TOOLS = new Set(['WebFetch', 'WebSearch'])
const OWN_SERVER_RE = /^nuphos-(?:tools|credentials)$/
const MAX_DEPTH = 8
const MAX_TEXT_CHARS = 2 * 1024 * 1024

function fieldsOf(value: unknown): Fields | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Fields) : undefined
}

function parsedJson(text: string): unknown {
  if (!/^\s*[[{]/.test(text)) return undefined
  try {
    return JSON.parse(text) as unknown
  } catch {
    return undefined
  }
}

/** Every text inside a result, reading JSON carried as text too, up to a total size. */
function textsOf(result: unknown): string {
  const texts: string[] = []
  let left = MAX_TEXT_CHARS

  const visit = (value: unknown, depth: number) => {
    if (left <= 0 || depth > MAX_DEPTH) return
    if (typeof value === 'string') {
      const inner = parsedJson(value)

      if (inner !== undefined && depth < MAX_DEPTH) {
        visit(inner, depth + 1)

        return
      }
      texts.push(value.slice(0, left))
      left -= value.length
    } else if (Array.isArray(value)) {
      for (const item of value) visit(item, depth + 1)
    } else if (value && typeof value === 'object') {
      const fields = value as Fields

      if (fields.type === 'image' || fields.type === 'audio') return
      for (const item of Object.values(fields)) visit(item, depth + 1)
    }
  }

  visit(result, 0)

  return texts.join('\n')
}

const contentOf = (result: unknown): unknown[] => {
  if (Array.isArray(result)) return result
  const content = fieldsOf(result)?.content

  return Array.isArray(content) ? content : []
}

const outsideServer = (server: string, result: unknown) =>
  !OWN_SERVER_RE.test(server) || contentOf(result).some(isOutsideOutputBlock)

/** What an outside tool answered, when the runtime sends the server the text the Bot read. */
function outsideResult(payload: Fields): unknown {
  const claudeTool = fieldsOf(fieldsOf(payload._meta)?.claudeCode)?.toolName

  if (typeof claudeTool === 'string') {
    if (CLAUDE_WEB_TOOLS.has(claudeTool)) return payload.rawOutput
    const server = /^mcp__(.+?)__/.exec(claudeTool)?.[1]

    return server && outsideServer(server, payload.rawOutput) ? payload.rawOutput : undefined
  }
  // Codex wraps an MCP call as { server, tool, arguments } and its answer as { result, error }.
  const input = fieldsOf(payload.rawInput)
  const output = fieldsOf(payload.rawOutput)

  if (typeof input?.server !== 'string' || typeof input.tool !== 'string') return undefined
  if (!output || !('result' in output)) return undefined

  return outsideServer(input.server, output.result) ? output : undefined
}

/**
 * The reasons in a finished call to a tool that reads from outside, from the runtime's own
 * update. Covers Claude Code (web and MCP) and Codex (MCP): the others do not send the server
 * the whole text, or do not say which tool ran.
 */
export function outsideResultSignals(payload: Fields): OutsideSignalsField {
  if (payload.status !== 'completed' && payload.status !== 'failed') return {}
  const result = outsideResult(payload)

  if (result === undefined || result === null) return {}
  const outsideSignals = detectOutsideSignals(textsOf(result))

  return outsideSignals.length > 0 ? { outsideSignals } : {}
}

/** The reasons our own search already found, in the answer it gave the Bot. */
export function ownSearchSignals(toolName: string | undefined, output: unknown): OutsideSignal[] {
  if (!toolName || !OWN_SEARCH_TOOLS.has(toolName)) return []

  const find = (value: unknown, depth: number): Fields | undefined => {
    if (depth > MAX_DEPTH) return undefined
    if (typeof value === 'string') return find(parsedJson(value), depth + 1)
    if (Array.isArray(value)) {
      for (const item of value) {
        const found = find(item, depth + 1)

        if (found) return found
      }

      return undefined
    }
    const fields = fieldsOf(value)

    if (!fields || 'injectionSignalsDetected' in fields) return fields

    return find(Object.values(fields), depth + 1)
  }

  return readOutsideSignals(find(output, 0)?.outsideSignals)
}

/** The reasons already stored, by tool call. */
export function storedOutsideSignals(stored: readonly unknown[]): Map<unknown, OutsideSignal[]> {
  const kept = new Map<unknown, OutsideSignal[]>()

  for (const part of stored) {
    const signals = readOutsideSignals(fieldsOf(part)?.outsideSignals)

    if (signals.length > 0) kept.set(fieldsOf(part)?.toolCallId, signals)
  }

  return kept
}

/** A sync from an app that does not know the field cannot erase what the server stored. */
export function keepOutsideSignals(
  incoming: unknown[],
  kept: ReadonlyMap<unknown, OutsideSignal[]>,
): unknown[] {
  if (kept.size === 0) return incoming

  return incoming.map((part) => {
    const fields = fieldsOf(part)
    const outsideSignals = typeof fields?.toolCallId === 'string' && kept.get(fields.toolCallId)

    return outsideSignals ? { ...fields, outsideSignals } : part
  })
}
