import { randomUUID } from 'node:crypto'

import { logError } from '@/lib/observability'

import { redactInlineSecrets } from './write-doubt-redact'
import {
  isDatabaseDisconnectedError,
  listOpenDoubts,
  reconcileOrphanedOpenSteps,
} from './write-doubt-store'
import {
  MAX_ARG_SUMMARY_CHARS,
  MAX_DISPLAY_NAME_CHARS,
  MAX_PROMPT_DOUBTS,
} from './write-doubt-types'

import type { WriteStepGuardCollection } from './write-doubt-store'
import type { WriteDoubtSummary } from './write-doubt-types'

const UNSAFE_PROMPT_CHARS = /[\p{Cc}\p{Cf}]+/gu
const DELIMITER_CHARS = /[<>{}[\]`]/gu

function cleanField(value: string, maxChars: number): string {
  const collapsed = redactInlineSecrets(value)
    .replace(UNSAFE_PROMPT_CHARS, ' ')
    .replace(DELIMITER_CHARS, '')
    .replace(/\s+/gu, ' ')
    .trim()

  return collapsed.length > maxChars ? `${collapsed.slice(0, maxChars - 1)}…` : collapsed
}

/**
 * Deterministic read-first recovery notice injected into the turn lead whenever
 * open interrupted-write doubts exist. Formatting does not consume or clear doubts.
 */
export function formatWriteDoubtRecoveryNotice(doubts: readonly WriteDoubtSummary[]): string {
  if (doubts.length === 0) return ''
  const shown = doubts.slice(0, MAX_PROMPT_DOUBTS)
  const lines = [
    '[INTERRUPTED_WRITE_RECOVERY]',
    'One or more side-effecting tool calls in this conversation were interrupted or returned an uncertain outcome.',
    'Mandatory protocol:',
    '1. Do NOT blindly repeat any operation listed below.',
    '2. Run a read-only check first to verify whether the previous operation already took effect.',
    '3. If the read check confirms the effect already happened, continue without re-running it.',
    '4. Only re-invoke a listed tool if verification shows it did not happen (or cannot be verified); it will require explicit single-use confirmation from the user.',
    'Uncertain operations:',
  ]

  for (const doubt of shown) {
    const tool = cleanField(doubt.canonicalTool, MAX_DISPLAY_NAME_CHARS) || 'tool'
    const display = cleanField(doubt.displayName, MAX_DISPLAY_NAME_CHARS)
    const label = display && display !== tool ? `${tool} (${display})` : tool
    const reason = cleanField(doubt.doubtReason, 40) || 'error'
    const started = doubt.startedAt instanceof Date ? doubt.startedAt.toISOString() : ''
    const args = cleanField(doubt.argSummary, MAX_ARG_SUMMARY_CHARS)
    const hash = cleanField(doubt.inputHash, 32)
    const parts = [
      `tool=${label}`,
      ...(started ? [`startedAt=${started}`] : []),
      `reason=${reason}`,
      ...(hash ? [`inputHash=${hash}`] : []),
      ...(args ? [`args=${args}`] : []),
    ]

    lines.push(`- ${parts.join(' | ')}`)
  }
  if (doubts.length > shown.length) {
    lines.push(`- (+${String(doubts.length - shown.length)} earlier uncertain write(s) omitted)`)
  }
  lines.push('[/INTERRUPTED_WRITE_RECOVERY]')

  return lines.join('\n')
}

export async function loadWriteDoubtLead(
  teamId: string,
  sessionId: string,
  turnKey?: string,
  col?: WriteStepGuardCollection,
): Promise<string> {
  const key = turnKey ?? randomUUID()

  try {
    await reconcileOrphanedOpenSteps(teamId, sessionId, key, col)
    const doubts = await listOpenDoubts(teamId, sessionId, MAX_PROMPT_DOUBTS, col)

    return formatWriteDoubtRecoveryNotice(doubts)
  } catch (err) {
    if (isDatabaseDisconnectedError(err)) return ''
    logError('mexerica.write_doubt.lead_load_failed', err, { session_id: sessionId })

    return formatWriteDoubtRecoveryNotice([
      {
        id: '',
        canonicalTool: 'previous_side_effect',
        displayName: 'previous_side_effect',
        inputHash: 'unknown',
        argSummary: 'write-doubt ledger unavailable; verify prior state before repeating writes',
        startedAt: new Date(0),
        doubtReason: 'error',
        doubtedAt: new Date(0),
      },
    ])
  }
}
