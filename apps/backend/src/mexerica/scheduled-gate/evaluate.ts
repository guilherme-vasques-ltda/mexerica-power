// Mexerica (MEP-1207): evaluates a scheduled gate with fail-closed semantics.
// Logs only sanitized metadata (never args, headers, env values, or output bodies).
import { config } from '@/config'
import { logEvent } from '@/lib/observability'

import { errorSkip } from './error-skip'
import { runExecGate } from './exec-runner'
import { runHttpGate } from './http-runner'
import { liveReadsDeps, runReadsGate } from './reads/runner'

import type { GateEvaluationContext, GateEvaluationResult, ScheduledGate } from './types'

export async function evaluateScheduledGate(
  gate: ScheduledGate,
  ctx: GateEvaluationContext,
): Promise<GateEvaluationResult> {
  const startedAt = Date.now()
  const maxConcurrent = config.mexericaScheduledGate.maxConcurrent
  let result: GateEvaluationResult

  try {
    if (gate.kind === 'exec') {
      const execEnabled = ctx.execGatesEnabled ?? config.mexericaScheduledGate.execGatesEnabled
      const allowlist =
        ctx.execCommandAllowlist ?? config.mexericaScheduledGate.execCommandAllowlist

      if (!execEnabled) {
        result = errorSkip('exec', 'exec_gates_disabled', startedAt)
      } else if (
        !gate.ownerConsent?.approvedBy ||
        gate.ownerConsent.approvedBy !== ctx.ownerUserId
      ) {
        result = errorSkip('exec', 'owner_consent_missing', startedAt)
      } else {
        result = await runExecGate(gate, { maxConcurrent, allowlist })
      }
    } else if (gate.kind === 'http') {
      const httpEnabled = ctx.httpGatesEnabled ?? config.mexericaScheduledGate.httpGatesEnabled

      result = httpEnabled
        ? await runHttpGate(gate, {
            maxConcurrent,
            lookup: ctx.lookup,
            request: ctx.request,
            excerptChars: ctx.excerptChars,
          })
        : errorSkip('http', 'http_gates_disabled', startedAt)
    } else if (gate.kind === 'reads') {
      result = await runReadsGate({
        gate,
        ownerUserId: ctx.ownerUserId,
        source: ctx.source,
        sourceId: ctx.sourceId,
        enabled: ctx.readsGatesEnabled ?? config.mexericaGateReads.enabled,
        deps: { ...liveReadsDeps(), ...ctx.reads },
      })
    } else {
      result = errorSkip('http', 'unsupported_gate_kind', startedAt)
    }
  } catch {
    result = errorSkip(gate.kind, 'evaluation_error', startedAt)
  }

  const fields = {
    source: ctx.source,
    source_id: ctx.sourceId,
    ...(result.kind === 'reads' && ctx.messageId ? { message_id: ctx.messageId } : {}),
    gate_kind: result.kind,
    decision: result.decision,
    reason: result.reason,
    ...(result.errored ? { errored: true } : {}),
    duration_ms: result.durationMs,
    ...(result.exitCode !== undefined ? { exit_code: result.exitCode } : {}),
    ...(result.statusCode !== undefined ? { status_code: result.statusCode } : {}),
    ...(result.outputBytes !== undefined ? { output_bytes: result.outputBytes } : {}),
    ...(result.truncated ? { truncated: true } : {}),
  }

  if (result.errored) {
    logEvent('warn', 'mexerica.scheduled_gate.error', fields)
  } else if (result.decision === 'skip') {
    logEvent('info', 'mexerica.scheduled_gate.skipped_by_gate', fields)
  } else {
    logEvent('info', 'mexerica.scheduled_gate.evaluated', fields)
  }

  return result
}
