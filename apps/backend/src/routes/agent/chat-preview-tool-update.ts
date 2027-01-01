// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { logNonStringToolError } from '@/lib/claude-code-preview/non-string-tool-error'
import { isToolSearchTitle, nuphosToolName } from '@/lib/claude-code-preview/preview-agent-update'
import {
  TOOL_PRESENTATION,
  TOOL_PRESENTATION_FRAME,
  runtimeToolResult,
  isReusedClarification,
  oneLineTitle,
  runtimeToolOutput,
  shouldCheckPrivateClarification,
} from '@/lib/claude-code-preview/preview-tool-presentation'
import { INTERRUPTED_TOOL_ERROR } from '@/lib/claude-code-preview/preview-transcript'
import { withoutBotInstructions } from '@/mexerica/chat-settings/self-change-privacy'
import { shownCuaInput } from '@/mexerica/computer-use/native-cua'
import { shownToolError, shownToolOutput } from '@/mexerica/device-apps/model-only'
import { withoutOptionImages } from '@/mexerica/option-images/shown'
import { onlyRetitles } from '@/mexerica/dispatched-tool/title-words'
import { dropNotAsked } from '@/mexerica/not-asked'
import { outsideSignalsField } from '@/mexerica/outside-signals/detect'
import { ownSearchSignals } from '@/mexerica/outside-signals/tool-result'
import { stepMarks } from '@/mexerica/step-marks'
import { withoutImageData } from '@/mexerica/tool-images'

import type { createPreviewToolLog } from './chat-preview-tool-log'
import type { PreviewAgentUpdate } from '@/lib/claude-code-preview/preview-agent-update'
import type { PreviewToolAttribution } from '@/lib/claude-code-preview/preview-transcript'
import type { StepMarks } from '@/mexerica/step-marks'

const runtimeOwners = new WeakMap<object, Set<string>>()

/** Consumes backend-only ownership declarations, never forwards them as chat parts. */
export function consumePreviewToolPresentation(
  emit: (frame: Record<string, unknown>) => void,
  log: ReturnType<typeof createPreviewToolLog>,
  frame: Record<string, unknown>,
): boolean {
  // A marked frame belongs to the runtime's own ACP call: the transcript stores that
  // call's id, so the handler's id never becomes a card a client could keep beside it.
  const marked =
    frame[TOOL_PRESENTATION] === 'runtime' &&
    ['tool-input-available', 'tool-output-available', 'tool-output-error'].includes(
      String(frame.type),
    )

  if (frame.type !== TOOL_PRESENTATION_FRAME && !marked) return false
  if ((!marked && frame.owner !== 'runtime') || typeof frame.toolName !== 'string') return true
  const names = runtimeOwners.get(log) ?? new Set<string>()

  runtimeOwners.set(log, names)
  names.add(frame.toolName)
  for (const [id, state] of log.states) {
    if (state.toolName !== frame.toolName || !state.hidden) continue
    if (shouldCheckPrivateClarification(state.toolName, state.input)) continue
    state.hidden = false
    emit({
      type: 'tool-input-available',
      toolCallId: id,
      toolName: state.toolName,
      input: withoutOptionImages(shownCuaInput(state.toolName, state.input)) ?? {},
    })
    const step = log.list().find((entry) => entry.toolCallId === id)

    const signals = stepMarks(step ?? {})

    if (step?.errorText !== undefined)
      emitToolError(emit, id, state.toolName, step.errorText, signals)
    else if (step?.output !== undefined)
      emit({
        type: 'tool-output-available',
        toolCallId: id,
        output: withoutImageData(step.output),
        ...signals,
      })
  }

  return true
}

/** Emits a runtime tool's error, logging the producer if its errorText is not a string (#4920). */
function emitToolError(
  emit: (frame: Record<string, unknown>) => void,
  toolCallId: string,
  toolName: string | undefined,
  errorText: unknown,
  marks: StepMarks = {},
): void {
  const frame = { type: 'tool-output-error', toolCallId, errorText, ...marks }

  logNonStringToolError(frame, 'runtime', toolName)
  emit(frame)
}

/**
 * Mexerica: a call the live chat keeps hidden shows only that it ran and why it deserves
 * attention. What it asked and what it answered stay out, as without the warning: a title
 * can be the call's own words, so only the name of one of our tools is shown.
 */
function emitWarnedCall(
  emit: (frame: Record<string, unknown>) => void,
  { toolCallId, status }: { toolCallId: string; status?: string },
  toolName: string | undefined = 'tool',
  { outsideSignals, ...attribution }: PreviewToolAttribution,
): void {
  emit({ type: 'tool-input-available', toolCallId, toolName, input: {}, ...attribution })
  if (status === 'failed')
    emitToolError(emit, toolCallId, toolName, `${toolName} failed`, { outsideSignals })
  else emit({ type: 'tool-output-available', toolCallId, output: null, outsideSignals })
}

export function handlePreviewToolUpdate(
  emit: (frame: Record<string, unknown>) => void,
  log: ReturnType<typeof createPreviewToolLog>,
  update: Extract<PreviewAgentUpdate, { kind: 'tool' }>,
): void {
  const known = log.states.get(update.toolCallId)
  // Mexerica: a call keeps the tool it started as, whatever a later title says.
  const retitled = onlyRetitles(update, known)
  const title = retitled ? '' : oneLineTitle(update.title)
  const name = title === '' ? (known?.name ?? 'tool') : title
  const mcpToolId = retitled ? undefined : (update.mcpToolId ?? known?.mcpToolId)
  const classic = nuphosToolName(mcpToolId) ?? known?.mcpToolName
  const result = classic ? runtimeToolResult(update.rawOutput) : null
  const resultData = result ? runtimeToolOutput(result) : undefined
  const input = update.rawInput ?? known?.input
  const mayReuse = shouldCheckPrivateClarification(classic, input)

  if (mayReuse && isReusedClarification(resultData)) {
    log.discard(update.toolCallId)

    return
  }

  // Mexerica: a question a kept answer met was never asked.
  if (dropNotAsked(log, classic, update)) return

  const runtimeOwned =
    result !== null || (classic !== undefined && runtimeOwners.get(log)?.has(classic) === true)
  const displayName = classic ?? name
  // Mexerica: why what this call read may carry an order for the Bot, live and in the transcript.
  const signals = outsideSignalsField(
    update.outsideSignals ?? ownSearchSignals(classic, update.rawOutput ?? update.contentText),
  )
  // A lookup is told by the name the runtime gives the tool, not by its title alone.
  const lookup =
    classic === undefined &&
    isToolSearchTitle(name) &&
    (update.acpCall?.tool === 'ToolSearch' || known?.hidden === true)
  const checkingClarification =
    mayReuse && update.status !== 'completed' && update.status !== 'failed'
  const hidden =
    checkingClarification ||
    (update.revealed || runtimeOwned ? false : (known?.hidden ?? (lookup || classic !== undefined)))
  // Undefined until the call's input arrives; a steer can cut a call off before.
  const shownInput = withoutOptionImages(shownCuaInput(classic, input))
  const revealing = known?.hidden === true && !hidden
  const parentToolUseId = update.parentToolUseId ?? known?.parentToolUseId
  const attribution: PreviewToolAttribution = {
    ...(parentToolUseId ? { parentToolUseId } : {}),
    ...(update.subagent === true || known?.subagent === true ? { subagent: true as const } : {}),
  }

  if (!known || revealing || update.rawInput !== undefined || name !== known.name) {
    log.states.set(update.toolCallId, {
      name,
      toolName: classic ?? name,
      input,
      hidden,
      ...(classic ? { mcpToolName: classic } : {}),
      ...(mcpToolId ? { mcpToolId } : {}),
      ...(known?.fileChanges ? { fileChanges: known.fileChanges } : {}),
      ...attribution,
    })
    if (!lookup) log.record(update.toolCallId, classic ?? name, shownInput ?? {})
    if (!hidden) {
      emit({
        type: 'tool-input-available',
        toolCallId: update.toolCallId,
        toolName: displayName,
        input: shownInput ?? {},
        ...attribution,
      })
    }
  }
  // Mexerica: the latest notice of what the call changes stands alone.
  const fileChanges = update.acpCall?.fileChanges
  const state = log.states.get(update.toolCallId)

  if (fileChanges && state) log.states.set(update.toolCallId, { ...state, fileChanges })
  // A runtime can stamp the spawning call on a later update than the one that
  // recorded the step, so attribution is merged even when the fields above are
  // unchanged.
  if (update.parentToolUseId || update.subagent) log.attribute(update.toolCallId, attribution)
  if (signals.outsideSignals) {
    log.attribute(update.toolCallId, signals)
    if (hidden && (update.status === 'completed' || update.status === 'failed'))
      emitWarnedCall(emit, update, classic, { ...attribution, ...signals })
  }
  if (update.status === 'completed') {
    const { output } = withoutBotInstructions(
      {
        input,
        output: shownToolOutput(
          classic,
          input,
          result ? resultData : (update.rawOutput ?? update.contentText ?? null),
        ),
      },
      displayName,
    )

    if (result?.isError === true) {
      const errorText = log.fail(
        update.toolCallId,
        typeof output === 'string'
          ? output
          : output === null
            ? `${name} failed`
            : JSON.stringify(output),
      )

      if (!hidden) emitToolError(emit, update.toolCallId, displayName, errorText, signals)

      return
    }

    // The log keeps the whole result: the audit journal hashes it.
    log.complete(update.toolCallId, output)
    if (!hidden)
      emit({
        type: 'tool-output-available',
        toolCallId: update.toolCallId,
        output: withoutImageData(output),
        ...signals,
      })
  } else if (update.status === 'failed') {
    const errorText = shownToolError(classic, input, update, `${name} failed`)

    const cause = log.fail(update.toolCallId, errorText)

    if (update.needsFullAccess) log.attribute(update.toolCallId, { needsFullAccess: true })
    if (!hidden)
      emitToolError(emit, update.toolCallId, displayName, cause, {
        ...stepMarks(update),
        ...signals,
      })
  }
}

/** Calls still waiting on a result: the ones a steer arriving now could cut off. */
export function openToolCalls(log: ReturnType<typeof createPreviewToolLog>): string[] {
  return log
    .list()
    .filter((step) => step.output === undefined && step.errorText === undefined)
    .map((step) => step.toolCallId)
}

/**
 * A steer aborts the running cycle. A call it cut off while the model was
 * still writing its input never runs, so no result ever arrives and its timer
 * would tick until the turn ends. Once the agent answers the steer, close the
 * calls that were open at the steer and never got their input. A call with
 * input may be a background command that is still running, so it stays open.
 */
export function closeCallsCutOffBySteer(
  emit: (frame: Record<string, unknown>) => void,
  log: ReturnType<typeof createPreviewToolLog>,
  cutOff: readonly string[],
): void {
  const open = new Set(openToolCalls(log))

  for (const toolCallId of cutOff) {
    const state = log.states.get(toolCallId)

    if (!open.has(toolCallId) || state?.input !== undefined) continue
    const errorText = log.fail(toolCallId, INTERRUPTED_TOOL_ERROR)

    if (!state?.hidden) emitToolError(emit, toolCallId, state?.toolName, errorText)
  }
}

/** Calls open when the latest steer arrived, closed by the agent's next output. */
export function trackSteerCutOff(
  emit: (frame: Record<string, unknown>) => void,
  log: ReturnType<typeof createPreviewToolLog>,
) {
  let cutOff: string[] = []

  return {
    /** No update: streamed text. An update for a call open at the steer is not an answer. */
    observe(update?: PreviewAgentUpdate) {
      if (update?.kind === 'steering') {
        cutOff = openToolCalls(log)

        return
      }
      if (cutOff.length === 0) return
      if (update?.kind === 'tool' && cutOff.includes(update.toolCallId)) return
      closeCallsCutOffBySteer(emit, log, cutOff)
      cutOff = []
    },
  }
}
