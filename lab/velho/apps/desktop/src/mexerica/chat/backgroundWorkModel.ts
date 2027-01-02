// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Inspired by BackgroundWorkDetails.tsx from pingdotgg/t3code (MIT License).
import { shellsFromRuntimeState } from '../../components/agent/panel/shells.ts'
import { formatWorkDuration } from '../../components/agent/panel/streamText.ts'
import { subAgentsOf, subThreadsOf } from '../../components/agent/summary/chatSummaryModel.ts'
import { t } from '../../i18n/index.ts'
import { workStatusOf } from '../work-tree/workStatus.ts'

import type { AgentConversation } from '../../api/agent-types.ts'
import type { SubAgent } from '../../components/agent/summary/chatSummaryModel.ts'
import type { RuntimeExecution } from '../../lib/runtimeExecution.ts'
import type { AgentProvider } from '../../types/runtime.ts'
import type { WorkStatus } from '../work-tree/workStatus.ts'

/** How long a finished sub-task stays visible inline after its last activity. */
export const RECENT_DONE_WINDOW_MS = 6 * 60 * 60 * 1000

/** Maximum characters shown in a command output preview before expanding. */
export const OUTPUT_PREVIEW_LIMIT = 400

/** Hard cap for expanded command output so huge terminal buffers never stall layout. */
export const OUTPUT_MAX_DISPLAY_LIMIT = 32_768

/** Maximum rows shown inline before offering incremental expansion. */
export const INLINE_VISIBLE_LIMIT = 12

export type BackgroundSubTaskItem = {
  id: string
  kind: 'subtask'
  sessionId: string
  agentId: string
  title: string
  state: WorkStatus
  elapsedSeconds: number | null
  avatar?: string
  avatarBackground?: string
  provider?: AgentProvider | null
  runtimeId?: string
}

export type BackgroundCommandItem = {
  id: string
  kind: 'command' | 'task'
  label: string
  fullOutput: string
  outputPreview: string
  outputTruncated: boolean
}

export type BackgroundWorkItem = BackgroundSubTaskItem | BackgroundCommandItem

export type BackgroundWorkModel = {
  items: BackgroundWorkItem[]
  activeCount: number
  /** Of the active ones, those waiting for the viewer: active, but not running. */
  waitingCount: number
  doneCount: number
  hasActive: boolean
  hasItems: boolean
}

function parseTimestampMs(value: string | undefined): number | null {
  if (!value) return null
  const parsed = Date.parse(value)

  return Number.isFinite(parsed) ? parsed : null
}

function isRecentDone(conversation: AgentConversation, now: number): boolean {
  const referenceMs =
    parseTimestampMs(conversation.lastActiveAt) ?? parseTimestampMs(conversation.createdAt)

  if (referenceMs === null) return false

  return now - referenceMs <= RECENT_DONE_WINDOW_MS
}

function computeElapsedSeconds(
  conversation: AgentConversation,
  state: WorkStatus,
  now: number,
): number | null {
  const createdMs = parseTimestampMs(conversation.createdAt)
  const lastActiveMs = parseTimestampMs(conversation.lastActiveAt)

  if (state !== 'running' && state !== 'waiting') {
    if (createdMs === null || lastActiveMs === null) return null
    const seconds = Math.floor((lastActiveMs - createdMs) / 1000)

    return seconds >= 1 ? seconds : null
  }

  const startMs = createdMs ?? lastActiveMs

  if (startMs === null) return null
  const seconds = Math.floor((now - startMs) / 1000)

  return seconds >= 1 ? seconds : null
}

function subTaskItemOf(subAgent: SubAgent, now: number): BackgroundSubTaskItem {
  const { conversation, state } = subAgent
  const firstFace = conversation.faces?.[0]
  const rawTitle = conversation.title.trim()

  return {
    id: `subtask:${conversation.sessionId}`,
    kind: 'subtask',
    sessionId: conversation.sessionId,
    agentId: firstFace?.id ?? conversation.sessionId,
    title: rawTitle.length > 0 ? rawTitle : t('Untitled task'),
    state,
    elapsedSeconds: computeElapsedSeconds(conversation, state, now),
    avatar: firstFace?.agent?.avatar,
    avatarBackground: firstFace?.agent?.avatarBackground,
    provider: firstFace?.agent?.provider ?? null,
    runtimeId: conversation.runtimeId,
  }
}

function truncateOutput(raw: string): {
  fullOutput: string
  outputPreview: string
  outputTruncated: boolean
} {
  const cleaned = raw.trim()
  const fullOutput =
    cleaned.length > OUTPUT_MAX_DISPLAY_LIMIT
      ? `…${cleaned.slice(-OUTPUT_MAX_DISPLAY_LIMIT)}`
      : cleaned

  if (fullOutput.length <= OUTPUT_PREVIEW_LIMIT) {
    return { fullOutput, outputPreview: fullOutput, outputTruncated: false }
  }

  return {
    fullOutput,
    outputPreview: `${fullOutput.slice(0, OUTPUT_PREVIEW_LIMIT)}…`,
    outputTruncated: true,
  }
}

export function commandItemsOf(
  runtimeState: RuntimeExecution | undefined,
): BackgroundCommandItem[] {
  return shellsFromRuntimeState(runtimeState).map((shell) => {
    const trimmedCommand = shell.command.trim()
    const isTask = shell.task === true
    const fallbackLabel = isTask ? t('Task') : t('Command')
    const { fullOutput, outputPreview, outputTruncated } = truncateOutput(shell.output)

    return {
      id: `${isTask ? 'task' : 'command'}:${shell.id}`,
      kind: isTask ? 'task' : 'command',
      label: trimmedCommand.length > 0 ? trimmedCommand : fallbackLabel,
      fullOutput,
      outputPreview,
      outputTruncated,
    }
  })
}

/**
 * Builds the inline background work list from child sub-tasks (active plus
 * recently completed) and active runtime commands/async tasks.
 */
export function buildBackgroundWorkModel({
  sessionId,
  conversations,
  runtimeStates,
  commands,
  now,
}: {
  sessionId: string
  conversations: readonly (readonly AgentConversation[])[]
  runtimeStates: ReadonlyMap<string, RuntimeExecution>
  commands: BackgroundCommandItem[]
  now: number
}): BackgroundWorkModel {
  const threads = subThreadsOf(sessionId, conversations)
  const subAgents = subAgentsOf(threads, runtimeStates, workStatusOf)

  const activeSubTasks: BackgroundSubTaskItem[] = []
  const recentDoneSubTasks: BackgroundSubTaskItem[] = []

  for (const subAgent of subAgents) {
    if (subAgent.state === 'running' || subAgent.state === 'waiting') {
      activeSubTasks.push(subTaskItemOf(subAgent, now))
    } else if (isRecentDone(subAgent.conversation, now)) {
      recentDoneSubTasks.push(subTaskItemOf(subAgent, now))
    }
  }

  const activeCount = activeSubTasks.length + commands.length
  const waitingCount = activeSubTasks.filter((item) => item.state === 'waiting').length
  const doneCount = recentDoneSubTasks.filter((item) => item.state === 'done').length
  const items: BackgroundWorkItem[] = [...activeSubTasks, ...commands, ...recentDoneSubTasks]

  return {
    items,
    activeCount,
    waitingCount,
    doneCount,
    hasActive: activeCount > 0,
    hasItems: items.length > 0,
  }
}

/** Short translated summary of active and recently finished background work. */
export function formatBackgroundSummary(
  activeCount: number,
  doneCount: number,
  waitingCount = 0,
): string {
  const running = activeCount - waitingCount

  if (waitingCount === 0 && running > 0 && doneCount > 0) {
    return t('{running} running · {done} done', { running, done: doneCount })
  }
  const waiting = t('Waiting for you')

  return [
    running > 0 && t('{count} running', { count: running }),
    waitingCount > 0 && (waitingCount > 1 ? `${waiting} (${String(waitingCount)})` : waiting),
    doneCount > 0 && t('{count} done', { count: doneCount }),
  ]
    .filter(Boolean)
    .join(' · ')
}

/** Formats an elapsed duration in seconds, returning null when unavailable. */
export function formatElapsedLabel(elapsedSeconds: number | null): string | null {
  if (elapsedSeconds === null || !Number.isFinite(elapsedSeconds) || elapsedSeconds < 1) {
    return null
  }

  return formatWorkDuration(elapsedSeconds)
}
