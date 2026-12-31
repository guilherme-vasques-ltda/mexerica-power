import { agentMessages } from '@/lib/agent/db/shared'
import { frameEvent, liveTurnParts } from '@/lib/agent/live-turn'
import {
  isReportedPlanId,
  isReportedPlanPart,
  PLAN_TOOL_CALL_PREFIX,
} from '@/lib/agent/reported-plan'
import { activeRunForSession, agentRuns } from '@/lib/agent/run-admission'
import { readAgentRunFrames } from '@/lib/agent/run-store'
import { PLAN_ENTRY_LIMIT, reportedPlanPartial } from '@/lib/claude-code-preview/plan-update'
import { reportedPlan } from '@/mexerica/bot-chat-plan/origin'

import type { StepCheck } from './proof'
import type { WorkStep } from './steps'
import type { AgentConversation, AgentMessage } from '@/lib/agent/db/shared'

type Chat = Pick<AgentConversation, 'sessionId' | 'userId'>
type Stored = Pick<AgentMessage, 'messageId' | 'index' | 'parts'>

/** How many of a run's newest frames are read when it runs on another replica. */
const FRAMES = 2_000

/**
 * A conversation's last reported checklist. While a turn runs, `running` is true and `actions`
 * counts what it did so far; `steps` are that turn's own, or an older answer's with `earlier`.
 */
type WorkChecklist = { steps: WorkStep[]; partial?: boolean }

export type WorkPlan = WorkChecklist & {
  running: boolean
  actions?: number
  /** The stored answer that holds the list; a running turn has none yet. */
  message?: { id: string; index: number }
  /** A newer turn began after this list, so it is not what the agent is on now. */
  earlier?: true
}

/** What the read needs from the stores, so a test can stand in for them. */
export type WorkPlanSource = {
  /** The running turn's frames, `cut` when older ones were left out; null when nothing runs. */
  frames: (chat: Chat) => Promise<{ frames: string[]; cut?: boolean } | null>
  stored: (chat: Chat) => Promise<Stored | null>
  /** Whether a turn began after the message at `index`. */
  newer: (chat: Chat, index: number) => Promise<boolean>
}

const source: WorkPlanSource = {
  frames: async ({ sessionId, userId }) => {
    const run = await activeRunForSession(userId, sessionId)

    if (!run) return null
    for (const local of agentRuns.values())
      if (
        local.streamId === run.streamId &&
        local.userId === userId &&
        local.sessionId === sessionId
      )
        return { frames: local.frames }
    const frames = (await readAgentRunFrames(userId, sessionId, run.streamId, FRAMES))?.frames ?? []

    return { frames, cut: frames.length >= FRAMES }
  },
  // Newest first along the transcript index, so a recent list is found without reading the rest.
  stored: ({ sessionId, userId }) =>
    agentMessages().findOne(
      {
        sessionId,
        userId,
        role: 'assistant',
        'parts.toolCallId': { $regex: `^${PLAN_TOOL_CALL_PREFIX}` },
      },
      { sort: { index: -1 }, projection: { messageId: 1, index: 1, parts: 1 } },
    ),
  newer: async ({ sessionId, userId }, index) =>
    (await agentMessages().findOne(
      {
        sessionId,
        userId,
        index: { $gt: index },
        $or: [{ role: 'user' }, { turnOrigin: 'autonomous' }],
      },
      { projection: { _id: 1 } },
    )) !== null,
}

function readCheck(value: unknown): StepCheck | null {
  const { kind, callId, at } = (value ?? {}) as Record<string, unknown>

  return (kind === 'command' || kind === 'file') &&
    typeof callId === 'string' &&
    typeof at === 'number'
    ? { kind, callId, at }
    : null
}

/** The steps of a reported list, masked again here, each with the call it was made for. */
function checklistOf(input: unknown): WorkChecklist {
  const { todos, partial } = (input ?? {}) as { todos?: unknown; partial?: unknown }

  if (!Array.isArray(todos)) return { steps: [] }
  const cut = todos.length > PLAN_ENTRY_LIMIT || reportedPlanPartial(partial, todos.length)
  const steps = todos.slice(0, PLAN_ENTRY_LIMIT).flatMap((todo: unknown) => {
    const entry = reportedPlan({ todos: [todo] })?.entries[0]
    const { callId, checked } = (todo ?? {}) as { callId?: unknown; checked?: unknown }
    const check = readCheck(checked)

    return entry
      ? [
          {
            ...entry,
            ...(typeof callId === 'string' ? { callId } : {}),
            ...(check && entry.status === 'completed' ? { checked: check } : {}),
          },
        ]
      : []
  })

  return { steps, ...(cut === undefined ? {} : { partial: cut }) }
}

type ToolFrame = { toolCallId: string; input?: unknown }

/** The running turn's own list and how many calls it made; null once the turn settled. */
function liveWork(frames: string[]): { list: WorkChecklist | null; actions: number } | null {
  // Only the frames that matter are parsed: a long turn is mostly text.
  const relevant = frames.filter(
    (frame) => frame.includes('"tool-input-available"') || frame.includes('"atlas-'),
  )

  if (!liveTurnParts(relevant)) return null
  const calls = new Set<string>()
  let list: WorkChecklist | null = null

  for (const frame of relevant) {
    const event = frameEvent(frame)

    if (event?.type !== 'tool-input-available') continue
    const { toolCallId, input } = event as unknown as ToolFrame

    if (isReportedPlanId(toolCallId)) list = checklistOf(input)
    else calls.add(toolCallId)
  }

  return { list, actions: calls.size }
}

export async function latestWorkPlan(
  chat: Chat,
  from: WorkPlanSource = source,
): Promise<WorkPlan | null> {
  const run = await from.frames(chat)
  const live = run && liveWork(run.frames)

  // Of a turn read in part, neither the count nor the lack of a list can be told.
  if (live && run.cut) return { running: true, ...(live.list ?? { steps: [] }) }
  if (live?.list) return { running: true, ...live.list, actions: live.actions }
  const stored = await from.stored(chat)
  const running = live ? { running: true, actions: live.actions } : { running: false }

  if (!stored) return live ? { ...running, steps: [] } : null
  const part = stored.parts.findLast(isReportedPlanPart) as { input?: unknown } | undefined
  const earlier = Boolean(live) || (await from.newer(chat, stored.index))

  return {
    ...running,
    ...checklistOf(part?.input),
    message: { id: stored.messageId, index: stored.index },
    ...(earlier ? { earlier: true } : {}),
  }
}
