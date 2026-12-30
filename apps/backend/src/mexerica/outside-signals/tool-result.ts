import { carriesWarning } from '@/mexerica/outside-check/warning'
import { isOutsideOutputBlock } from '@/mexerica/outside-content'

import { detectOutsideSignals, outsideSignalsField, readOutsideSignals } from './detect'

import type { OutsideSignalsField, ShownSignal } from './detect'

type Fields = Record<string, unknown>

const OWN_SEARCH_TOOLS = new Set([
  'web_search',
  'web_fetch',
  'social_search',
  'research_search',
  'research_read_page',
])

export const CLAUDE_WEB_TOOLS: ReadonlySet<string> = new Set(['WebFetch', 'WebSearch'])
const OWN_TOOLS_SERVER = 'nuphos-tools'
const OWN_SERVER_RE = /^nuphos-(?:tools|credentials)$/
const MAX_DEPTH = 8
// The gateway caps a whole update at 8 MiB; a longer text than this is read as it is, unparsed.
const MAX_JSON_CHARS = 2 * 1024 * 1024

function fieldsOf(value: unknown): Fields | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Fields) : undefined
}

export function parsedJson(text: string): unknown {
  if (text.length > MAX_JSON_CHARS || !/^\s*[[{]/.test(text)) return undefined
  try {
    return JSON.parse(text) as unknown
  } catch {
    return undefined
  }
}

/** Every text inside a result, reading JSON carried as text too. The detector bounds its length. */
export function textsOf(result: unknown): string {
  const texts: string[] = []

  const visit = (value: unknown, depth: number) => {
    if (depth > MAX_DEPTH) return
    if (typeof value === 'string') {
      const inner = parsedJson(value)

      if (inner !== undefined && depth < MAX_DEPTH) {
        visit(inner, depth + 1)

        return
      }
      texts.push(value)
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

/** Why a result carries the warning: a model is only asked about what the detector lets through. */
function warnedSignals(result: unknown): ShownSignal[] {
  const text = textsOf(result)

  if (!carriesWarning(text)) return []
  const found = detectOutsideSignals(text)

  return found.length > 0 ? found : ['model_check']
}

function carriesOutsideBlock(result: unknown): boolean {
  const answer = fieldsOf(fieldsOf(result)?.result) ?? fieldsOf(result)
  const content = Array.isArray(result) ? result : answer?.content

  return Array.isArray(content) && content.some(isOutsideOutputBlock)
}

type FinishedCall = { server?: string; tool: string; result: unknown }

/** The call an update ends, when the runtime names its tool. */
function finishedCall(payload: Fields): FinishedCall | undefined {
  const claudeTool = fieldsOf(fieldsOf(payload._meta)?.claudeCode)?.toolName

  if (typeof claudeTool === 'string') {
    const [prefix, server, ...tool] = claudeTool.split('__')

    return prefix === 'mcp' && server && tool.length > 0
      ? { server, tool: tool.join('__'), result: payload.rawOutput }
      : { tool: claudeTool, result: payload.rawOutput }
  }
  // Codex wraps an MCP call as { server, tool, arguments } and its answer as { result, error }.
  const input = fieldsOf(payload.rawInput)
  const output = fieldsOf(payload.rawOutput)

  if (typeof input?.server !== 'string' || typeof input.tool !== 'string') return undefined

  return output && 'result' in output
    ? { server: input.server, tool: input.tool, result: output }
    : undefined
}

/**
 * The reasons in a finished call to a tool that reads from outside, from the runtime's own
 * update. Covers Claude Code (web and MCP) and Codex (MCP): the others do not send the server
 * the whole text, or do not say which tool ran.
 */
export function outsideResultSignals(payload: Fields): OutsideSignalsField {
  if (payload.status !== 'completed' && payload.status !== 'failed') return {}
  const { server, tool, result } = finishedCall(payload) ?? {}

  if (!tool || result === undefined || result === null) return {}
  const outside = server
    ? !OWN_SERVER_RE.test(server) || carriesOutsideBlock(result)
    : CLAUDE_WEB_TOOLS.has(tool)

  if (outside) {
    return outsideSignalsField([
      ...detectOutsideSignals(textsOf(result)),
      ...(server ? warnedSignals(result) : []),
    ])
  }

  // A service read from the command line answers there, with its warning.
  if (!server && tool === 'Bash') return outsideSignalsField(warnedSignals(result))

  return server === OWN_TOOLS_SERVER ? outsideSignalsField(ownSearchSignals(tool, result)) : {}
}

/** The reasons our own search already found, in the answer it gave the Bot. */
export function ownSearchSignals(toolName: string | undefined, output: unknown): ShownSignal[] {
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

  const known = readOutsideSignals(find(output, 0)?.outsideSignals)

  return known.length > 0 ? known : warnedSignals(output)
}

/** The reasons already stored, by tool call. */
export function storedOutsideSignals(stored: readonly unknown[]): Map<unknown, ShownSignal[]> {
  const kept = new Map<unknown, ShownSignal[]>()

  for (const part of stored) {
    const signals = readOutsideSignals(fieldsOf(part)?.outsideSignals)

    if (signals.length > 0) kept.set(fieldsOf(part)?.toolCallId, signals)
  }

  return kept
}

/** A sync from an app that does not know the field cannot erase what the server stored. */
export function keepOutsideSignals(
  incoming: unknown[],
  kept: ReadonlyMap<unknown, ShownSignal[]>,
): unknown[] {
  if (kept.size === 0) return incoming

  return incoming.map((part) => {
    const fields = fieldsOf(part)
    const outsideSignals = typeof fields?.toolCallId === 'string' && kept.get(fields.toolCallId)

    return outsideSignals ? { ...fields, outsideSignals } : part
  })
}
