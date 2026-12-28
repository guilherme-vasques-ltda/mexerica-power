// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { createHash } from 'node:crypto'

import {
  MAX_REPEAT_SIGNATURES,
  callSignature,
  hasRealArguments,
  stableJson,
} from './repeat-detector'

import type { RepeatWarning } from './repeat-detector'
import type { PreviewAgentUpdate } from '@/lib/claude-code-preview/preview-agent-update'

export type FailureToolUpdate = Pick<
  Extract<PreviewAgentUpdate, { kind: 'tool' }>,
  'toolCallId' | 'acpCall' | 'parentToolUseId' | 'rawInput' | 'rawOutput'
> & { status?: string }
type Call = {
  started: boolean
  tool?: string
  input?: string
  parent?: string
  streamedResult?: true
  bashTerminal?: true
  terminalOutputDigest?: string | null
}
type Failure = { tool: string; input: string; result: string; parent?: string }

const FAILURE_THRESHOLD = 3
const MAX_RESULT_LENGTH = 64 * 1024
const MAX_JSON_DEPTH = 32

/** Bound the walk before sorting keys or serializing results for this observer. */
function fitsEvidenceBudget(value: unknown): boolean {
  let remaining = MAX_RESULT_LENGTH

  function visit(item: unknown, depth: number): boolean {
    if (--remaining < 0 || depth > MAX_JSON_DEPTH) return false
    if (typeof item === 'string') {
      remaining -= item.length

      return remaining >= 0
    }
    if (Array.isArray(item)) {
      if (item.length > remaining) return false

      for (const entry of item) {
        if (!visit(entry, depth + 1)) return false
      }

      return true
    }
    if (item && typeof item === 'object') {
      const fields = item as Record<string, unknown>

      for (const key in fields) {
        if (!Object.hasOwn(fields, key)) continue
        remaining -= key.length
        if (!visit(fields[key], depth + 1)) return false
      }

      return true
    }

    return item == null || typeof item === 'number' || typeof item === 'boolean'
  }

  return visit(value, 0)
}

export function record(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined
}

function failureSignature(update: FailureToolUpdate, call: Call, tool: string): string | undefined {
  if (tool !== 'Bash') return rawFailureSignature(update, tool)
  const code = update.acpCall?.bashTerminal?.exitCode

  if (
    update.status === 'failed' &&
    call.bashTerminal &&
    call.terminalOutputDigest &&
    code &&
    update.rawOutput == null
  )
    return `${String(code)}:${call.terminalOutputDigest}`
}

function rawFailureSignature(update: FailureToolUpdate, tool: string): string | undefined {
  const { status, rawOutput } = update
  const output = record(rawOutput)
  const mcp = record(output?.result) ?? output
  const mcpFailure = tool.startsWith('mcp__') && mcp?.isError === true

  // Some adapters mark the ACP call completed when MCP returned a valid error result.
  if (!mcpFailure && status !== 'failed') return
  const evidence = mcpFailure ? (mcp.structuredContent ?? mcp.content) : rawOutput

  if (!fitsEvidenceBudget(rawOutput) || !hasRealArguments(evidence)) return
  const json = stableJson(rawOutput)

  if (json.length <= MAX_RESULT_LENGTH) return createHash('sha256').update(json).digest('hex')
}

function terminal(status: string | undefined): boolean {
  return status === 'completed' || status === 'failed' || status === 'cancelled'
}

function sameFailure(previous: Failure | undefined, current: Failure): boolean {
  return (
    previous?.tool === current.tool &&
    previous.parent === current.parent &&
    previous.result === current.result
  )
}

function trackBashTerminal(
  call: Call,
  evidence: NonNullable<FailureToolUpdate['acpCall']>,
  started: boolean,
) {
  if (started && evidence.tool === 'Bash' && evidence.bashTerminal?.started)
    call.bashTerminal = true
  if (call.bashTerminal && evidence.bashTerminal?.outputDigest !== undefined)
    call.terminalOutputDigest = evidence.bashTerminal.outputDigest
}

/** Observe serial, completed calls. Keep the report and all evidence local to this turn. */
export function createRepeatedFailureDetector() {
  const pending = new Map<string, Call>()
  const finished = new Set<string>()
  const inputs: string[] = []
  let previous: Failure | undefined
  let overlapping = false
  let disabled = false
  const reset = () => {
    inputs.length = 0
    previous = undefined
  }
  const stop = () => {
    disabled = true
    pending.clear()
    finished.clear()
    reset()
  }

  const track = (update: FailureToolUpdate, acp: NonNullable<FailureToolUpdate['acpCall']>) => {
    const id = update.toolCallId
    const call = pending.get(id) ?? { started: false }

    const ended = terminal(update.status)
    const started = acp.started && !ended

    // A terminal-only event gives no evidence that the start preceded other calls.
    call.started ||= started
    call.tool = acp.tool ?? call.tool
    call.parent = update.parentToolUseId ?? call.parent
    if (call.tool && update.rawInput !== undefined)
      call.input = fitsEvidenceBudget(update.rawInput)
        ? (callSignature(call.tool, update.rawInput) ?? undefined)
        : undefined
    trackBashTerminal(call, acp, started)
    if (!ended && update.rawOutput != null) call.streamedResult = true
    pending.set(id, call)
    if (pending.size > 1) overlapping = true

    return call
  }

  const complete = (update: FailureToolUpdate, call: Call): Failure | undefined => {
    const inBatch = overlapping

    pending.delete(update.toolCallId)
    finished.add(update.toolCallId)
    if (pending.size === 0) overlapping = false
    if (inBatch || !call.started || !call.tool || !call.input || call.streamedResult) return
    if (update.status === 'cancelled' || update.acpCall?.didNotRun) return
    const result = failureSignature(update, call, call.tool)

    if (result) return { tool: call.tool, input: call.input, parent: call.parent, result }
  }

  return {
    observe(update: FailureToolUpdate): RepeatWarning | null {
      const { toolCallId, acpCall } = update

      if (disabled || !acpCall || finished.has(toolCallId)) return null
      if (!pending.has(toolCallId) && pending.size + finished.size >= MAX_REPEAT_SIGNATURES) {
        // Keep deduplication exact even if the runtime replays an old update late in the turn.
        stop()

        return null
      }
      const call = track(update, acpCall)

      if (!terminal(update.status)) return null
      const failure = complete(update, call)

      if (!failure || !sameFailure(previous, failure)) reset()
      if (!failure) return null
      previous = failure
      // Only the last three failures matter, even if an earlier input repeats.
      if (inputs.length === FAILURE_THRESHOLD) inputs.shift()
      inputs.push(failure.input)
      if (new Set(inputs).size < FAILURE_THRESHOLD) return null
      stop()

      return { toolCallId, count: FAILURE_THRESHOLD }
    },
    stop,
  }
}
