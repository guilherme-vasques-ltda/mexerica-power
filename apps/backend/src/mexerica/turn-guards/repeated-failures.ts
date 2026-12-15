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
}
type Failure = { tool: string; input: string; result: string; parent?: string }

const FAILURE_THRESHOLD = 3
const MAX_RESULT_LENGTH = 64 * 1024

function record(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined
}

function failureSignature(update: FailureToolUpdate, tool: string): string | undefined {
  const { status, rawOutput } = update
  const output = record(rawOutput)
  const mcp = record(output?.result) ?? output
  const mcpFailure = tool.startsWith('mcp__') && mcp?.isError === true

  // Some adapters mark the ACP call completed when MCP returned a valid error result.
  if (!mcpFailure && status !== 'failed') return
  const evidence = mcpFailure ? (mcp.structuredContent ?? mcp.content) : rawOutput

  try {
    if (!hasRealArguments(evidence)) return
    const json = stableJson(rawOutput)

    if (json.length <= MAX_RESULT_LENGTH) return createHash('sha256').update(json).digest('hex')
  } catch {
    // An unusually deep adapter payload is outside the observer's coverage.
  }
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

/** Observe serial, completed calls. Keep the report and all evidence local to this turn. */
export function createRepeatedFailureDetector() {
  const pending = new Map<string, Call>()
  const finished = new Set<string>()
  const inputs = new Set<string>()
  let previous: Failure | undefined
  let overlapping = false
  let disabled = false
  const reset = () => {
    inputs.clear()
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

    // A terminal-only event gives no evidence that the start preceded other calls.
    call.started ||= acp.started && !ended
    call.tool = acp.tool ?? call.tool
    call.parent = update.parentToolUseId ?? call.parent
    if (call.tool) call.input = callSignature(call.tool, update.rawInput) ?? call.input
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
    const result = failureSignature(update, call.tool)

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

      if (!failure || !sameFailure(previous, failure) || inputs.has(failure.input)) reset()
      if (!failure) return null
      previous = failure
      inputs.add(failure.input)
      if (inputs.size < FAILURE_THRESHOLD) return null
      stop()

      return { toolCallId, count: FAILURE_THRESHOLD }
    },
    stop,
  }
}
