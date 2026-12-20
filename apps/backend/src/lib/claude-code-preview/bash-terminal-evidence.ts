// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { createHash } from 'node:crypto'

/** Observer-only metadata. Terminal text stays on its existing display path. */
export type BashTerminalEvidence = {
  started?: true
  outputDigest?: string | null
  exitCode?: number
}

const MAX_OUTPUT_LENGTH = 64 * 1024
const INCOMPLETE_OUTPUT =
  /\[Output truncated|<persisted-output>|\[Command was aborted before completion\]|(?:Command|Bash) (?:is )?running in background/i

function field(value: unknown, key: string): unknown {
  return value && typeof value === 'object' ? (value as Record<string, unknown>)[key] : undefined
}

function outputDigest(output: unknown, delta: unknown, toolCallId: string): string | null {
  const data = field(output, 'data')

  if (
    delta !== undefined ||
    field(output, 'terminal_id') !== toolCallId ||
    typeof data !== 'string' ||
    data.length > MAX_OUTPUT_LENGTH ||
    !data.trim() ||
    INCOMPLETE_OUTPUT.test(data)
  )
    return null

  return createHash('sha256').update(data).digest('hex')
}

function failedExitCode(exit: unknown, terminalId: string): number | undefined {
  const code = field(exit, 'exit_code')

  if (
    field(exit, 'terminal_id') === terminalId &&
    field(exit, 'signal') === null &&
    typeof code === 'number' &&
    Number.isSafeInteger(code) &&
    code > 0
  )
    return code
}

/** The pinned Claude adapter reports a complete replacement and a separate exit. */
export function bashTerminalEvidence(
  meta: unknown,
  toolCallId: string,
  terminalId: string | undefined,
): BashTerminalEvidence | undefined {
  const info = field(meta, 'terminal_info')
  const output = field(meta, 'terminal_output')
  const delta = field(meta, 'terminal_output_delta')
  const exit = field(meta, 'terminal_exit')

  if (info === undefined && output === undefined && delta === undefined && exit === undefined)
    return

  const evidence: BashTerminalEvidence = {}

  if (terminalId === toolCallId) {
    if (field(info, 'terminal_id') === terminalId) evidence.started = true
    const code = failedExitCode(exit, terminalId)

    if (code !== undefined) evidence.exitCode = code
  }
  if (output !== undefined || delta !== undefined)
    evidence.outputDigest = outputDigest(output, delta, toolCallId)

  return evidence
}
