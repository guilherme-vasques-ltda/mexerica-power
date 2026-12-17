import { trackAgentProducer } from '@/lib/agent/producer-drain'
import { agentHostAway } from '@/lib/claude-code-preview/openab-acp-connect'
import { OpenAbConnectionLostError } from '@/lib/claude-code-preview/openab-acp-errors'
import { runtimeToolResult } from '@/lib/claude-code-preview/preview-tool-presentation'
import { classifyPreviewInterruption } from '@/lib/claude-code-preview/preview-transcript'
import { logError } from '@/lib/observability'

import { classifyToolUpdate, isIndeterminateConnectorOutput } from './write-doubt-classify'
import { loadWriteDoubtLead } from './write-doubt-prompt'
import {
  closeWriteStep,
  discardUnstartedStep,
  isDatabaseDisconnectedError,
  markReadCheckObserved,
  markToolInFlight,
  promoteStepToDoubt,
  promoteTurnOpenStepsToDoubt,
  recordOpenWriteStep,
  registerActiveTurn,
  settleVerifiedDoubtsOnCleanFinish,
  unmarkToolInFlight,
  unregisterActiveTurn,
} from './write-doubt-store'

export { loadWriteDoubtLead }

import type { WriteStepInput } from './write-doubt-store'
import type { WriteDoubtReason } from './write-doubt-types'
import type { PreviewAgentUpdate } from '@/lib/claude-code-preview/preview-agent-update'
import type { KnownTool } from '@/lib/claude-code-preview/unattended-permission'

export type WriteDoubtLifecycleStore = {
  recordOpenWriteStep: (
    input: WriteStepInput,
    options?: { fromApproval?: boolean; inProgress?: boolean },
  ) => Promise<boolean>
  discardUnstartedStep: (teamId: string, sessionId: string, toolCallId: string) => Promise<void>
  closeWriteStep: (
    teamId: string,
    sessionId: string,
    toolCallId: string,
    options?: { outcomeUnknown?: boolean; fallback?: WriteStepInput },
  ) => Promise<void>
  promoteStepToDoubt: (
    teamId: string,
    sessionId: string,
    toolCallId: string,
    reason: WriteDoubtReason,
  ) => Promise<void>
  promoteTurnOpenStepsToDoubt: (
    teamId: string,
    sessionId: string,
    turnKey: string,
    reason: WriteDoubtReason,
  ) => Promise<number>
  markReadCheckObserved: (
    teamId: string,
    sessionId: string,
    turnKey: string,
    readTool: string,
  ) => Promise<void>
  settleVerifiedDoubtsOnCleanFinish: (
    teamId: string,
    sessionId: string,
    turnKey: string,
    retriedTools: ReadonlySet<string>,
  ) => Promise<number>
}

const defaultStore: WriteDoubtLifecycleStore = {
  recordOpenWriteStep: (input, options) => recordOpenWriteStep(input, options),
  discardUnstartedStep: (t, s, id) => discardUnstartedStep(t, s, id),
  closeWriteStep: (t, s, id, options) => closeWriteStep(t, s, id, options),
  promoteStepToDoubt: (t, s, id, reason) => promoteStepToDoubt(t, s, id, reason),
  promoteTurnOpenStepsToDoubt: (t, s, k, reason) => promoteTurnOpenStepsToDoubt(t, s, k, reason),
  markReadCheckObserved: (t, s, k, tool) => markReadCheckObserved(t, s, k, tool),
  settleVerifiedDoubtsOnCleanFinish: (t, s, k, retried) =>
    settleVerifiedDoubtsOnCleanFinish(t, s, k, retried),
}

export function doubtReasonForInterruption(error: unknown, aborted: boolean): WriteDoubtReason {
  if (aborted) return 'cancelled'
  if (error instanceof OpenAbConnectionLostError || agentHostAway(error)) return 'disconnect'
  const lower = (error instanceof Error ? error.message : String(error)).toLowerCase()

  if (lower.includes('no turn progress') || lower.includes('stall')) return 'stall'
  const interruption = classifyPreviewInterruption(error, aborted)

  if (interruption.reason === 'timeout') return 'timeout'
  if (interruption.reason === 'cancelled') return 'cancelled'

  return 'error'
}

export function createWriteDoubtTracker(args: {
  teamId: string
  sessionId: string
  turnKey: string
  store?: WriteDoubtLifecycleStore
}) {
  const { teamId, sessionId, turnKey } = args
  const store = args.store ?? defaultStore
  const chains = new Map<string, Promise<void>>()
  const retriedTools = new Set<string>()
  const activeCallIds = new Set<string>()
  let readChain = Promise.resolve()

  registerActiveTurn(sessionId, turnKey)
  const releaseTracking = () => {
    unregisterActiveTurn(sessionId, turnKey)
    for (const id of activeCallIds) unmarkToolInFlight(sessionId, id)
    activeCallIds.clear()
  }

  const runSafe = (label: string, work: () => Promise<unknown>): Promise<void> =>
    trackAgentProducer(() =>
      work().then(
        () => undefined,
        (err: unknown) => {
          if (!isDatabaseDisconnectedError(err))
            logError(`mexerica.write_doubt.${label}`, err, { session_id: sessionId })
        },
      ),
    )

  const enqueue = (toolCallId: string, work: () => Promise<unknown>) => {
    const prev = chains.get(toolCallId) ?? Promise.resolve()
    const next = prev.then(() => runSafe('step_persist_failed', work))

    chains.set(toolCallId, next)
    void next.finally(() => {
      if (chains.get(toolCallId) === next) chains.delete(toolCallId)
    })
  }

  const flush = async () => {
    await Promise.allSettled([...chains.values(), readChain])
  }

  return {
    onToolUpdate(update: Extract<PreviewAgentUpdate, { kind: 'tool' }>, known?: KnownTool): void {
      const classified = classifyToolUpdate(update, known)
      const stepInput: WriteStepInput = {
        teamId,
        sessionId,
        toolCallId: update.toolCallId,
        turnKey,
        canonicalTool: classified.canonicalTool,
        displayName: classified.displayName,
        ...(classified.toolKind ? { toolKind: classified.toolKind } : {}),
        inputHash: classified.inputHash,
        argSummary: classified.argSummary,
      }

      if (update.acpCall?.didNotRun) {
        activeCallIds.delete(update.toolCallId)
        unmarkToolInFlight(sessionId, update.toolCallId)
        enqueue(update.toolCallId, () => store.closeWriteStep(teamId, sessionId, update.toolCallId))

        return
      }
      if (classified.isReadOnly) {
        const result = update.rawOutput ? runtimeToolResult(update.rawOutput) : null
        const indeterminate =
          isIndeterminateConnectorOutput(update.rawOutput) ||
          isIndeterminateConnectorOutput(update.contentText)

        if (
          classified.isVerificationRead &&
          update.status === 'completed' &&
          !result?.isError &&
          !indeterminate
        ) {
          readChain = readChain.then(() =>
            runSafe('read_verify_failed', () =>
              store.markReadCheckObserved(teamId, sessionId, turnKey, classified.canonicalTool),
            ),
          )
        }

        return
      }

      retriedTools.add(classified.canonicalTool)
      const outcomeUnknown =
        isIndeterminateConnectorOutput(update.rawOutput) ||
        isIndeterminateConnectorOutput(update.contentText)

      if (update.status === 'completed' || update.status === 'failed') {
        activeCallIds.delete(update.toolCallId)
        unmarkToolInFlight(sessionId, update.toolCallId)
        enqueue(update.toolCallId, () =>
          store.closeWriteStep(teamId, sessionId, update.toolCallId, {
            outcomeUnknown,
            fallback: stepInput,
          }),
        )

        return
      }
      if (update.status === 'cancelled' || update.status === 'stopped') {
        activeCallIds.delete(update.toolCallId)
        unmarkToolInFlight(sessionId, update.toolCallId)
        enqueue(update.toolCallId, async () => {
          await store.discardUnstartedStep(teamId, sessionId, update.toolCallId)
          await store.promoteStepToDoubt(teamId, sessionId, update.toolCallId, 'cancelled')
        })

        return
      }
      activeCallIds.add(update.toolCallId)
      markToolInFlight(sessionId, update.toolCallId)
      enqueue(update.toolCallId, () =>
        store.recordOpenWriteStep(stepInput, { inProgress: update.status === 'in_progress' }),
      )
    },
    async onInterrupted(error: unknown, aborted: boolean): Promise<void> {
      releaseTracking()
      await flush()
      await runSafe('interrupt_promote_failed', () =>
        store.promoteTurnOpenStepsToDoubt(
          teamId,
          sessionId,
          turnKey,
          doubtReasonForInterruption(error, aborted),
        ),
      )
    },
    async onHandedOff(): Promise<void> {
      // MEP-470: leave open steps open so the adopting replica closes them cleanly.
      releaseTracking()
      await flush()
    },
    async onCleanFinish(): Promise<void> {
      releaseTracking()
      await flush()
      await runSafe('clean_finish_settle_failed', () =>
        store.settleVerifiedDoubtsOnCleanFinish(teamId, sessionId, turnKey, retriedTools),
      )
    },
    flush,
  }
}

export async function recordAutonomousToolWriteGuard(
  teamId: string,
  sessionId: string,
  turnKey: string,
  update: Extract<PreviewAgentUpdate, { kind: 'tool' }>,
): Promise<void> {
  const classified = classifyToolUpdate(update)

  if (classified.isReadOnly) return
  const stepInput: WriteStepInput = {
    teamId,
    sessionId,
    toolCallId: update.toolCallId,
    turnKey,
    canonicalTool: classified.canonicalTool,
    displayName: classified.displayName,
    ...(classified.toolKind ? { toolKind: classified.toolKind } : {}),
    inputHash: classified.inputHash,
    argSummary: classified.argSummary,
  }
  const outcomeUnknown =
    isIndeterminateConnectorOutput(update.rawOutput) ||
    isIndeterminateConnectorOutput(update.contentText)

  try {
    if (update.acpCall?.didNotRun) {
      await closeWriteStep(teamId, sessionId, update.toolCallId)
    } else if (update.status === 'completed' || update.status === 'failed') {
      await closeWriteStep(teamId, sessionId, update.toolCallId, {
        outcomeUnknown,
        fallback: stepInput,
      })
    } else if (update.status === 'cancelled' || update.status === 'stopped') {
      await discardUnstartedStep(teamId, sessionId, update.toolCallId)
      await promoteStepToDoubt(teamId, sessionId, update.toolCallId, 'cancelled')
    } else {
      await recordOpenWriteStep(stepInput, { inProgress: update.status === 'in_progress' })
    }
  } catch (err) {
    if (!isDatabaseDisconnectedError(err))
      logError('mexerica.write_doubt.autonomous_step_failed', err, { session_id: sessionId })
  }
}
