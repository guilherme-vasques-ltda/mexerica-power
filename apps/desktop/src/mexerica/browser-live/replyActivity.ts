import type { Message } from '../../components/agent/panel/model'
import type { ToolPart } from '../../components/agent/panel/parts'

const actions = new Set([
  'open',
  'navigate',
  'look',
  'act',
  'verify',
  'handoff',
  'show',
  'stop',
  'close',
  'eval',
  'fill',
  'screenshot',
])

export type BrowserStep = {
  operation: string
  action: string
  state: 'done' | 'failed' | 'working' | 'approval'
  mode?: 'local' | 'managed'
  domain?: string
}

const isBrowserCall = (part: ToolPart) =>
  part.toolName === 'local_browser' && part.toolCallId.startsWith('nuphos-')

const awaitingDecision = (part: ToolPart) =>
  part.state === 'approval-requested' || part.state === 'approval-responded'

type LegacyDisplay = 'hidden' | 'paused' | 'controls' | 'preview'

function legacyDisplay(part: ToolPart, previous: LegacyDisplay): LegacyDisplay {
  const input = part.input as { mode?: unknown } | undefined
  const output = part.output as { approved?: unknown; isError?: unknown } | undefined

  if (input?.mode !== undefined && input.mode !== 'local') return 'hidden'
  if (awaitingDecision(part) || part.approval?.approved === false || output?.approved !== undefined)
    return previous === 'hidden' ? 'hidden' : 'paused'
  if (input?.mode === 'local') return previous === 'hidden' ? 'hidden' : 'controls'

  return part.state === 'output-available' && output?.isError !== true ? 'preview' : 'controls'
}

function stepOf(part: ToolPart): BrowserStep | undefined {
  const input = part.input as { action?: unknown; mode?: unknown } | undefined
  const action = input?.action
  const output = part.output as
    | {
        approved?: unknown
        ok?: unknown
        isError?: unknown
        mode?: unknown
        finished?: unknown
        domain?: unknown
        tab?: unknown
      }
    | undefined

  if (typeof action !== 'string') return
  const managed = input?.mode === 'managed'
  const waiting = awaitingDecision(part)
  const failed =
    part.state === 'output-error' ||
    output?.isError === true ||
    part.approval?.approved === false ||
    output?.approved === false

  if (failed || waiting || output?.approved === true)
    return {
      operation: part.toolCallId,
      action,
      state: failed ? 'failed' : waiting ? 'approval' : 'working',
      ...(managed ? { mode: 'managed' as const } : {}),
    }
  if (!actions.has(action)) return
  // Older servers identify a successful local execution only in the redacted result.
  const localExecution =
    !part.approval &&
    (input?.mode === 'local' ||
      (input?.mode === undefined && part.state === 'output-available' && output?.ok === true))
  const mode = managed ? 'managed' : localExecution ? 'local' : undefined
  const finished = managed && output?.mode === 'managed' ? output.finished === true : undefined
  const domain =
    finished &&
    typeof output?.tab === 'number' &&
    Number.isSafeInteger(output.tab) &&
    output.tab > 0 &&
    typeof output.domain === 'string' &&
    /^[a-z\d.-]{1,253}$/iu.test(output.domain)
      ? output.domain
      : undefined
  const state =
    managed && part.state === 'output-available' && finished !== true
      ? 'failed'
      : part.state === 'output-available'
        ? 'done'
        : 'working'

  return {
    operation: part.toolCallId,
    action,
    state,
    mode,
    ...(managed ? { domain } : {}),
  }
}

export function browserReplyActivity(messages: readonly Message[], runningReply?: string | null) {
  const byMessage = new Map<string, BrowserStep[]>()
  const seen = new Set<string>()
  const duplicates = new Set<string>()
  let latest: string | undefined
  let inCurrentRun = runningReply === undefined
  let previewBlocked = false
  let legacyBrowser: LegacyDisplay = 'hidden'

  for (const message of messages) {
    if (message.id === runningReply) {
      inCurrentRun = true
      if (legacyBrowser === 'preview') legacyBrowser = 'controls'
    }
    if (message.role === 'user') {
      latest = undefined
      previewBlocked = false
      continue
    }
    // An autonomous run can start after the preceding assistant reply.
    if (message.turnOrigin === 'autonomous') {
      latest = undefined
      previewBlocked = false
    }
    const steps: BrowserStep[] = []

    for (const part of message.parts) {
      if (part.type !== 'tool' || !isBrowserCall(part)) continue
      legacyBrowser = legacyDisplay(part, legacyBrowser)
      const step = stepOf(part)

      if (!step) continue
      if (seen.has(step.operation)) duplicates.add(step.operation)
      seen.add(step.operation)
      steps.push(step)
      if (inCurrentRun && step.state === 'approval') previewBlocked = true
    }
    if (steps.length) {
      if (inCurrentRun) latest = message.id
      byMessage.set(message.id, steps.slice(-7))
    }
  }

  if (!inCurrentRun && legacyBrowser === 'preview') legacyBrowser = 'controls'

  return { byMessage, latest, duplicates, previewBlocked, legacyBrowser }
}
